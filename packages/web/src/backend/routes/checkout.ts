import { z } from "zod";
import { ORPCError } from "@orpc/server";
import { base } from "../../api/__core/app";
import { db } from "../database/backend";
import { licensedPublicRestaurantId, storefrontInput, storefrontId } from "../services/public-access";
import { placeOrder } from "../services/orders";
import { customerTableBill, tableReceipt } from "../services/table-payment";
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

const billInput = z.object({ restaurantId: storefrontId, orderId: z.number().int().positive(), receipt: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

export const checkout = {
  tableBill: base.input(billInput).handler(async ({ input }) => customerTableBill(db,
    await licensedPublicRestaurantId(db, input.restaurantId), input.orderId, input.receipt, false)),
  finalizeTableBill: base.input(billInput).handler(async ({ input }) => customerTableBill(db,
    await licensedPublicRestaurantId(db, input.restaurantId), input.orderId, input.receipt, true)),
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
    const rid = await licensedPublicRestaurantId(db, input.restaurantId);
    const result = await placeOrder(db, rid, {
      ...input,
      tableId: input.orderType === "dine_in" ? input.tableId! : null,
    });
    return {
      orderId: result.orderId,
      orderType: result.orderType,
      tableNumber: result.tableNumber,
      subtotalCents: result.subtotalCents,
      receipt: result.tableSessionId !== null ? tableReceipt(rid, result.orderId) : null,
    };
  }),
};
