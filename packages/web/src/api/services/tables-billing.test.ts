import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import * as s from "../database/schema";
import type { DB } from "../database/db-type";
import { listOrders, placeOrder, updateOrderStatus } from "./orders";
import { customerTableBill, tableReceipt } from "./table-payment";
import {
  closeSession,
  createTable,
  getSessionDetail,
  listArchivedTables,
  listCheckoutTables,
  listTableSessions,
  listTableSummaries,
  removeTable,
  setSessionDiscount,
  setTableStatus,
} from "./tables";

// Runs against a throwaway SQLite file with the real migrations applied.
const dir = mkdtempSync(join(tmpdir(), "hk-test-"));
const client = createClient({ url: `file:${join(dir, "test.db")}` });
const db = drizzle(client, { schema: s }) as unknown as DB;

const RID = 1; // created by migration 0001
let RID2: number;
let momoId: number;
let teaId: number;
let tableId: number;

beforeAll(async () => {
  await migrate(drizzle(client, { schema: s }), {
    migrationsFolder: join(import.meta.dirname, "../../../drizzle"),
  });
  const [momo] = await db
    .insert(s.menuItems)
    .values({ restaurantId: RID, name: "Momo", category: "Mains", priceCents: 30000, isAvailable: true })
    .returning();
  const [tea] = await db
    .insert(s.menuItems)
    .values({ restaurantId: RID, name: "Masala Tea", category: "Drinks", priceCents: 8000, isAvailable: true })
    .returning();
  momoId = momo.id;
  teaId = tea.id;
  const table = await createTable(db, RID, { tableNumber: 1 });
  tableId = table.id;
});

afterAll(() => {
  client.close();
  rmSync(dir, { recursive: true, force: true });
});

const dineIn = (items: { menuItemId: number; quantity: number }[]) =>
  placeOrder(db, RID, {
    orderType: "dine_in",
    customerName: "Test",
    customerPhone: "",
    notes: "",
    tableId,
    items: items.map((i) => ({ ...i, specialInstructions: "" })),
  });

const activeSessionId = async () => {
  const [t] = await db.select().from(s.restaurantTables).where(eq(s.restaurantTables.id, tableId));
  return t.activeSessionId;
};

describe("dine-in sessions and billing", () => {
  let session1: number;

  test("first dine-in order opens session 1 and occupies the table", async () => {
    const r = await dineIn([{ menuItemId: momoId, quantity: 2 }]);
    expect(r.tableSessionId).not.toBeNull();
    session1 = r.tableSessionId!;
    const sessions = await listTableSessions(db, RID, tableId);
    expect(sessions.length).toBe(1);
    expect(sessions[0].sessionNumber).toBe(1);
    expect(sessions[0].sessionStatus).toBe("active");
    const [t] = await db.select().from(s.restaurantTables).where(eq(s.restaurantTables.id, tableId));
    expect(t.status).toBe("occupied");
  });

  test("second order joins the same active session", async () => {
    const r = await dineIn([{ menuItemId: teaId, quantity: 1 }]);
    expect(r.tableSessionId).toBe(session1);
    expect((await listTableSessions(db, RID, tableId)).length).toBe(1);
  });

  test("the bill sums both orders", async () => {
    const detail = await getSessionDetail(db, RID, session1);
    // 2 x 300.00 + 1 x 80.00 = 680.00 => 68000 paisa
    expect(detail.bill.subtotalCents).toBe(68000);
    expect(detail.bill.totalCents).toBe(68000);
  });

  test("a menu price change does not alter already placed orders", async () => {
    await db.update(s.menuItems).set({ priceCents: 50000 }).where(eq(s.menuItems.id, momoId));
    const detail = await getSessionDetail(db, RID, session1);
    expect(detail.bill.subtotalCents).toBe(68000);
    // Reset for later tests.
    await db.update(s.menuItems).set({ priceCents: 30000 }).where(eq(s.menuItems.id, momoId));
  });

  test("cancelled orders are excluded from the bill but kept in the session", async () => {
    const r = await dineIn([{ menuItemId: teaId, quantity: 3 }]);
    await updateOrderStatus(db, RID, { orderId: r.orderId, status: "cancelled" });
    const detail = await getSessionDetail(db, RID, session1);
    expect(detail.bill.subtotalCents).toBe(68000);
    expect(detail.orders.some((o) => o.id === r.orderId && o.status === "cancelled")).toBe(true);
  });

  test("a discount can be set on an active session and reduces the total", async () => {
    await setSessionDiscount(db, RID, { sessionId: session1, discountCents: 5000 });
    const detail = await getSessionDetail(db, RID, session1);
    expect(detail.bill.totalCents).toBe(63000);
    await expect(
      setSessionDiscount(db, RID, { sessionId: session1, discountCents: 99999999 }),
    ).rejects.toThrow();
    await setSessionDiscount(db, RID, { sessionId: session1, discountCents: 0 });
  });

  test("close preserves orders, snapshots the bill and frees the table", async () => {
    const closed = await closeSession(db, RID, session1);
    expect(closed.totalCents).toBe(68000);
    expect(await activeSessionId()).toBeNull();
    const [t] = await db.select().from(s.restaurantTables).where(eq(s.restaurantTables.id, tableId));
    expect(t.status).toBe("available");
    const detail = await getSessionDetail(db, RID, session1);
    expect(detail.session.sessionStatus).toBe("closed");
    expect(detail.orders.length).toBe(3);
    expect(detail.bill.totalCents).toBe(68000);
  });

  test("closing twice is rejected", async () => {
    await expect(closeSession(db, RID, session1)).rejects.toThrow(/already closed/);
  });

  test("a new order after close starts session 2", async () => {
    const r = await dineIn([{ menuItemId: momoId, quantity: 1 }]);
    expect(r.tableSessionId).not.toBe(session1);
    const sessions = await listTableSessions(db, RID, tableId);
    expect(sessions.map((x) => x.sessionNumber)).toEqual([2, 1]);
    expect(sessions[0].sessionStatus).toBe("active");
  });

  test("old closed bills are unchanged by later orders", async () => {
    const detail = await getSessionDetail(db, RID, session1);
    expect(detail.bill.totalCents).toBe(68000);
    expect(detail.bill.orderCount).toBe(2);
  });

  test("the database rejects a second active session on the same table", async () => {
    // Concurrent requests are serialised by the write transaction and the
    // partial unique index. This asserts the index, the source of truth.
    const current = await activeSessionId();
    if (current === null) await dineIn([{ menuItemId: teaId, quantity: 1 }]);
    const activeNow = await activeSessionId();
    expect(activeNow).not.toBeNull();
    await expect(
      (async () => {
        await db.insert(s.tableSessions).values({
          restaurantId: RID,
          tableId,
          sessionNumber: 999,
          sessionStatus: "active",
          startedAt: new Date(),
        });
      })(),
    ).rejects.toThrow(/Failed query: insert into "table_sessions"/);
    expect(await activeSessionId()).toBe(activeNow);
  });

  test("reserved tables cannot take dine-in orders", async () => {
    const current = await activeSessionId();
    await closeSession(db, RID, current!);
    await setTableStatus(db, RID, { id: tableId, status: "reserved" });
    await expect(dineIn([{ menuItemId: teaId, quantity: 1 }])).rejects.toThrow(/reserved/);
    await setTableStatus(db, RID, { id: tableId, status: "available" });
  });

  test("tables with an active session cannot be set to reserved", async () => {
    await dineIn([{ menuItemId: teaId, quantity: 1 }]);
    await expect(setTableStatus(db, RID, { id: tableId, status: "reserved" })).rejects.toThrow(
      /active dining session/,
    );
  });

  test("empty orders and dine-in orders without a table are rejected", async () => {
    await expect(dineIn([])).rejects.toThrow(/empty/);
    await expect(
      placeOrder(db, RID, {
        orderType: "dine_in",
        customerName: "",
        customerPhone: "",
        notes: "",
        tableId: null,
        items: [{ menuItemId: teaId, quantity: 1, specialInstructions: "" }],
      }),
    ).rejects.toThrow(/Select a table/);
  });
});

describe("restaurant isolation", () => {
  let otherTableId: number;
  let otherItemId: number;
  let otherOrderId: number;
  let otherSessionId: number;

  beforeAll(async () => {
    const [r2] = await db.insert(s.restaurants).values({ name: "Second Kitchen" }).returning();
    RID2 = r2.id;
    const [item] = await db
      .insert(s.menuItems)
      .values({ restaurantId: RID2, name: "Other Momo", category: "Mains", priceCents: 1000 })
      .returning();
    otherItemId = item.id;
    // Same table number as restaurant 1 is allowed: numbers are unique per restaurant.
    const table = await createTable(db, RID2, { tableNumber: 1 });
    otherTableId = table.id;
    const r = await placeOrder(db, RID2, {
      orderType: "dine_in",
      customerName: "Other",
      customerPhone: "",
      notes: "",
      tableId: otherTableId,
      items: [{ menuItemId: otherItemId, quantity: 1, specialInstructions: "" }],
    });
    otherOrderId = r.orderId;
    otherSessionId = r.tableSessionId!;
  });

  test("table numbers are unique per restaurant, not globally", async () => {
    await expect(createTable(db, RID2, { tableNumber: 1 })).rejects.toThrow();
  });

  test("restaurant 1 cannot order another restaurant's menu item or table", async () => {
    await expect(
      placeOrder(db, RID, {
        orderType: "takeaway",
        customerName: "",
        customerPhone: "",
        notes: "",
        tableId: null,
        items: [{ menuItemId: otherItemId, quantity: 1, specialInstructions: "" }],
      }),
    ).rejects.toThrow(/does not exist/);
    await expect(
      placeOrder(db, RID, {
        orderType: "dine_in",
        customerName: "",
        customerPhone: "",
        notes: "",
        tableId: otherTableId,
        items: [{ menuItemId: teaId, quantity: 1, specialInstructions: "" }],
      }),
    ).rejects.toThrow(/no longer available/);
  });

  test("restaurant 1 cannot read or change another restaurant's sessions and orders", async () => {
    await expect(getSessionDetail(db, RID, otherSessionId)).rejects.toThrow();
    await expect(closeSession(db, RID, otherSessionId)).rejects.toThrow();
    await expect(
      setSessionDiscount(db, RID, { sessionId: otherSessionId, discountCents: 1 }),
    ).rejects.toThrow();
    await expect(
      updateOrderStatus(db, RID, { orderId: otherOrderId, status: "cancelled" }),
    ).rejects.toThrow(/not found/i);
    await expect(listTableSessions(db, RID, otherTableId)).rejects.toThrow();
    await expect(setTableStatus(db, RID, { id: otherTableId, status: "reserved" })).rejects.toThrow();
  });

  test("the database rejects an order line with a different tenant than its order", async () => {
    await expect(client.execute({
      sql: `INSERT INTO order_items (restaurant_id, order_id, item_name_snapshot, unit_price_cents, quantity, line_total_cents, created_at)
            VALUES (?, ?, 'Invalid cross-tenant line', 1000, 1, 1000, unixepoch())`,
      args: [RID, otherOrderId],
    })).rejects.toThrow(/Order item restaurant must match its order/);
  });

  test("listings only contain the restaurant's own rows", async () => {
    const mine = await listTableSummaries(db, RID);
    const theirs = await listTableSummaries(db, RID2);
    expect(mine.some((t) => t.id === otherTableId)).toBe(false);
    expect(theirs.map((t) => t.id)).toEqual([otherTableId]);
    const theirOrders = (await listOrders(db, RID2, { limit: 100 })).orders;
    expect(theirOrders.map((o) => o.id)).toEqual([otherOrderId]);
    const myOrders = (await listOrders(db, RID, { limit: 100 })).orders;
    expect(myOrders.length).toBeGreaterThan(0);
    expect(myOrders.some((o) => o.id === otherOrderId)).toBe(false);
    // Restaurant 2's order was untouched by the attempts above.
    const detail = await getSessionDetail(db, RID2, otherSessionId);
    expect(detail.orders[0].status).toBe("pending");
  });
});


test("removing a table preserves bills, blocks stale checkout, and allows re-adding its number", async () => {
  const table = await createTable(db, RID, { tableNumber: 42 });
  const other = await createTable(db, RID2, { tableNumber: 42 });
  const order = () => placeOrder(db, RID, {
    orderType: "dine_in", customerName: "Test", customerPhone: "", notes: "", tableId: table.id,
    items: [{ menuItemId: teaId, quantity: 1, specialInstructions: "" }],
  });
  await expect(removeTable(db, RID2, table.id)).rejects.toThrow(/Table not found/);
  const firstOrder = await order();
  await expect(removeTable(db, RID, table.id)).rejects.toThrow(/Close its dining session/);
  const sessionId = firstOrder.tableSessionId!;
  const closed = await closeSession(db, RID, sessionId);
  await removeTable(db, RID, table.id);
  expect((await listTableSummaries(db, RID)).some((t) => t.id === table.id)).toBe(false);
  expect((await listCheckoutTables(db, RID)).some((t) => t.id === table.id)).toBe(false);
  expect((await listCheckoutTables(db, RID2)).some((t) => t.id === other.id)).toBe(true);
  expect(await listArchivedTables(db, RID)).toEqual([{ id: table.id, tableNumber: 42 }]);
  expect(await listArchivedTables(db, RID2)).toEqual([]);
  await expect(order()).rejects.toThrow(/no longer available/);
  await expect(setTableStatus(db, RID, { id: table.id, status: "reserved" })).rejects.toThrow(/Add this table again/);
  expect((await getSessionDetail(db, RID, sessionId)).bill.totalCents).toBe(closed.totalCents);
  const restored = await createTable(db, RID, { tableNumber: 42 });
  expect(restored.id).toBe(table.id);
  expect(restored.archivedAt).toBeNull();
  expect(restored.status).toBe("available");
  const next = await order();
  expect((await getSessionDetail(db, RID, next.tableSessionId!)).session.sessionNumber).toBe(2);
});


test("SQLite finalization without a payment QR locks the bill until close", async () => {
  const priorSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "Local-only-billing-test-secret-with-enough-length";
  try {
    const table = await createTable(db, RID, { tableNumber: 651 });
    const order = await placeOrder(db, RID, { orderType: "dine_in", customerName: "Guest", customerPhone: "", notes: "", tableId: table.id, items: [{ menuItemId: teaId, quantity: 1, specialInstructions: "" }] });
    const receipt = tableReceipt(RID, order.orderId);
    expect(await customerTableBill(db, RID, order.orderId, receipt, false)).toMatchObject({ state: "open" });
    expect(await customerTableBill(db, RID, order.orderId, receipt, true)).toMatchObject({ state: "finalized", totalCents: 8000, qrPng: null });
    await expect(setSessionDiscount(db, RID, { sessionId: order.tableSessionId!, discountCents: 100 })).rejects.toThrow(/finalized/);
    expect((await closeSession(db, RID, order.tableSessionId!)).totalCents).toBe(8000);
    expect(await customerTableBill(db, RID, order.orderId, receipt, false)).toMatchObject({ state: "closed" });
  } finally {
    if (priorSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = priorSecret;
  }
});
