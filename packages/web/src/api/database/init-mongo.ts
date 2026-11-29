import { backendFrom } from "./backend-config";
import { connectMongo } from "./mongo-connection";
import { initializeMongo } from "./mongo-schema";

async function main() {
  const config = backendFrom(process.env);
  if (config.backend !== "mongodb") throw new Error("MongoDB initialization requires explicit DATABASE_BACKEND=mongodb.");
  const { database, client } = await connectMongo(config);
  try {
    await initializeMongo(database);
    console.log("MongoDB collections, indexes, and system defaults are ready. No tenant or user data was copied.");
  } finally { await client.close(); }
}
main().catch((error) => {
  // Do not print driver diagnostics that may include connection details.
  console.error(error instanceof Error && !('code' in error) ? error.message : "MongoDB initialization failed. Check the database privileges and existing indexes.");
  process.exitCode = 1;
});
