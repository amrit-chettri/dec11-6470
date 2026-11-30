import { createHmac, timingSafeEqual } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { DB } from "../database/db-type";
import { and, eq } from "../database/query";
import * as s from "../database/schema";
import { computeSessionBill } from "./bills";
import { getSettings } from "./restaurants";

/** Receipt capability, issued only to the browser that submitted a dine-in order. */
export function tableReceipt(rid: number, orderId: number) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("A strong auth secret is required for table receipts.");
  return createHmac("sha256", secret).update(`hk:table-receipt:v1:${rid}:${orderId}`).digest("base64url");
}

export async function getFinalizedBill(db: DB, rid: number, sessionId: number) {
  const [bill] = await db.select().from(s.finalizedTableBills)
    .where(and(eq(s.finalizedTableBills.restaurantId, rid), eq(s.finalizedTableBills.sessionId, sessionId)));
  return bill;
}

export async function assertBillEditable(db: DB, rid: number, sessionId: number) {
  const [locked] = await db.select({ id: s.finalizedTableBills.sessionId }).from(s.finalizedTableBills)
    .where(and(eq(s.finalizedTableBills.restaurantId, rid), eq(s.finalizedTableBills.sessionId, sessionId)));
  if (locked) throw new ORPCError("CONFLICT", { message: "This table bill is finalized. Ask restaurant staff for help." });
}

export async function customerTableBill(db: DB, rid: number, orderId: number, receipt: string, finalize: boolean) {
  const expected = Buffer.from(tableReceipt(rid, orderId));
  const received = Buffer.from(receipt);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new ORPCError("NOT_FOUND", { message: "Table bill not found on this device." });
  const load = async (tx: DB) => {
    const [order] = await tx.select({ sessionId: s.orders.tableSessionId }).from(s.orders)
      .where(and(eq(s.orders.id, orderId), eq(s.orders.restaurantId, rid)));
    if (!order?.sessionId) throw new ORPCError("NOT_FOUND", { message: "Table bill not found." });
    const [session] = await tx.select().from(s.tableSessions)
      .where(and(eq(s.tableSessions.id, order.sessionId), eq(s.tableSessions.restaurantId, rid)));
    if (!session) throw new ORPCError("NOT_FOUND", { message: "Table bill not found." });
    const [table] = await tx.select({ number: s.restaurantTables.tableNumber }).from(s.restaurantTables)
      .where(and(eq(s.restaurantTables.id, session.tableId), eq(s.restaurantTables.restaurantId, rid)));
    const reference = { tableNumber: table?.number ?? null, billNumber: session.id };
    if (session.sessionStatus === "closed") return { state: "closed" as const, ...reference };
    let snapshot = await getFinalizedBill(tx, rid, session.id);
    if (!snapshot && finalize) {
      const bill = await computeSessionBill(tx, rid, session);
      if (!bill.orderCount) throw new ORPCError("CONFLICT", { message: "There are no orders to finalize on this table." });
      const [payment] = await tx.select().from(s.restaurantPaymentQr).where(eq(s.restaurantPaymentQr.restaurantId, rid));
      const { currency } = await getSettings(tx, rid);
      const { subtotalCents, discountCents, taxableCents, taxCents, totalCents, taxRateBps } = bill;
      [snapshot] = await tx.insert(s.finalizedTableBills).values({
        sessionId: session.id, restaurantId: rid, subtotalCents, discountCents, taxableCents, taxCents, totalCents, taxRateBps, currency,
        recipientName: totalCents > 0 ? payment?.recipientName ?? null : null,
        qrPng: totalCents > 0 ? payment?.qrPng ?? null : null,
      }).returning();
    }
    if (!snapshot) return { state: "open" as const, ...reference };
    const { totalCents, currency, recipientName, qrPng } = snapshot;
    return { state: "finalized" as const, ...reference, totalCents, currency, recipientName, qrPng };
  };
  return finalize ? db.transaction(load) : load(db);
}
