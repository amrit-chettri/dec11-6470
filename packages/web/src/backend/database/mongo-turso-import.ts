import { createHash } from "node:crypto";
import type { Client, InStatement, InValue, Row, Value } from "@libsql/client";
import { symmetricDecrypt } from "better-auth/crypto";
import { getTableColumns, getTableName, is, type Column } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { SQLiteTable, SQLiteTimestamp } from "drizzle-orm/sqlite-core";
import type { Db, Document } from "mongodb";
import { COUNTERS, field, LIMITS, META, SCHEMA_VERSION, usesSequence } from "./mongo-schema";
import * as s from "./schema";

const order = [s.restaurants, s.user, s.account, s.restaurantMemberships, s.securityAnswers,
  s.restaurantSettings, s.menuItems, s.restaurantTables, s.tableSessions, s.orders, s.orderItems,
  s.restaurantAccess, s.billingPlan, s.platformReviewers, s.paymentRequests, s.billingAudit,
  s.restaurantPaymentQrVersions, s.restaurantPaymentQr, s.finalizedTableBills];
const transient = [s.session, s.verification, s.reviewerGrants].map(getTableName);
const qrPointer = getTableName(s.restaurantPaymentQr);
const qrVersions = getTableName(s.restaurantPaymentQrVersions);
const bills = getTableName(s.finalizedTableBills);
const qi = (name: string) => `"${name.replaceAll('"', '""')}"`;
type Field = { key: string; name: string; column: Column };
export class ImportError extends Error {}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ImportError(message);
}
function layout(table: SQLiteTable, legacy: boolean) {
  const name = getTableName(table);
  const columns: Field[] = Object.values(getTableColumns(table)).map((column) => ({ key: field(column), name: column.name, column }));
  const primary = columns.find(({ column }) => column.primary);
  assert(primary, `Missing primary key in migration layout: ${name}.`);
  if (legacy && (name === qrPointer || name === bills)) {
    columns.splice(columns.findIndex(({ key }) => key === "qrVersionId"), 1,
      ...[s.restaurantPaymentQrVersions.recipientName, s.restaurantPaymentQrVersions.qrPng].map((column) => ({ key: field(column), name: column.name, column })));
  }
  const projection = columns.map(({ name }) => qi(name)).join(", ");
  const keys = new Set(["_id", ...columns.map(({ key }) => key)]);
  return { name, table, columns, primary, projection, keys };
}
type Layout = ReturnType<typeof layout>;

function encode(doc: Document, spec: Layout): InValue[] {
  assert(Object.keys(doc).every((key) => spec.keys.has(key)), `Unexpected source field in ${spec.name}; inspect its schema before retrying.`);
  return spec.columns.map(({ key, column }) => {
    const value: unknown = doc[key];
    if (value === undefined || value === null) {
      assert((spec.name === bills && (key === "qrPng" || key === "recipientName")) || !column.notNull,
        `Missing required source value: ${spec.name}.${key}.`);
      return null;
    }
    const fail = `Unsupported source value: ${spec.name}.${key}.`;
    if (column.dataType === "date") {
      assert(is(column, SQLiteTimestamp) && value instanceof Date && Number.isSafeInteger(value.getTime()), fail);
      // SQLite's existing timestamp columns use Unix seconds; a REAL value in
      // those columns retains the original milliseconds from MongoDB.
      const ms = value.getTime();
      if (column.mode === "timestamp_ms") return ms;
      const seconds = ms / 1000;
      const exact = column.mapFromDriverValue(seconds) as Date;
      const result = exact.getTime() === ms ? seconds : seconds + seconds * Number.EPSILON;
      assert((column.mapFromDriverValue(result) as Date).getTime() === ms, fail);
      return result;
    }
    if (column.dataType === "boolean") {
      assert(typeof value === "boolean", fail);
      return value ? 1 : 0;
    }
    if (column.dataType === "number") assert(typeof value === "number" && Number.isSafeInteger(value), fail);
    else assert(column.dataType === "string" && typeof value === "string", fail);
    return value;
  });
}

function mongoRows(source: Db, spec: Layout) {
  return source.collection(spec.name).find({}, { batchSize: 32, sort: { [spec.primary.key]: 1 }, collation: { locale: "simple" } });
}

function batcher(target: Client) {
  let statements: InStatement[] = [];
  let size = 0;
  const flush = async () => {
    if (!statements.length) return;
    await target.batch(statements, "write");
    statements = [];
    size = 0;
  };
  return {
    flush,
    async add(sql: string, args: InValue[]) {
      const bytes = Buffer.byteLength(JSON.stringify(args)) + sql.length;
      if (size + bytes > 900_000 || statements.length >= 64) await flush();
      statements.push({ sql, args });
      size += bytes;
    },
  };
}

async function applyMigrations(target: Client, migrations: ReturnType<typeof readMigrationFiles>) {
  for (const migration of migrations) await target.migrate([
    ...migration.sql.filter((statement) => statement.trim()).map((sql) => ({ sql })),
    { sql: 'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)', args: [migration.hash, migration.folderMillis] },
  ]);
}

async function copy(source: Db, target: Client, spec: Layout) {
  const placeholders = spec.columns.map(() => "?").join(", ");
  const accessUpsert = spec.table === s.restaurantAccess
    ? " ON CONFLICT(restaurant_id) DO UPDATE SET grandfathered=excluded.grandfathered, paid_until=excluded.paid_until, terminated_at=excluded.terminated_at" : "";
  const sql = `INSERT INTO ${qi(spec.name)} (${spec.projection}) VALUES (${placeholders})${accessUpsert}`;
  const batch = batcher(target);
  const active = spec.columns.findIndex(({ key }) => key === "activeSessionId");
  for await (const doc of mongoRows(source, spec)) {
    const values = encode(doc, spec);
    if (active >= 0) values[active] = null;
    await batch.add(sql, values);
  }
  await batch.flush();
}

async function restorePointers(source: Db, target: Client) {
  const batch = batcher(target);
  for await (const doc of source.collection("restaurant_tables").find({ activeSessionId: { $ne: null } }, { projection: { id: 1, activeSessionId: 1 } })) {
    await batch.add("UPDATE restaurant_tables SET active_session_id=? WHERE id=?", [doc.activeSessionId, doc.id]);
  }
  await batch.flush();
}

async function checkSequences(source: Db, target: Client, specs: Layout[], restore: boolean) {
  for (const spec of specs.filter(({ table }) => usesSequence(table))) {
    const counter = await source.collection<{ _id: string; value: number }>(COUNTERS).findOne({ _id: spec.name });
    const maxResult = await target.execute(`SELECT coalesce(max(${qi(spec.primary.name)}), 0) AS high FROM ${qi(spec.name)}`);
    const max = Number(maxResult.rows[0]?.high);
    assert(counter && Number.isSafeInteger(counter.value) && counter.value >= max, `Invalid source ID sequence: ${spec.name}.`);
    if (restore) await target.batch([
      { sql: "DELETE FROM sqlite_sequence WHERE name=?", args: [spec.name] },
      { sql: "INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)", args: [spec.name, counter.value] },
    ], "write");
    const value = await target.execute({ sql: "SELECT seq FROM sqlite_sequence WHERE name=?", args: [spec.name] });
    assert(value.rows.length === 1 && value.rows[0]?.seq === counter.value, `Target sequence verification failed: ${spec.name}.`);
  }
}

// Re-project normalized QR references back to their original values for comparison.
function verificationSelect(spec: Layout, legacy: boolean) {
  if (!legacy || (spec.name !== qrPointer && spec.name !== bills)) return `SELECT ${spec.projection} FROM ${qi(spec.name)} q`;
  const cols = spec.columns.map(({ name }) => `${["recipient_name", "qr_png"].includes(name) ? "v" : "q"}.${qi(name)}`);
  return `SELECT ${cols.join(", ")} FROM ${qi(spec.name)} q LEFT JOIN ${qi(qrVersions)} v ON v.restaurant_id=q.restaurant_id AND v.id=q.qr_version_id`;
}

async function fingerprint(source: Db, target: Client, spec: Layout, legacy: boolean) {
  const expected = createHash("sha256");
  const actual = createHash("sha256");
  let n = 0, m = 0;
  for await (const doc of mongoRows(source, spec)) {
    expected.update(JSON.stringify(encode(doc, spec))).update("\n");
    n++;
  }
  let after: Value | null = null;
  const primary = `q.${qi(spec.primary.name)}`;
  const select = verificationSelect(spec, legacy);
  const heavy = spec.columns.some(({ key }) => key === "qrPng");
  for (;;) {
    const rows: Row[] = (await target.execute({
      sql: `${select}${after === null ? "" : ` WHERE ${primary} > ?`} ORDER BY ${primary} LIMIT ${heavy ? 4 : 256}`,
      args: after === null ? [] : [after],
    })).rows;
    if (!rows.length) break;
    for (const row of rows) {
      actual.update(JSON.stringify(spec.columns.map(({ name }) => row[name]))).update("\n");
      m++;
    }
    after = rows.at(-1)![spec.primary.name]!;
  }
  assert(n === m && expected.digest("hex") === actual.digest("hex"), `Copied values do not match source: ${spec.name}.`);
  return n;
}

async function validateRelationships(target: Client, secret: string) {
  const issues = [
    ["foreign keys", "PRAGMA foreign_key_check"],
    ["restaurant ownership", `SELECT 1 FROM (
      SELECT restaurant_id FROM menu_items UNION ALL SELECT restaurant_id FROM restaurant_tables
      UNION ALL SELECT restaurant_id FROM table_sessions UNION ALL SELECT restaurant_id FROM orders) t
      LEFT JOIN restaurants r ON r.id=t.restaurant_id WHERE r.id IS NULL LIMIT 1`],
    ["restaurant access", "SELECT 1 FROM restaurants r LEFT JOIN restaurant_access a ON a.restaurant_id=r.id WHERE a.restaurant_id IS NULL LIMIT 1"],
    ["membership roles", "SELECT 1 FROM restaurant_memberships WHERE role NOT IN ('owner','staff') LIMIT 1"],
    ["table/session ownership", `SELECT 1 FROM table_sessions s LEFT JOIN restaurant_tables t ON s.table_id=t.id
      WHERE t.id IS NULL OR t.restaurant_id<>s.restaurant_id OR (s.session_status='active' AND t.active_session_id IS NOT s.id)
      UNION ALL SELECT 1 FROM restaurant_tables t LEFT JOIN table_sessions s ON s.id=t.active_session_id
      WHERE t.active_session_id IS NOT NULL AND (s.id IS NULL OR s.table_id<>t.id OR s.session_status<>'active') LIMIT 1`],
    ["order/table ownership", `SELECT 1 FROM orders o LEFT JOIN restaurant_tables t ON t.id=o.table_id LEFT JOIN table_sessions s ON s.id=o.table_session_id
      WHERE (o.table_id IS NOT NULL AND (t.id IS NULL OR t.restaurant_id<>o.restaurant_id))
      OR (o.table_session_id IS NOT NULL AND (s.id IS NULL OR s.restaurant_id<>o.restaurant_id OR s.table_id IS NOT o.table_id)) LIMIT 1`],
    ["order line ownership", `SELECT 1 FROM order_items i LEFT JOIN orders o ON o.id=i.order_id LEFT JOIN menu_items m ON m.id=i.menu_item_id
      WHERE o.id IS NULL OR o.restaurant_id<>i.restaurant_id OR (i.menu_item_id IS NOT NULL AND (m.id IS NULL OR m.restaurant_id<>i.restaurant_id)) LIMIT 1`],
    ["bill ownership", "SELECT 1 FROM finalized_table_bills b LEFT JOIN table_sessions s ON s.id=b.session_id WHERE s.id IS NULL OR s.restaurant_id<>b.restaurant_id LIMIT 1"],
    ["audit request ownership", `SELECT 1 FROM billing_audit a LEFT JOIN payment_requests p ON p.id=a.request_id
      WHERE a.request_id IS NOT NULL AND (p.id IS NULL OR p.restaurant_id IS NOT a.restaurant_id) LIMIT 1`],
    ["duplicate restaurant QR versions", `SELECT 1 FROM restaurant_payment_qr_versions GROUP BY restaurant_id, recipient_name, qr_png HAVING count(*)>1 LIMIT 1`],
    ["transient authentication state", "SELECT 1 FROM session UNION ALL SELECT 1 FROM verification UNION ALL SELECT 1 FROM reviewer_grants LIMIT 1"],
  ] as const;
  for (const [label, sql] of issues) assert(!(await target.execute(sql)).rows.length, `Relationship validation failed: ${label}.`);
  assert((await target.execute("SELECT id FROM billing_plan")).rows[0]?.id === 1, "No platform billing plan was copied.");
  const reviewers = await target.execute(`SELECT p.totp_ciphertext, p.disabled_at, u.role, EXISTS (
      SELECT 1 FROM account a WHERE a.user_id=u.id AND a.provider_id='credential' AND length(a.password)>0
    ) AS has_password FROM platform_reviewers p JOIN user u ON u.id=p.user_id`);
  let active = 0;
  for (const row of reviewers.rows) {
    if (row.disabled_at === null) {
      active++;
      assert(row.role === "platform_reviewer" && row.has_password === 1, "Active platform reviewer lacks its role or password credential.");
    }
    assert(typeof row.totp_ciphertext === "string" && await symmetricDecrypt({ key: secret, data: row.totp_ciphertext }).catch(() => null),
      "An existing platform MFA enrollment cannot be decrypted with the original auth secret.");
  }
  assert(active > 0, "No active platform reviewer was copied.");
  return { activeReviewers: active, totalReviewers: reviewers.rows.length };
}

async function inspectSource(source: Db, specs: Layout[]) {
  const known = new Set([...specs.map(({ name }) => name), ...transient, META, COUNTERS, LIMITS]);
  const names = (await source.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
  for (const name of names) {
    assert(known.has(name) || !(await source.collection(name).findOne({}, { projection: { _id: 1 } })),
      "Source contains a nonempty unmapped collection. Inspect the collection inventory privately before retrying.");
  }
  const revision = await source.collection<{ _id: string; revision: number }>(META).findOne({ _id: "transaction-fence" });
  assert(revision && Number.isSafeInteger(revision.revision), "Source transaction fence is missing or invalid.");
  return revision.revision;
}

export async function importMongoToTurso(source: Db, target: Client, secret: string, report: (stage: string) => void = () => {}, verifyOnly = false) {
  assert(secret.length >= 32, "The original Better Auth secret is required.");
  const version = await source.collection<{ _id: string; version: number }>(META).findOne({ _id: "schema" });
  const legacy = version?.version === 1;
  assert(legacy || version?.version === SCHEMA_VERSION, "Unrecognized MongoDB storage schema version.");
  const specs = order.filter((table) => !legacy || table !== s.restaurantPaymentQrVersions).map((table) => layout(table, legacy));
  const known = new Set([...order.map(getTableName), ...transient]);
  assert(Object.values(s).every((entry) => !is(entry, SQLiteTable) || known.has(getTableName(entry))),
    "Imported table list is incomplete for this application schema.");
  report(verifyOnly ? "Checking source inventory" : "Checking source inventory and target emptiness");
  const before = await inspectSource(source, specs);
  if (!verifyOnly) {
    assert(!(await target.execute("SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' LIMIT 1")).rows.length,
      "Target must be a fresh, empty database. Refusing to overwrite or resume a database with existing objects.");
    const migrations = readMigrationFiles({ migrationsFolder: `${import.meta.dirname}/../../../drizzle` });
    const qrMigration = migrations.findIndex(({ sql }) => sql.some((stmt) => stmt.includes("CREATE TABLE restaurant_payment_qr_versions")));
    assert(qrMigration >= 0, "QR schema migration is missing.");
    report("Preparing target schema");
    // No IF NOT EXISTS: this is also an exclusive guard against two importers.
    await target.execute('CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)');
    await applyMigrations(target, legacy ? migrations.slice(0, qrMigration) : migrations);
    await target.batch(["DELETE FROM restaurant_access", "DELETE FROM restaurants", "DELETE FROM billing_plan"], "write");
    for (const spec of specs) {
      report(`Copying ${spec.name}`);
      await copy(source, target, spec);
    }
    await restorePointers(source, target);
    await checkSequences(source, target, specs, true);
    if (legacy) {
      report("Deduplicating legacy QR images on the target");
      await applyMigrations(target, migrations.slice(qrMigration));
    }
  } else await checkSequences(source, target, specs, false);
  const rows: Record<string, number> = {};
  for (const spec of specs) {
    report(`Verifying ${spec.name}`);
    rows[spec.name] = await fingerprint(source, target, spec, legacy);
  }
  report("Checking relationships and platform MFA");
  const reviewers = await validateRelationships(target, secret);
  assert(await inspectSource(source, specs) === before, "Source changed during migration. Do not switch the application to this target.");
  const qrResult = await target.execute(`SELECT count(*) AS versions FROM ${qi(qrVersions)}`);
  return { rows, qrVersions: Number(qrResult.rows[0]?.versions), ...reviewers };
}
