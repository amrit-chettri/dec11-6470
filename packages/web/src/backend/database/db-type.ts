import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

/**
 * Typed application query surface, based on Drizzle table inference.
 * Use portable expressions from query.ts in shared code.
 * Services take this as a parameter so they run inside transactions and in tests.
 */
// biome-ignore lint: schema generic is intentionally open
export type DB = Pick<BaseSQLiteDatabase<"async", any, any>, "select" | "insert" | "update" | "delete" | "transaction">;
