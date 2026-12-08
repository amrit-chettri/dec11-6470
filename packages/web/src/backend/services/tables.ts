import { ORPCError } from "@orpc/server";
import { and, desc, eq, inArray, isNotNull, isNull, count, ne } from "../database/query";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";
import { attachItems, computeSessionBill, loadSessionOrders } from "./bills";
import { calculateBill } from "./money";
import { assertBillEditable, getFinalizedBill } from "./table-payment";
import { getSettings } from "./restaurants";

export type TableStatus = (typeof s.TABLE_STATUSES)[number];

const now = () => new Date();

/** Lists all tables with a summary of their active session (for the overview grid). */
export async function listTableSummaries(db: DB, rid: number) {
  const tables = await db
    .select()
    .from(s.restaurantTables)
    .where(and(eq(s.restaurantTables.restaurantId, rid), isNull(s.restaurantTables.archivedAt)))
    .orderBy(s.restaurantTables.tableNumber);
  const settings = await getSettings(db, rid);

  const activeIds = tables
    .map((t) => t.activeSessionId)
    .filter((id): id is number => id !== null);
  const sessions = activeIds.length
    ? await db
        .select()
        .from(s.tableSessions)
        .where(
          and(eq(s.tableSessions.restaurantId, rid), inArray(s.tableSessions.id, activeIds)),
        )
    : [];
  const sessionById = new Map(sessions.map((x) => [x.id, x]));
  const finalTotals = activeIds.length ? await db.select({ id: s.finalizedTableBills.sessionId, total: s.finalizedTableBills.totalCents })
    .from(s.finalizedTableBills).where(and(eq(s.finalizedTableBills.restaurantId, rid), inArray(s.finalizedTableBills.sessionId, activeIds))) : [];
  const totalById = new Map(finalTotals.map(({ id, total }) => [id, total]));

  const orders = activeIds.length
    ? (
        await db
          .select()
          .from(s.orders)
          .where(
            and(
              eq(s.orders.restaurantId, rid),
              inArray(s.orders.tableSessionId, activeIds),
              ne(s.orders.status, "cancelled"),
            ),
          )
          .orderBy(s.orders.createdAt, s.orders.id)
      )
    : [];
  const withItems = await attachItems(db, rid, orders);
  const ordersBySession = new Map<number, typeof withItems>();
  for (const o of withItems) {
    const list = ordersBySession.get(o.tableSessionId!) ?? [];
    list.push(o);
    ordersBySession.set(o.tableSessionId!, list);
  }

  return tables.map((table) => {
    const session = table.activeSessionId ? sessionById.get(table.activeSessionId) : undefined;
    const sessionOrders = session ? ordersBySession.get(session.id) ?? [] : [];
    const bill = session
      ? calculateBill({
          lines: sessionOrders.flatMap((o) =>
            o.items.map((i) => ({ quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
          ),
          discountCents: session.discountCents,
          taxRateBps: settings.taxRateBps,
        })
      : null;
    return {
      id: table.id,
      tableNumber: table.tableNumber,
      status: table.status,
      activeSession: session
        ? {
            id: session.id,
            sessionNumber: session.sessionNumber,
            startedAt: session.startedAt,
            orderCount: sessionOrders.length,
            itemCount: sessionOrders.reduce((n, o) => n + o.itemCount, 0),
            firstOrderAt: sessionOrders[0]?.createdAt ?? session.startedAt,
            totalCents: totalById.get(session.id) ?? bill!.totalCents,
          }
        : null,
    };
  });
}

/** Tables a customer may pick at checkout. Reserved tables are never returned as selectable. */
export async function listCheckoutTables(db: DB, rid: number) {
  const tables = await db
    .select({
      id: s.restaurantTables.id,
      tableNumber: s.restaurantTables.tableNumber,
      status: s.restaurantTables.status,
      activeSessionId: s.restaurantTables.activeSessionId,
    })
    .from(s.restaurantTables)
    .where(and(eq(s.restaurantTables.restaurantId, rid), isNull(s.restaurantTables.archivedAt)))
    .orderBy(s.restaurantTables.tableNumber);
  const ids = tables.flatMap((t) => t.activeSessionId === null ? [] : [t.activeSessionId]);
  const locked = ids.length ? await db.select({ id: s.finalizedTableBills.sessionId }).from(s.finalizedTableBills)
    .where(and(eq(s.finalizedTableBills.restaurantId, rid), inArray(s.finalizedTableBills.sessionId, ids))) : [];
  const final = new Set(locked.map((row) => row.id));
  return tables.map(({ activeSessionId, ...t }) => ({
    ...t,
    finalized: activeSessionId !== null && final.has(activeSessionId),
    selectable: t.status !== "reserved" && (activeSessionId === null || !final.has(activeSessionId)),
  }));
}

/** A table of this restaurant. Tables of other restaurants are reported as not found. */
export async function getTable(db: DB, rid: number, id: number) {
  const [table] = await db
    .select()
    .from(s.restaurantTables)
    .where(and(eq(s.restaurantTables.restaurantId, rid), eq(s.restaurantTables.id, id)));
  if (!table) throw new ORPCError("NOT_FOUND", { message: "Table not found" });
  return table;
}

/** Archived rows remain available for their session and billing history. */
export async function listArchivedTables(db: DB, rid: number) {
  return db.select({ id: s.restaurantTables.id, tableNumber: s.restaurantTables.tableNumber })
    .from(s.restaurantTables)
    .where(and(eq(s.restaurantTables.restaurantId, rid), isNotNull(s.restaurantTables.archivedAt)))
    .orderBy(s.restaurantTables.tableNumber);
}

export async function createTable(db: DB, rid: number, input: { tableNumber: number }) {
  const [row] = await db
    .insert(s.restaurantTables)
    .values({ restaurantId: rid, tableNumber: input.tableNumber, status: "available" })
    .onConflictDoUpdate({
      target: [s.restaurantTables.restaurantId, s.restaurantTables.tableNumber],
      set: { archivedAt: null, status: "available", updatedAt: now() },
      setWhere: isNotNull(s.restaurantTables.archivedAt),
    })
    .returning();
  if (!row) throw new ORPCError("CONFLICT", { message: `Table ${input.tableNumber} already exists` });
  return row;
}

export async function removeTable(db: DB, rid: number, id: number) {
  const removedAt = now();
  const [row] = await db.update(s.restaurantTables)
    .set({ archivedAt: removedAt, status: "available", updatedAt: removedAt })
    .where(and(
      eq(s.restaurantTables.restaurantId, rid),
      eq(s.restaurantTables.id, id),
      isNull(s.restaurantTables.activeSessionId),
      isNull(s.restaurantTables.archivedAt),
    ))
    .returning({ id: s.restaurantTables.id });
  if (row) return row;
  const table = await getTable(db, rid, id);
  if (table.archivedAt) throw new ORPCError("NOT_FOUND", { message: "Table already removed" });
  throw new ORPCError("CONFLICT", { message: "This table is in use. Close its dining session before removing it." });
}

/**
 * Admin status change. Only available <-> reserved is allowed manually.
 * "occupied" is derived from having an active session, so it is never set by hand.
 */
export async function setTableStatus(
  db: DB,
  rid: number,
  input: { id: number; status: "available" | "reserved" },
) {
  return db.transaction(async (tx) => {
    const table = await getTable(tx, rid, input.id);
    if (table.archivedAt) throw new ORPCError("CONFLICT", { message: "Add this table again before changing its status." });
    if (table.activeSessionId !== null) {
      throw new ORPCError("CONFLICT", {
        message: "This table has an active dining session. Close the session first.",
      });
    }
    const [row] = await tx
      .update(s.restaurantTables)
      .set({ status: input.status, updatedAt: now() })
      .where(
        and(
          eq(s.restaurantTables.restaurantId, rid),
          eq(s.restaurantTables.id, input.id),
          isNull(s.restaurantTables.activeSessionId),
          isNull(s.restaurantTables.archivedAt),
        ),
      )
      .returning();
    if (!row) throw new ORPCError("CONFLICT", { message: "Table status changed. Try again." });
    return row;
  });
}

export async function listTableSessions(db: DB, rid: number, tableId: number) {
  await getTable(db, rid, tableId);
  const sessions = await db
    .select()
    .from(s.tableSessions)
    .where(and(eq(s.tableSessions.restaurantId, rid), eq(s.tableSessions.tableId, tableId)))
    .orderBy(desc(s.tableSessions.sessionNumber));
  const orderCounts = sessions.length
    ? await db
        .select({
          sessionId: s.orders.tableSessionId,
          count: count(),
        })
        .from(s.orders)
        .where(
          and(
            eq(s.orders.restaurantId, rid),
            inArray(
              s.orders.tableSessionId,
              sessions.map((x) => x.id),
            ),
            ne(s.orders.status, "cancelled"),
          ),
        )
        .groupBy(s.orders.tableSessionId)
    : [];
  const countBy = new Map(orderCounts.map((c) => [c.sessionId, Number(c.count)]));
  return sessions.map((x) => ({
    id: x.id,
    sessionNumber: x.sessionNumber,
    sessionStatus: x.sessionStatus,
    startedAt: x.startedAt,
    closedAt: x.closedAt,
    orderCount: countBy.get(x.id) ?? 0,
    totalCents: x.sessionStatus === "closed" ? x.finalTotalCents ?? 0 : null,
  }));
}

/** A session of this restaurant. Sessions of other restaurants are reported as not found. */
async function getSession(db: DB, rid: number, sessionId: number) {
  const [session] = await db
    .select()
    .from(s.tableSessions)
    .where(and(eq(s.tableSessions.restaurantId, rid), eq(s.tableSessions.id, sessionId)));
  if (!session) throw new ORPCError("NOT_FOUND", { message: "Session not found" });
  return session;
}

/** Full session view: session, table, every order (including cancelled), and the bill. */
export async function getSessionDetail(db: DB, rid: number, sessionId: number) {
  const session = await getSession(db, rid, sessionId);
  const table = await getTable(db, rid, session.tableId);
  const settings = await getSettings(db, rid);
  const allOrders = await loadSessionOrders(db, rid, sessionId, { includeCancelled: true });
  const final = await getFinalizedBill(db, rid, sessionId);

  let bill;
  if (final) {
    const { subtotalCents, discountCents, taxableCents, taxCents, totalCents, taxRateBps } = final;
    const orders = allOrders.filter((order) => order.status !== "cancelled");
    bill = { subtotalCents, discountCents, taxableCents, taxCents, totalCents, taxRateBps,
      orderCount: orders.length, itemCount: orders.reduce((n, order) => n + order.itemCount, 0) };
  } else if (session.sessionStatus === "closed") {
    // Closed sessions show the snapshot taken at close time. It never changes afterwards.
    const billable = allOrders.filter((o) => o.status !== "cancelled");
    bill = {
      subtotalCents: session.finalSubtotalCents ?? 0,
      discountCents: session.discountCents,
      taxableCents:
        (session.finalSubtotalCents ?? 0) - session.discountCents,
      taxCents: session.finalTaxCents ?? 0,
      totalCents: session.finalTotalCents ?? 0,
      orderCount: billable.length,
      itemCount: billable.reduce((n, o) => n + o.itemCount, 0),
      taxRateBps: settings.taxRateBps,
    };
  } else {
    const live = await computeSessionBill(db, rid, session);
    bill = {
      subtotalCents: live.subtotalCents,
      discountCents: live.discountCents,
      taxableCents: live.taxableCents,
      taxCents: live.taxCents,
      totalCents: live.totalCents,
      orderCount: live.orderCount,
      itemCount: live.itemCount,
      taxRateBps: live.taxRateBps,
    };
  }

  return {
    session,
    table,
    currency: final?.currency ?? settings.currency,
    finalized: !!final,
    restaurant: { name: settings.name, tagline: settings.tagline, address: settings.address, phone: settings.phone },
    orders: allOrders,
    bill,
  };
}

/**
 * Closes an active session: computes the final bill from the database, snapshots it,
 * marks the session closed and frees the table. Orders are never deleted.
 * A conditional UPDATE guarantees a session can only be closed once even under races.
 */
export async function closeSession(db: DB, rid: number, sessionId: number) {
  return db.transaction(async (tx) => {
    const session = await getSession(tx, rid, sessionId);
    if (session.sessionStatus === "closed") {
      throw new ORPCError("CONFLICT", { message: "This session is already closed" });
    }

    const live = await computeSessionBill(tx, rid, session);
    const final = await getFinalizedBill(tx, rid, sessionId);
    const bill = final ? { ...live, subtotalCents: final.subtotalCents, discountCents: final.discountCents, taxableCents: final.taxableCents,
      taxCents: final.taxCents, totalCents: final.totalCents, taxRateBps: final.taxRateBps } : live;
    const closedAt = now();
    const closed = await tx
      .update(s.tableSessions)
      .set({
        sessionStatus: "closed",
        closedAt,
        finalSubtotalCents: bill.subtotalCents,
        finalTaxCents: bill.taxCents,
        finalTotalCents: bill.totalCents,
        updatedAt: closedAt,
      })
      .where(
        and(
          eq(s.tableSessions.restaurantId, rid),
          eq(s.tableSessions.id, sessionId),
          eq(s.tableSessions.sessionStatus, "active"),
        ),
      )
      .returning({ id: s.tableSessions.id });
    if (closed.length !== 1) {
      throw new ORPCError("CONFLICT", { message: "This session is already closed" });
    }

    await tx
      .update(s.restaurantTables)
      .set({ activeSessionId: null, status: "available", updatedAt: closedAt })
      .where(
        and(
          eq(s.restaurantTables.restaurantId, rid),
          eq(s.restaurantTables.id, session.tableId),
          eq(s.restaurantTables.activeSessionId, sessionId),
        ),
      );

    return { sessionId, closedAt, ...bill };
  });
}

/** Sets a flat discount on an ACTIVE session. Cannot exceed the current subtotal. */
export async function setSessionDiscount(
  db: DB,
  rid: number,
  input: { sessionId: number; discountCents: number },
) {
  return db.transaction(async (tx) => {
    const session = await getSession(tx, rid, input.sessionId);
    if (session.sessionStatus !== "active") {
      throw new ORPCError("CONFLICT", { message: "Discounts can only change on an active session" });
    }
    await assertBillEditable(tx, rid, session.id);
    const bill = await computeSessionBill(tx, rid, session);
    if (input.discountCents > bill.subtotalCents) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Discount cannot be larger than the current subtotal",
      });
    }
    const [row] = await tx
      .update(s.tableSessions)
      .set({ discountCents: input.discountCents, updatedAt: now() })
      .where(
        and(
          eq(s.tableSessions.restaurantId, rid),
          eq(s.tableSessions.id, input.sessionId),
          eq(s.tableSessions.sessionStatus, "active"),
        ),
      )
      .returning();
    return row;
  });
}

