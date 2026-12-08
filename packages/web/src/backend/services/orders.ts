import { ORPCError } from "@orpc/server";
import { and, desc, eq, gte, inArray, isNull, ne } from "../database/query";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";
import { attachItems } from "./bills";
import { assertBillEditable } from "./table-payment";
import { getSettings } from "./restaurants";

export type OrderType = (typeof s.ORDER_TYPES)[number];
export type OrderStatus = (typeof s.ORDER_STATUSES)[number];

export type PlaceOrderInput = {
  orderType: OrderType;
  customerName: string;
  customerPhone: string;
  notes: string;
  tableId?: number | null;
  items: { menuItemId: number; quantity: number; specialInstructions: string }[];
};

/** Status transitions. Cancelled and completed are terminal. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["preparing", "cancelled"],
  preparing: ["served", "cancelled"],
  served: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const isUniqueViolation = (err: unknown) =>
  err instanceof Error && /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(err.message);

/**
 * Places an order. Prices come from the menu table, never from the client.
 * Dine-in orders attach to the table's active session, or open a new one.
 * Everything happens in one write transaction. If two requests race to open a
 * session, the partial unique index rejects the loser and we retry, which then
 * reuses the winner's session.
 */
export async function placeOrder(db: DB, rid: number, input: PlaceOrderInput) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await placeOrderOnce(db, rid, input);
    } catch (err) {
      if (attempt < 3 && isUniqueViolation(err)) continue;
      throw err;
    }
  }
}

async function placeOrderOnce(db: DB, rid: number, input: PlaceOrderInput) {
  return db.transaction(async (tx) => {
    if (input.items.length === 0) {
      throw new ORPCError("BAD_REQUEST", { message: "Your order is empty" });
    }

    // Price lookup from the database.
    const ids = [...new Set(input.items.map((i) => i.menuItemId))];
    const menu = await tx
      .select()
      .from(s.menuItems)
      .where(and(eq(s.menuItems.restaurantId, rid), inArray(s.menuItems.id, ids)));
    const menuById = new Map(menu.map((m) => [m.id, m]));
    const unavailable: string[] = [];
    for (const id of ids) {
      const m = menuById.get(id);
      if (!m) throw new ORPCError("BAD_REQUEST", { message: `Menu item ${id} does not exist` });
      if (!m.isAvailable) unavailable.push(m.name);
    }
    if (unavailable.length) {
      throw new ORPCError("CONFLICT", {
        message: `Not available right now: ${unavailable.join(", ")}`,
      });
    }

    let tableId: number | null = null;
    let tableSessionId: number | null = null;
    let tableNumber: number | null = null;

    if (input.orderType === "dine_in") {
      if (!input.tableId) {
        throw new ORPCError("BAD_REQUEST", { message: "Select a table for dine-in orders" });
      }
      const [table] = await tx
        .select()
        .from(s.restaurantTables)
        .where(
          and(eq(s.restaurantTables.restaurantId, rid), eq(s.restaurantTables.id, input.tableId), isNull(s.restaurantTables.archivedAt)),
        );
      if (!table) throw new ORPCError("BAD_REQUEST", { message: "Selected table is no longer available. Please pick another table." });
      if (table.status === "reserved") {
        throw new ORPCError("CONFLICT", {
          message: `Table ${table.tableNumber} is reserved. Please pick another table.`,
        });
      }
      tableId = table.id;
      tableNumber = table.tableNumber;

      if (table.activeSessionId === null) {
        // Open a new session. Session numbers are sequential per table.
        const existing = await tx
          .select({ n: s.tableSessions.sessionNumber })
          .from(s.tableSessions)
          .where(eq(s.tableSessions.tableId, table.id))
          .orderBy(desc(s.tableSessions.sessionNumber))
          .limit(1);
        const nextNumber = (existing[0]?.n ?? 0) + 1;
        const nowDate = new Date();
        const [session] = await tx
          .insert(s.tableSessions)
          .values({
            restaurantId: rid,
            tableId: table.id,
            sessionNumber: nextNumber,
            sessionStatus: "active",
            startedAt: nowDate,
          })
          .returning();
        await tx
          .update(s.restaurantTables)
          .set({ activeSessionId: session.id, status: "occupied", updatedAt: nowDate })
          .where(eq(s.restaurantTables.id, table.id));
        tableSessionId = session.id;
      } else {
        // Reuse the active session, after checking it really belongs to this table and is open.
        const [session] = await tx
          .select()
          .from(s.tableSessions)
          .where(eq(s.tableSessions.id, table.activeSessionId));
        if (
          !session ||
          session.restaurantId !== rid ||
          session.tableId !== table.id ||
          session.sessionStatus !== "active"
        ) {
          throw new ORPCError("CONFLICT", {
            message: "Table session is out of date. Please try again.",
          });
        }
        await assertBillEditable(tx, rid, session.id);
        await tx
          .update(s.restaurantTables)
          .set({ status: "occupied", updatedAt: new Date() })
          .where(eq(s.restaurantTables.id, table.id));
        tableSessionId = session.id;
      }
    }

    const lines = input.items.map((i) => {
      const m = menuById.get(i.menuItemId)!;
      return {
        menuItemId: m.id,
        itemNameSnapshot: m.name,
        unitPriceCents: m.priceCents,
        quantity: i.quantity,
        lineTotalCents: m.priceCents * i.quantity,
        specialInstructions: i.specialInstructions,
      };
    });
    const subtotalCents = lines.reduce((sum, l) => sum + l.lineTotalCents, 0);

    const [order] = await tx
      .insert(s.orders)
      .values({
        restaurantId: rid,
        orderType: input.orderType,
        status: "pending",
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        notes: input.notes,
        tableId,
        tableSessionId,
        subtotalCents,
      })
      .returning();
    await tx.insert(s.orderItems).values(lines.map((l) => ({ ...l, restaurantId: rid, orderId: order.id })));

    return {
      orderId: order.id,
      orderType: input.orderType,
      tableNumber,
      tableSessionId,
      subtotalCents,
    };
  });
}

export async function updateOrderStatus(
  db: DB,
  rid: number,
  input: { orderId: number; status: OrderStatus },
) {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(s.orders)
      .where(and(eq(s.orders.restaurantId, rid), eq(s.orders.id, input.orderId)));
    if (!order) throw new ORPCError("NOT_FOUND", { message: "Order not found" });
    if (order.tableSessionId !== null) {
      const [session] = await tx
        .select({ sessionStatus: s.tableSessions.sessionStatus })
        .from(s.tableSessions)
        .where(eq(s.tableSessions.id, order.tableSessionId));
      if (session?.sessionStatus === "closed") {
        throw new ORPCError("CONFLICT", {
          message: "This order belongs to a closed session and can no longer change",
        });
      }
    }
    if (input.status === "cancelled" && order.tableSessionId !== null) await assertBillEditable(tx, rid, order.tableSessionId);
    if (!TRANSITIONS[order.status].includes(input.status)) {
      throw new ORPCError("CONFLICT", {
        message: `Cannot move an order from ${order.status} to ${input.status}`,
      });
    }
    // Conditional update: only applies if the status is still what we read.
    const updated = await tx
      .update(s.orders)
      .set({ status: input.status, updatedAt: new Date() })
      .where(
        and(
          eq(s.orders.restaurantId, rid),
          eq(s.orders.id, order.id),
          eq(s.orders.status, order.status),
        ),
      )
      .returning({ id: s.orders.id });
    if (updated.length !== 1) {
      throw new ORPCError("CONFLICT", { message: "Order changed while updating. Refresh and retry." });
    }
    return { orderId: order.id, status: input.status };
  });
}

export async function listOrders(
  db: DB,
  rid: number,
  filter: { status?: OrderStatus; orderType?: OrderType; limit: number },
) {
  const conditions = [eq(s.orders.restaurantId, rid)];
  if (filter.status) conditions.push(eq(s.orders.status, filter.status));
  if (filter.orderType) conditions.push(eq(s.orders.orderType, filter.orderType));
  const rows = await db
    .select()
    .from(s.orders)
    .where(and(...conditions))
    .orderBy(desc(s.orders.createdAt), desc(s.orders.id))
    .limit(filter.limit);
  const withItems = await attachItems(db, rid, rows);
  const tableIds = [...new Set(rows.map((r) => r.tableId).filter((x): x is number => x !== null))];
  const tables = tableIds.length
    ? await db
        .select({ id: s.restaurantTables.id, tableNumber: s.restaurantTables.tableNumber })
        .from(s.restaurantTables)
        .where(
          and(eq(s.restaurantTables.restaurantId, rid), inArray(s.restaurantTables.id, tableIds)),
        )
    : [];
  const tableNo = new Map(tables.map((t) => [t.id, t.tableNumber]));
  const settings = await getSettings(db, rid);
  return {
    currency: settings.currency,
    orders: withItems.map((o) => ({ ...o, tableNumber: o.tableId ? tableNo.get(o.tableId) ?? null : null })),
  };
}

/**
 * Cash totals across orders: grand total of item lines and a per-item breakdown.
 * Cancelled orders are excluded unless a status filter explicitly asks for them.
 */
export async function orderSummary(
  db: DB,
  rid: number,
  filter: { status?: OrderStatus; orderType?: OrderType; sinceDays?: number },
) {
  const conditions = [eq(s.orders.restaurantId, rid)];
  if (filter.status) conditions.push(eq(s.orders.status, filter.status));
  else conditions.push(ne(s.orders.status, "cancelled"));
  if (filter.orderType) conditions.push(eq(s.orders.orderType, filter.orderType));
  if (filter.sinceDays) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (filter.sinceDays - 1));
    conditions.push(gte(s.orders.createdAt, start));
  }
  const orderRows = await db
    .select({ id: s.orders.id })
    .from(s.orders)
    .where(and(...conditions));
  const ids = orderRows.map((o) => o.id);
  const lines = ids.length
    ? await db
        .select({
          name: s.orderItems.itemNameSnapshot,
          quantity: s.orderItems.quantity,
          lineTotalCents: s.orderItems.lineTotalCents,
        })
        .from(s.orderItems)
        .where(and(eq(s.orderItems.restaurantId, rid), inArray(s.orderItems.orderId, ids)))
    : [];

  const byItem = new Map<string, { name: string; quantity: number; totalCents: number }>();
  for (const l of lines) {
    const row = byItem.get(l.name) ?? { name: l.name, quantity: 0, totalCents: 0 };
    row.quantity += l.quantity;
    row.totalCents += l.lineTotalCents;
    byItem.set(l.name, row);
  }
  const items = [...byItem.values()].sort((a, b) => b.totalCents - a.totalCents);
  const settings = await getSettings(db, rid);
  return {
    currency: settings.currency,
    orderCount: ids.length,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    grandTotalCents: items.reduce((n, i) => n + i.totalCents, 0),
    items,
  };
}
