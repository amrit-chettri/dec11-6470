// Isolated integration fixture; never pointed at a deployed database.
import { resolve, sep } from "node:path";

if (!process.env.DATABASE_URL?.startsWith("file:") || !process.env.SURFACE_TEST_FIXTURE) {
  throw new Error("Refusing to run surface fixture without an isolated local database.");
}
const buildDir = process.env.SURFACE_TEST_BUILD;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
  const address = new URL(request.url);
  if (address.pathname.startsWith("/api/")) {
    const { default: app } = await import("../src/api");
    return app.fetch(request);
  }
  if (!buildDir) return new Response(null, { status: 404 });
  const path = resolve(buildDir, `.${address.pathname}`);
  if (path.startsWith(buildDir + sep) && await Bun.file(path).exists()) return new Response(Bun.file(path));
  return new Response(Bun.file(resolve(buildDir, "index.html")));
} });
process.env.WEBSITE_URL ||= server.url.origin;
// Load config and register dependencies before telling the test to proceed.
await import("../src/api");
console.log(server.url.origin);
