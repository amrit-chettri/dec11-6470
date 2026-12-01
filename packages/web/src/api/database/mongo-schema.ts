import { getTableColumns, getTableName, is, type Column, type Table } from "drizzle-orm";
import { SQLiteTable, getTableConfig } from "drizzle-orm/sqlite-core";
import type { Db, IndexDescription } from "mongodb";
import * as schema from "./schema";

export const META = "storage_metadata";
export const COUNTERS = "storage_counters";
export const LIMITS = "form_rate_limits";
export const SCHEMA_VERSION = 2;
const authCollections = new Set(["user", "session", "account", "verification"]);
const sequences = new Set(["restaurants", "restaurant_memberships", "security_answers", "menu_items", "restaurant_tables", "table_sessions", "orders", "order_items", "restaurant_payment_qr_versions"]);

export function field(column: Column) {
  const key = Object.entries(getTableColumns(column.table)).find(([, c]) => c === column)?.[0];
  if (!key) throw new Error("Unrecognized database column.");
  return key === "id" && authCollections.has(getTableName(column.table)) ? "_id" : key;
}
export const usesSequence = (table: Table) => sequences.has(getTableName(table));

const specialIndexes: Record<string, IndexDescription[]> = {
  user: [{ key: { phoneNumber: 1 }, name: "user_phone_unique", unique: true, partialFilterExpression: { phoneNumber: { $type: "string" } } }],
  restaurant_memberships: [{ key: { restaurantId: 1, role: 1, id: 1 } }],
  account: [{ key: { providerId: 1, accountId: 1 }, unique: true }],
  table_sessions: [{ key: { tableId: 1 }, name: "table_sessions_one_active_uq", unique: true, partialFilterExpression: { sessionStatus: "active" } }],
  payment_requests: [
    { key: { restaurantId: 1 }, name: "payment_requests_one_pending_uq", unique: true, partialFilterExpression: { status: "pending" } },
    { key: { verifiedReference: 1 }, name: "payment_requests_verified_uq", unique: true, partialFilterExpression: { verifiedReference: { $type: "string" } } },
    { key: { createdAt: -1, id: -1 } },
  ],
  reviewer_grants: [{ key: { expiresAt: 1 }, expireAfterSeconds: 0 }, { key: { userId: 1 } }],
  orders: [{ key: { restaurantId: 1, tableSessionId: 1, status: 1 } }, { key: { restaurantId: 1, createdAt: -1, id: -1 } }],
  order_items: [{ key: { restaurantId: 1, menuItemId: 1 } }],
};

/** Idempotent, versioned provisioning. Creates no tenant or user data. */
export async function initializeMongo(database: Db) {
  const meta = database.collection<{ _id: string; version?: number; revision?: number }>(META);
  const existing = await meta.findOne({ _id: "schema" });
  if (existing && existing.version !== SCHEMA_VERSION) throw new Error("Unsupported MongoDB storage schema version.");
  for (const table of (Object.values(schema) as unknown[]).filter((value: unknown): value is SQLiteTable => is(value, SQLiteTable))) {
    const config = getTableConfig(table);
    const definitions: IndexDescription[] = [...(specialIndexes[config.name] ?? [])];
    for (const column of config.columns) {
      const key = field(column);
      if (key === "_id" || (config.name === "user" && key === "phoneNumber")) continue;
      if (column.primary || column.isUnique) definitions.push({ key: { [key]: 1 }, unique: true });
    }
    for (const { config: idx } of config.indexes) {
      if (idx.where || idx.name === "payment_requests_verified_uq") continue; // equivalent BSON partial indexes above
      definitions.push({ key: Object.fromEntries(idx.columns.map((c) => [field(c as Column), 1])), name: idx.name, unique: idx.unique });
    }
    try { await database.createCollection(config.name); } catch (error) {
      if (!(typeof error === "object" && error && "code" in error && error.code === 48)) throw error;
    }
    if (definitions.length) await database.collection(config.name).createIndexes(definitions);
  }
  await database.collection(LIMITS).createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 });
  const counters = database.collection<{ _id: string; value: number }>(COUNTERS);
  for (const name of sequences) await counters.updateOne({ _id: name }, { $setOnInsert: { value: 0 } }, { upsert: true });
  await database.collection("billing_plan").updateOne({ id: 1 }, { $setOnInsert: { amountCents: 1_000_000, qrPng: null, recipientName: null, version: 1 } }, { upsert: true });
  await meta.updateOne({ _id: "transaction-fence" }, { $setOnInsert: { revision: 0 } }, { upsert: true });
  await meta.updateOne({ _id: "schema" }, { $setOnInsert: { version: SCHEMA_VERSION } }, { upsert: true });
}
