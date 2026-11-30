import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { RouterClient } from "@orpc/server";
import { createApp } from "./__core/app";
import { ping } from "./routes/ping";
import { menu } from "./routes/menu";
import { settings } from "./routes/settings";
import { checkout } from "./routes/checkout";
import { adminTables, adminSessions } from "./routes/admin-tables";
import { adminOrders } from "./routes/admin-orders";
import { adminMenu } from "./routes/admin-menu";
import { adminReports } from "./routes/admin-reports";
import { adminPaymentQr } from "./routes/admin-payment-qr";
import { adminSettings } from "./routes/admin-settings";
import { adminUsers } from "./routes/admin-users";
import { account } from "./routes/account";
import { restaurants } from "./routes/restaurants";
import { billing } from "./routes/billing";
import { review } from "./routes/review";
import { authOnSurface, browserBoundary } from "./middleware/surface";
import { webSurface } from "./surface";

// API features are oRPC procedures, one file per feature in ./routes/,
// composed into this router — typed end-to-end via the clients.
const restaurantRouter = {
  ping,
  menu,
  settings,
  checkout,
  account,
  restaurants,
  billing,
  admin: {
    tables: adminTables,
    sessions: adminSessions,
    orders: adminOrders,
    menu: adminMenu,
    reports: adminReports,
    settings: adminSettings,
    paymentQr: adminPaymentQr,
    users: adminUsers,
  },
};

const platformRouter = { review };
export const router = { ...restaurantRouter, ...platformRouter };
export type AppRouter = typeof router;
export type AppRouterClient = RouterClient<AppRouter>;

// Mount only the applicable procedures, not a path check in front of the full router.
const app = createApp(webSurface === "platform" ? platformRouter : webSurface === "restaurant" ? restaurantRouter : router);
app.on(["GET", "POST"], "/api/auth/*", authOnSurface);

const secured = new Hono();
secured.use("/api/auth/*", browserBoundary);
secured.use("/api/rpc/*", browserBoundary);
secured.use("/api/rpc/*", bodyLimit({ maxSize: 730_000 }));
secured.route("/", app);

export default secured;
