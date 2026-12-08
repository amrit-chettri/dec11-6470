import { defineConfig } from "drizzle-kit";

if ((process.env.DATABASE_BACKEND ?? "turso") !== "turso") {
  throw new Error("Drizzle schema commands are Turso-only. For MongoDB use db:mongo:init.");
}

export default defineConfig({
  dialect: "turso",
  schema: "./src/backend/database/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
    authToken: process.env.DATABASE_AUTH_TOKEN,
  },
});
