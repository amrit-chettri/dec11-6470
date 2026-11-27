import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { RouterClient } from "@orpc/server";
import { createApp } from "./__core/app";
import { auth } from "./auth";
import { ping } from "./routes/ping";
import { menu } from "./routes/menu";
import { settings } from "./routes/settings";
import { checkout } from "./routes/checkout";
import { adminTables, adminSessions } from "./routes/admin-tables";
import { adminOrders } from "./routes/admin-orders";
import { adminMenu } from "./routes/admin-menu";
import { adminReports } from "./routes/admin-reports";
import { adminSettings } from "./routes/admin-settings";
import { adminUsers } from "./routes/admin-users";
import { account } from "./routes/account";
import { restaurants } from "./routes/restaurants";
import { billing } from "./routes/billing";
import { review } from "./routes/review";

// API features are oRPC procedures, one file per feature in ./routes/,
// composed into this router — typed end-to-end via the clients.
export const router = {
  ping,
  menu,
  settings,
  checkout,
  account,
  restaurants,
  billing,
  review,
  admin: {
    tables: adminTables,
    sessions: adminSessions,
    orders: adminOrders,
    menu: adminMenu,
    reports: adminReports,
    settings: adminSettings,
    users: adminUsers,
  },
};

export type AppRouter = typeof router;
/** Typed client for the router — used by the web and mobile api clients. */
export type AppRouterClient = RouterClient<AppRouter>;

const app = createApp(router);

// Better Auth handler (sign-in, sign-out, session) — plain HTTP, full path.
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

// Same-origin policy for cookie-backed RPC. Reject before reading any request body.
// Vite builds an internal http: request behind the HTTPS preview proxy, so match
// the routed authority and use Fetch Metadata to reject cross-origin browsers.
const secured = new Hono();
secured.use("/api/rpc/*", async (c, next) => {
  const site = c.req.header("sec-fetch-site");
  const origin = c.req.header("origin");
  if (site === "cross-site" || site === "same-site") return c.text("Cross-origin requests are not allowed", 403);
  if (origin) {
    try {
      const url = new URL(origin);
      if (!/^https?:$/.test(url.protocol) || url.host !== new URL(c.req.url).host) return c.text("Cross-origin requests are not allowed", 403);
    } catch { return c.text("Cross-origin requests are not allowed", 403); }
  }
  c.header("Cache-Control", "no-store");
  await next();
});
secured.use("/api/rpc/*", bodyLimit({ maxSize: 730_000 }));
secured.route("/", app);

export default secured;
