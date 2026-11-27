import { z } from "zod";
import { and, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { adminOnly } from "../middleware/auth";
import { db } from "../database";
import * as s from "../database/schema";
import { getSettings } from "../services/restaurants";
import { DAY_MS, nepalDayKey, nepalDayRange } from "../services/nepal-day";

/** Sum of non-cancelled order item lines for a set of orders. Uses the stored item snapshots. */
async function itemLines(rid: number, orderIds: number[]) {
  if (orderIds.length === 0) return [];
  return db
    .select({
      orderId: s.orderItems.orderId,
      name: s.orderItems.itemNameSnapshot,
      quantity: s.orderItems.quantity,
      lineTotalCents: s.orderItems.lineTotalCents,
    })
    .from(s.orderItems)
    .where(and(eq(s.orderItems.restaurantId, rid), inArray(s.orderItems.orderId, orderIds)));
}

export const adminReports = {
  /** Today's snapshot: orders, active tables, and gross item sales for today. */
  overview: adminOnly.handler(async ({ context }) => {
    const rid = context.restaurantId;
    const { from, until } = nepalDayRange(new Date(), 1);
    const todayOrders = await db
      .select({ id: s.orders.id, status: s.orders.status, orderType: s.orders.orderType })
      .from(s.orders)
      .where(
        and(
          eq(s.orders.restaurantId, rid),
          gte(s.orders.createdAt, from),
          lt(s.orders.createdAt, until),
          ne(s.orders.status, "cancelled"),
        ),
      );
    const lines = await itemLines(rid, todayOrders.map((o) => o.id));
    const [tableCounts] = await db
      .select({
        occupied: sql<number>`sum(case when ${s.restaurantTables.activeSessionId} is not null then 1 else 0 end)`,
        total: sql<number>`count(*)`,
      })
      .from(s.restaurantTables)
      .where(and(eq(s.restaurantTables.restaurantId, rid), isNull(s.restaurantTables.archivedAt)));
    const [pending] = await db
      .select({ n: sql<number>`count(*)` })
      .from(s.orders)
      .where(
        and(eq(s.orders.restaurantId, rid), inArray(s.orders.status, ["pending", "preparing"])),
      );
    const settings = await getSettings(db, rid);
    return {
      currency: settings.currency,
      ordersToday: todayOrders.length,
      dineInToday: todayOrders.filter((o) => o.orderType === "dine_in").length,
      takeawayToday: todayOrders.filter((o) => o.orderType === "takeaway").length,
      grossSalesTodayCents: lines.reduce((sum, l) => sum + l.lineTotalCents, 0),
      occupiedTables: Number(tableCounts?.occupied ?? 0),
      totalTables: Number(tableCounts?.total ?? 0),
      openOrders: Number(pending?.n ?? 0),
    };
  }),

  /**
   * Sales over the last N days. Gross item sales (before discounts and tax),
   * per day and top items. Cancelled orders are excluded.
   */
  sales: adminOnly
    .input(z.object({ days: z.number().int().min(1).max(90).default(14) }))
    .handler(async ({ input, context }) => {
      const rid = context.restaurantId;
      const { from, until } = nepalDayRange(new Date(), input.days);
      const rows = await db
        .select({ id: s.orders.id, createdAt: s.orders.createdAt })
        .from(s.orders)
        .where(
          and(
            eq(s.orders.restaurantId, rid),
            gte(s.orders.createdAt, from),
            lt(s.orders.createdAt, until),
            ne(s.orders.status, "cancelled"),
          ),
        );
      const createdAt = new Map(rows.map((r) => [r.id, r.createdAt]));
      const lines = await itemLines(rid, rows.map((r) => r.id));

      const perDay = new Map<string, { date: string; orders: number; grossCents: number }>();
      for (let i = 0; i < input.days; i++) {
        const key = nepalDayKey(new Date(from.getTime() + i * DAY_MS));
        perDay.set(key, { date: key, orders: 0, grossCents: 0 });
      }
      for (const r of rows) {
        const key = nepalDayKey(r.createdAt);
        const bucket = perDay.get(key);
        if (bucket) bucket.orders += 1;
      }
      const top = new Map<string, { name: string; quantity: number; grossCents: number }>();
      for (const l of lines) {
        const d = perDay.get(nepalDayKey(createdAt.get(l.orderId)!));
        if (d) d.grossCents += l.lineTotalCents;
        const t = top.get(l.name) ?? { name: l.name, quantity: 0, grossCents: 0 };
        t.quantity += l.quantity;
        t.grossCents += l.lineTotalCents;
        top.set(l.name, t);
      }
      const settings = await getSettings(db, rid);
      return {
        currency: settings.currency,
        days: [...perDay.values()],
        totalGrossCents: lines.reduce((sum, l) => sum + l.lineTotalCents, 0),
        totalOrders: rows.length,
        topItems: [...top.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 10),
      };
    }),
};
