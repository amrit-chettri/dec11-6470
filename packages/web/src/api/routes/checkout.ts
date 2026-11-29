import { z } from "zod";
import { ORPCError } from "@orpc/server";
import { base } from "../__core/app";
import { db } from "../database/backend";
import { licensedPublicRestaurantId, storefrontInput, storefrontId } from "../services/public-access";
import { placeOrder } from "../services/orders";
import { listCheckoutTables } from "../services/tables";

const placeOrderInput = z.object({
  restaurantId: storefrontId,
  orderType: z.enum(["dine_in", "takeaway"]),
  customerName: z.string().trim().min(1, "Name is required").max(80),
  customerPhone: z.string().trim().max(30).default(""),
  notes: z.string().trim().max(500).default(""),
  tableId: z.number().int().positive().nullable().optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(50),
        specialInstructions: z.string().trim().max(300).default(""),
      }),
    )
    .min(1, "Add at least one item")
    .max(100),
});

export const checkout = {
  /** Tables for the dine-in picker. Only table number and status are exposed. */
  tables: base.input(storefrontInput).handler(async ({ input }) => listCheckoutTables(db, await licensedPublicRestaurantId(db, input?.restaurantId))),
  /**
   * Places an order. The table is re-validated on the server: it must exist,
   * must not be reserved, and the session is resolved inside the transaction.
   */
  placeOrder: base.input(placeOrderInput).handler(async ({ input }) => {
    if (input.orderType === "dine_in" && !input.tableId) {
      throw new ORPCError("BAD_REQUEST", { message: "Select a table for dine-in orders" });
    }
    const result = await placeOrder(db, await licensedPublicRestaurantId(db, input?.restaurantId), {
      ...input,
      tableId: input.orderType === "dine_in" ? input.tableId! : null,
    });
    return {
      orderId: result.orderId,
      orderType: result.orderType,
      tableNumber: result.tableNumber,
      subtotalCents: result.subtotalCents,
    };
  }),
};
