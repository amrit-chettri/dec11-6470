import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

/**
 * Any async SQLite Drizzle handle: the app's db, a test db, or a transaction (tx).
 * Services take this as a parameter so they run inside transactions and in tests.
 */
// biome-ignore lint: schema generic is intentionally open
export type DB = BaseSQLiteDatabase<"async", any, any>;
