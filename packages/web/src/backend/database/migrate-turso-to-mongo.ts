import { symmetricDecrypt } from "better-auth/crypto";
import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Document } from "mongodb";
import { reviewerEncryptionKey } from "../services/reviewer-auth";
import { db as source } from "../../api/database/__client";
import { backendFrom } from "./backend-config";
import { connectMongo, requireInitialized } from "./mongo-connection";
import { COUNTERS, field, META, usesSequence } from "./mongo-schema";
import * as schema from "./schema";

const excluded = new Set(["session", "verification", "reviewer_grants"]);
const tables = (Object.values(schema) as unknown[]).filter((entry): entry is SQLiteTable => is(entry, SQLiteTable));
const included = tables.filter((table) => !excluded.has(getTableName(table)));
const planName = getTableName(schema.billingPlan);
const defaultPlan = { id: 1, amountCents: 1_000_000, qrPng: null, recipientName: null, version: 1 };
const normalize = (rows: Document[]) => rows.map(({ _id, ...data }) => {
  // Authentication uses a string Mongo _id; other collections have generated ObjectIds.
  if (typeof _id === "string") data._id = _id;
  return JSON.stringify(Object.fromEntries(Object.entries(data).sort(([a], [b]) => a.localeCompare(b))));
}).sort();

async function main() {
  const verifyOnly = process.argv[3] === "--verify-only" && process.argv.length === 4;
  if (process.argv[2] !== "--source-quiesced" || (process.argv.length !== 3 && !verifyOnly)) {
    throw new Error("Stop all source and target app writers first, then pass --source-quiesced.");
  }
  const config = backendFrom({ ...process.env, DATABASE_BACKEND: "mongodb" });
  if (config.backend !== "mongodb") throw new Error("Missing target MongoDB configuration.");
  const { client, database } = await connectMongo(config);
  try {
    await requireInitialized(database);
    // The source is never written. The app stays stopped during the read and cutover.
    const snapshots = new Map<string, Document[]>();
    for (const table of included) {
      const columns = Object.entries(getTableColumns(table));
      const rows = await source.select().from(table);
      snapshots.set(getTableName(table), rows.map((row) => Object.fromEntries(
        columns.map(([key, column]) => [field(column), row[key] ?? null]),
      )));
    }
    const legacySequences = await source.all<{ name: string; seq: number }>(sql`SELECT name, seq FROM sqlite_sequence`);
    const reviewers = snapshots.get("platform_reviewers")!.filter((row) => row.disabledAt === null);
    if (!reviewers.length || snapshots.get(planName)!.length !== 1 || snapshots.get(planName)![0]?.id !== 1) {
      throw new Error("Source must contain an active platform reviewer and a billing plan.");
    }
    for (const row of reviewers) {
      if (!snapshots.get("user")!.some((user) => user._id === row.userId && user.role === "platform_reviewer") ||
        !snapshots.get("account")!.some((account) => account.userId === row.userId && account.providerId === "credential" && account.password)) {
        throw new Error("The source reviewer is missing a user role or password credential.");
      }
      if (!await symmetricDecrypt({ key: reviewerEncryptionKey(), data: row.totpCiphertext })) {
        throw new Error("The existing MFA enrollment could not be opened with the configured auth secret.");
      }
    }
    if (verifyOnly) {
      for (const [name, rows] of snapshots) {
        const actual = await database.collection(name).find().toArray();
        if (JSON.stringify(normalize(actual)) !== JSON.stringify(normalize(rows))) {
          throw new Error(`Verification failed for ${name}; source and target no longer match.`);
        }
      }
      console.log(`Source and MongoDB still match across ${snapshots.size} migrated collections.`);
      return;
    }
    await client.withSession((session) => session.withTransaction(async () => {
      const options = { session };
      const lock = await database.collection<{ _id: string; revision: number }>(META)
        .updateOne({ _id: "transaction-fence" }, { $inc: { revision: 1 } }, options);
      if (!lock.matchedCount) throw new Error("Missing MongoDB transaction fence.");
      for (const table of tables) {
        const name = getTableName(table);
        const docs = await database.collection(name).find({}, options).limit(2).toArray();
        if (name === planName ? JSON.stringify(normalize(docs)) !== JSON.stringify(normalize([defaultPlan])) : docs.length > 0) {
          throw new Error(`Refusing to overwrite existing app data in ${name}.`);
        }
      }
      for (const table of included) {
        const name = getTableName(table);
        const rows = snapshots.get(name)!;
        const collection = database.collection(name);
        if (name === planName) await collection.replaceOne({ id: 1 }, { ...rows[0]! }, options);
        else if (rows.length) await collection.insertMany(rows.map((row) => ({ ...row })), options);
        if (usesSequence(table)) {
          const high = rows.reduce((max, row) => Math.max(max, row.id), legacySequences.find((row) => row.name === name)?.seq ?? 0);
          await database.collection<{ _id: string; value: number }>(COUNTERS).updateOne({ _id: name }, { $max: { value: high } }, options);
        }
        if (JSON.stringify(normalize(await collection.find({}, options).toArray())) !== JSON.stringify(normalize(rows))) {
          throw new Error(`Verification failed for ${name}; transaction aborted.`);
        }
      }
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, timeoutMS: 60_000 }));
    for (const [name, rows] of snapshots) console.log(`${name}: ${rows.length} copied and verified`);
    console.log(`Active platform reviewers with preserved password and MFA enrollment: ${reviewers.length}`);
    console.log("No sessions, MFA grants, or pending verification tokens were migrated.");
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  // Do not print raw driver errors, which can contain authentication data.
  const message = error instanceof Error && /^(Stop all|Missing target|Source must|The source reviewer|The existing MFA|Missing MongoDB transaction|Refusing to overwrite|Verification failed)/.test(error.message)
    ? error.message : "Migration failed. Check database access and initialization. No source data was changed.";
  console.error(message);
  process.exitCode = 1;
});
