import { createClient } from "@libsql/client";
import { backendFrom } from "./backend-config";
import { connectMongo } from "./mongo-connection";
import { ImportError, importMongoToTurso } from "./mongo-turso-import";

let stage = "configuration";
try {
  const verifyOnly = process.argv[3] === "--verify-only" && process.argv.length === 4;
  if ((!verifyOnly && process.argv.length !== 3) || process.argv[2] !== "--source-quiesced") {
    throw new ImportError("Stop all source and target app writers first, then pass --source-quiesced.");
  }
  const config = backendFrom(process.env);
  if (config.backend !== "mongodb") throw new ImportError("Keep DATABASE_BACKEND=mongodb until the target has been verified.");
  const url = process.env.MIGRATION_TURSO_URL?.trim();
  const authToken = process.env.MIGRATION_TURSO_AUTH_TOKEN?.trim();
  if (!url || !authToken || !/^libsql:\/\//i.test(url) || url === process.env.DATABASE_URL?.trim()) {
    throw new ImportError("Use a fresh dedicated Turso URL and token in MIGRATION_TURSO_URL and MIGRATION_TURSO_AUTH_TOKEN.");
  }
  stage = "source connection";
  const { client, database } = await connectMongo(config);
  try {
    stage = "target connection";
    const target = createClient({ url, authToken });
    try {
      const result = await importMongoToTurso(database, target, process.env.BETTER_AUTH_SECRET ?? "", (message) => {
        stage = message;
        console.log(message);
      }, verifyOnly);
      console.log(JSON.stringify(result, null, 2));
      console.log("Target verified. Existing sessions, pending verification and MFA grants were intentionally not copied. No environment settings were changed.");
    } finally { target.close(); }
  } finally { await client.close(); }
} catch (error) {
  // Driver diagnostics can contain credentials, customer details or bound SQL values.
  console.error(error instanceof ImportError ? error.message : `Migration failed during ${stage}.`);
  console.error("Do not switch backends after a failure. The source was not modified.");
  process.exitCode = 1;
}
