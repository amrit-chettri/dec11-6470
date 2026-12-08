import { backendFrom } from "./backend-config";

const config = backendFrom(process.env);
export const databaseBackend = config.backend;
export const mongo = config.backend === "mongodb" ? await (async () => {
  const { connectMongo, requireInitialized } = await import("./mongo-connection");
  const { mongoStore } = await import("./mongo-store");
  const connection = await connectMongo(config);
  try {
    await requireInitialized(connection.database);
    return { ...connection, store: mongoStore(connection.client, connection.database) };
  } catch (error) {
    await connection.client.close();
    throw error;
  }
})() : null;
export const turso = mongo ? null : (await import("../../api/database/__client")).db;
export const db: import("./db-type").DB = mongo?.store ?? turso!;
