import { MongoClient, type Db } from "mongodb";
import { META, SCHEMA_VERSION } from "./mongo-schema";

type Config = { uri: string; name: string };
export async function connectMongo(config: Config) {
  let client: MongoClient | undefined;
  try {
    client = new MongoClient(config.uri, { serverSelectionTimeoutMS: 5_000, maxPoolSize: 25 });
    await client.connect();
    const hello = await client.db("admin").command({ hello: 1 });
    if (!hello.setName && hello.msg !== "isdbgrid") {
      throw new Error("transactions required");
    }
    return { client, database: client.db(config.name) };
  } catch (error) {
    await client?.close().catch(() => undefined);
    if (error instanceof Error && error.message === "transactions required") throw new Error("MongoDB requires a replica set or sharded deployment with transactions.");
    throw new Error("Cannot connect to MongoDB. Check MONGODB_URI, network access, and database credentials.");
  }
}
export async function requireInitialized(database: Db) {
  const meta = database.collection<{ _id: string; version: number }>(META);
  const version = await meta.findOne({ _id: "schema" });
  if (version?.version !== SCHEMA_VERSION) throw new Error("MongoDB storage is not initialized for this app version. Run bun run db:mongo:init.");
}
