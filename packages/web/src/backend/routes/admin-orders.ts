import { z } from "zod";
import { adminOnly } from "../middleware/auth";
import { db } from "../database/backend";
import { ORDER_STATUSES, ORDER_TYPES } from "../database/schema";
import { listOrders, orderSummary, updateOrderStatus } from "../services/orders";

export const adminOrders = {
  list: adminOnly
    .input(
      z.object({
        status: z.enum(ORDER_STATUSES).optional(),
        orderType: z.enum(ORDER_TYPES).optional(),
        limit: z.number().int().min(1).max(500).default(200),
      }),
    )
    .handler(({ input, context }) => listOrders(db, context.restaurantId, input)),

  /** Cash totals for the same filters: grand total and per-item breakdown. */
  summary: adminOnly
    .input(
      z.object({
        status: z.enum(ORDER_STATUSES).optional(),
        orderType: z.enum(ORDER_TYPES).optional(),
        sinceDays: z.number().int().min(1).max(365).optional(),
      }),
    )
    .handler(({ input, context }) => orderSummary(db, context.restaurantId, input)),

  updateStatus: adminOnly
    .input(
      z.object({
        orderId: z.number().int().positive(),
        status: z.enum(ORDER_STATUSES),
      }),
    )
    .handler(({ input, context }) => updateOrderStatus(db, context.restaurantId, input)),
};
