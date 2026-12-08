// Managed server entrypoint. Backend features are implemented in ../backend.
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { RouterClient } from "@orpc/server";
import { createApp } from "./__core/app";
import { ping } from "../backend/routes/ping";
import { menu } from "../backend/routes/menu";
import { settings } from "../backend/routes/settings";
import { checkout } from "../backend/routes/checkout";
import { adminTables, adminSessions } from "../backend/routes/admin-tables";
import { adminOrders } from "../backend/routes/admin-orders";
import { adminMenu } from "../backend/routes/admin-menu";
import { adminReports } from "../backend/routes/admin-reports";
import { adminPaymentQr } from "../backend/routes/admin-payment-qr";
import { adminSettings } from "../backend/routes/admin-settings";
import { adminUsers } from "../backend/routes/admin-users";
import { account } from "../backend/routes/account";
import { restaurants } from "../backend/routes/restaurants";
import { billing } from "../backend/routes/billing";
import { review } from "../backend/routes/review";
import { authOnSurface, browserBoundary } from "../backend/middleware/surface";
import { webSurface } from "../backend/surface";

// API features are oRPC procedures, one file per feature in ../backend/routes/,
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
