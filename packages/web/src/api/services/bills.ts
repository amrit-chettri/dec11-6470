import { and, asc, eq, inArray, ne } from "../database/query";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";
import { calculateBill, type BillTotals } from "./money";
import { getSettings } from "./restaurants";

export type OrderWithItems = typeof s.orders.$inferSelect & {
  items: (typeof s.orderItems.$inferSelect)[];
  subtotalCents: number;
  itemCount: number;
};

/** Loads orders (with items) for a session. Cancelled orders are excluded from bills. */
export async function loadSessionOrders(
  db: DB,
  rid: number,
  sessionId: number,
  opts: { includeCancelled?: boolean } = {},
): Promise<OrderWithItems[]> {
  const conditions = [
    eq(s.orders.restaurantId, rid),
    eq(s.orders.tableSessionId, sessionId),
  ];
  if (!opts.includeCancelled) conditions.push(ne(s.orders.status, "cancelled"));
  const rows = await db
    .select()
    .from(s.orders)
    .where(and(...conditions))
    .orderBy(asc(s.orders.createdAt), asc(s.orders.id));
  return attachItems(db, rid, rows);
}

/** Attaches items and computed subtotals to a list of order rows (one items query). */
export async function attachItems(
  db: DB,
  rid: number,
  rows: (typeof s.orders.$inferSelect)[],
): Promise<OrderWithItems[]> {
  if (rows.length === 0) return [];
  const items = await db
    .select()
    .from(s.orderItems)
    .where(and(eq(s.orderItems.restaurantId, rid), inArray(s.orderItems.orderId, rows.map((r) => r.id))))
    .orderBy(asc(s.orderItems.id));
  const byOrder = new Map<number, (typeof s.orderItems.$inferSelect)[]>();
  for (const item of items) {
    const list = byOrder.get(item.orderId) ?? [];
    list.push(item);
    byOrder.set(item.orderId, list);
  }
  return rows.map((row) => {
    const own = byOrder.get(row.id) ?? [];
    return {
      ...row,
      items: own,
      subtotalCents: own.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0),
      itemCount: own.reduce((sum, i) => sum + i.quantity, 0),
    };
  });
}

export type SessionBill = BillTotals & {
  orders: OrderWithItems[];
  orderCount: number;
  itemCount: number;
  taxRateBps: number;
};

/**
 * The bill for a session, computed from the database on every call.
 * For closed sessions the stored snapshot is what the bill shows (see closeSession),
 * so this function is only the source of truth for ACTIVE sessions and for the close itself.
 */
export async function computeSessionBill(
  db: DB,
  rid: number,
  session: typeof s.tableSessions.$inferSelect,
): Promise<SessionBill> {
  const settings = await getSettings(db, rid);
  const taxRateBps = settings.taxRateBps ?? 0;
  const orders = await loadSessionOrders(db, rid, session.id);
  const lines = orders.flatMap((o) =>
    o.items.map((i) => ({ quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
  );
  const totals = calculateBill({
    lines,
    discountCents: session.discountCents,
    taxRateBps,
  });
  return {
    ...totals,
    orders,
    orderCount: orders.length,
    itemCount: orders.reduce((sum, o) => sum + o.itemCount, 0),
    taxRateBps,
  };
}
