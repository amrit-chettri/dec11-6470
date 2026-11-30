import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Db, MongoClient } from "mongodb";
import sharp from "sharp";
import { createOTP } from "@better-auth/utils/otp";
import { hashPassword, symmetricEncrypt } from "better-auth/crypto";
import { mongoLimiter } from "./mongo-rate-limit";
import { backendFrom } from "./backend-config";
import { connectMongo, requireInitialized } from "./mongo-connection";
import { initializeMongo } from "./mongo-schema";
import { eq } from "./query";
import * as s from "./schema";

const uri = process.env.MONGO_TEST_URI;
const testName = `hk_test_${crypto.randomUUID().replaceAll("-", "")}`;
const origin = "http://localhost:4200";
const password = "Mongo-contract-old-42";
const secret = crypto.randomUUID() + crypto.randomUUID();
const seed = "isolated-mongo-contract-authenticator";
let app: typeof import("../index").default;
let db: typeof import("./backend").db;
let raw: Db;
let client: MongoClient;
let owner = "";
let reviewer = "";
let rid = 0;
let other = 0;

async function request(path: string, body: unknown, cookie = "", restaurantId?: number) {
  const headers = new Headers({ "content-type": "application/json", origin, "x-forwarded-for": "127.0.0.1", cookie });
  if (restaurantId) headers.set("x-dashboard-restaurant", String(restaurantId));
  return app.fetch(new Request(`${origin}/api/${path}`, { method: "POST", headers, body: JSON.stringify(body) }));
}
async function rpc(path: string, input?: unknown, cookie?: string, restaurantId?: number, status = 200) {
  const response = await request(`rpc/${path}`, input === undefined ? {} : { json: input }, cookie, restaurantId);
  const body = await response.json();
  if (response.status !== status) throw new Error(`${path}: expected ${status}, got ${response.status}: ${JSON.stringify(body.json)}`);
  return body.json;
}
async function login(path: string, input: unknown, status = 200) {
  const response = await request(`auth/sign-in/${path}`, input);
  if (response.status !== status) throw new Error(`sign-in: ${response.status} ${await response.text()}`);
  return (response.headers.getSetCookie() ?? []).map((c) => c.split(";", 1)[0]).join("; ");
}

const questions = [{ questionId: "first_pet", answer: "Marmalade" }, { questionId: "first_school", answer: "Blue Academy" }];
const signup = (phone: string, name: string) => rpc("account/signup", { name, phone, restaurantName: name, password, questions });

test("backend selection stays Turso unless explicitly enabled and rejects incomplete Mongo configuration", () => {
  expect(backendFrom({ MONGODB_URI: "mongodb://ignored" })).toEqual({ backend: "turso" });
  expect(() => backendFrom({ DATABASE_BACKEND: "other" })).toThrow();
  expect(() => backendFrom({ DATABASE_BACKEND: "mongodb", MONGODB_URI: "mongodb://localhost" })).toThrow();
});

describe.skipIf(!uri)("MongoDB replica-set contract", () => {
  beforeAll(async () => {
    // A separate, generated namespace on a disposable replica set. The app never loads Turso.
    const { client: init, database } = await connectMongo({ uri: uri!, name: testName });
    try {
      await expect(requireInitialized(database)).rejects.toThrow("not initialized");
      await initializeMongo(database);
      await initializeMongo(database);
      expect(await database.collection("restaurants").countDocuments()).toBe(0);
      expect(await database.collection("user").countDocuments()).toBe(0);
    } finally { await init.close(); }
    // Exercise the legacy all-in-one contract; split mounts have their own integration test.
    Object.assign(process.env, { HK_WEB_SURFACE: "combined", DATABASE_BACKEND: "mongodb", MONGODB_URI: uri, MONGODB_DATABASE: testName, DATABASE_URL: "not-a-turso-url", WEBSITE_URL: origin, BETTER_AUTH_SECRET: secret, PUBLIC_RESTAURANT_ID: "" });
    const backend = await import("./backend");
    expect(backend.turso).toBeNull();
    db = backend.db;
    raw = backend.mongo!.database;
    client = backend.mongo!.client;
    ({ default: app } = await import("../index"));
  }, 20_000);

  afterAll(async () => {
    if (!client) return;
    try { await raw.dropDatabase(); } finally { await client.close(); }
  });

  test("signup, phone and email sign-in, tenant memberships, pending access, and concurrent signup conflict", async () => {
    rid = (await signup("+15550007701", "First restaurant")).restaurantId;
    other = (await signup("+15550007702", "Second restaurant")).restaurantId;
    owner = await login("phone-number", { phoneNumber: "+15550007701", password });
    expect(owner).not.toBe("");
    expect((await rpc("restaurants/current", undefined, owner)).id).toBe(rid);
    expect((await rpc("restaurants/list", undefined, owner)).items.map((r: { id: number }) => r.id)).toEqual([rid]);
    await rpc("restaurants/select", { id: other }, owner, undefined, 403);
    await rpc("menu/list", { restaurantId: rid }, undefined, undefined, 403);
    await rpc("admin/menu/list", undefined, undefined, undefined, 401);
    await rpc("review/plan", undefined, owner, undefined, 403);
    const concurrent = await Promise.allSettled([signup("+15550007703", "Collision"), signup("+15550007703", "Collision")]);
    expect(concurrent.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    expect(concurrent.filter((entry) => entry.status === "rejected").map((entry) => String((entry as PromiseRejectedResult).reason))[0]).toContain("409");
    expect(await raw.collection("security_answers").countDocuments()).toBe(6);
    expect(await raw.collection("restaurant_access").countDocuments()).toBe(3);
    const id = crypto.randomUUID();
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx.insert(s.user).values({ id, name: "Reviewer", email: "reviewer@example.test", role: "platform_reviewer", createdAt: now, updatedAt: now });
      await tx.insert(s.account).values({ id: crypto.randomUUID(), userId: id, accountId: id, providerId: "credential", password: await hashPassword(password), createdAt: now, updatedAt: now });
      await tx.insert(s.platformReviewers).values({ userId: id, totpCiphertext: await symmetricEncrypt({ key: secret, data: seed }) });
    });
    reviewer = await login("email", { email: "reviewer@example.test", password });
    await rpc("review/restaurants", {}, reviewer, undefined, 412);
    const code = await createOTP(seed).totp();
    await rpc("review/verify", { code }, reviewer);
    await rpc("review/verify", { code }, reviewer, undefined, 401);
    expect((await rpc("review/restaurants", {}, reviewer)).items.find((row: { id: number }) => row.id === rid).ownerName).toBe("First restaurant");
  }, 15_000);

  test("billing review and audit, one pending request, term activation and paid tenant guard", async () => {
    await db.update(s.billingPlan).set({ qrPng: "isolated test QR", recipientName: "Test Bank" }).where(eq(s.billingPlan.id, 1));
    const paymentInput = { reference: "MONGO-DEPOSIT-701", planVersion: 1 };
    const inputs = await Promise.allSettled([rpc("billing/submit", paymentInput, owner, rid), rpc("billing/submit", paymentInput, owner, rid)]);
    expect(inputs.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const queue = await rpc("review/queue", { status: "pending" }, reviewer);
    expect(queue.items).toHaveLength(1);
    const requestId = queue.items[0].id;
    const decision = { action: "approve", bankReference: paymentInput.reference, receivedCents: 1_000_000 };
    await rpc("review/decide", { id: requestId, decision: { ...decision, receivedCents: 100 } }, reviewer, undefined, 400);
    await rpc("review/decide", { id: requestId, decision }, reviewer);
    expect((await rpc("billing/status", undefined, owner, rid)).state).toBe("active");
    expect((await rpc("review/subscriptions", {}, reviewer)).items[0].restaurantId).toBe(rid);
    expect(await raw.collection("billing_audit").countDocuments({ restaurantId: rid })).toBe(2);
    await rpc("menu/list", { restaurantId: other }, undefined, undefined, 403);
  });

  test("settings, users, menu, concurrent dine-in orders, report counts, historical bill snapshot and table restore", async () => {
    const admin = (path: string, input?: unknown, status = 200) => rpc(`admin/${path}`, input, owner, rid, status);
    await admin("settings/update", { name: "Updated restaurant", taxRateBps: 1000 });
    expect((await rpc("restaurants/current", undefined, owner)).name).toBe("Updated restaurant");
    await admin("users/create", { name: "New staff", phone: "+15550007704", password });
    expect((await admin("users/list")).map((u: { role: string }) => u.role)).toEqual(["staff", "owner"]);
    const item = await admin("menu/create", { name: "Thukpa", category: "Soup", priceCents: 18000 });
    const table = await admin("tables/create", { tableNumber: 12 });
    await admin("tables/create", { tableNumber: 12 }, 409);
    const input = { restaurantId: rid, tableId: table.id, orderType: "dine_in", customerName: "Local QA", items: [{ menuItemId: item.id, quantity: 2 }] };
    const placements = await Promise.all(Array.from({ length: 4 }, () => rpc("checkout/placeOrder", input)));
    expect(new Set(placements.map((x) => x.orderId)).size).toBe(4);
    expect(await raw.collection("table_sessions").countDocuments({ tableId: table.id, sessionStatus: "active" })).toBe(1);
    const detail = await admin("tables/get", { id: table.id });
    const sessionId = detail.table.activeSessionId;
    expect(detail.sessions[0].orderCount).toBe(4);
    const overview = await admin("reports/overview");
    expect(overview).toMatchObject({ ordersToday: 4, occupiedTables: 1, openOrders: 4, grossSalesTodayCents: 144000 });
    expect((await admin("reports/sales", { days: 1 })).totalGrossCents).toBe(144000);
    await admin("menu/delete", { id: item.id });
    const lines = await raw.collection("order_items").find({ restaurantId: rid }).toArray();
    expect(lines).toHaveLength(4);
    expect(lines.every((line) => line.menuItemId === null && line.itemNameSnapshot === "Thukpa" && line.unitPriceCents === 18000)).toBeTrue();
    await admin("sessions/setDiscount", { id: sessionId, discountCents: 10000 });
    const closed = await admin("sessions/close", { id: sessionId });
    expect(closed.totalCents).toBe(147400);
    await admin("tables/remove", { id: table.id });
    expect(await admin("tables/list")).toHaveLength(0);
    expect((await admin("tables/create", { tableNumber: 12 })).id).toBe(table.id);
    expect((await admin("tables/get", { id: table.id })).sessions[0].orderCount).toBe(4);
    await rpc("checkout/placeOrder", { ...input, restaurantId: other }, undefined, undefined, 403);
  }, 20_000);

  test("owner QR is tenant-scoped and only appears on a finalized combined table bill", async () => {
    const admin = (path: string, input?: unknown, status = 200) => rpc(`admin/${path}`, input, owner, rid, status);
    const guest = (path: string, input: unknown, status = 200) => rpc(`checkout/${path}`, input, undefined, undefined, status);
    const staff = await login("phone-number", { phoneNumber: "+15550007704", password });
    await db.update(s.restaurantAccess).set({ paidUntil: new Date(Date.now() + 86_400_000) }).where(eq(s.restaurantAccess.restaurantId, other));
    const otherOwner = await login("phone-number", { phoneNumber: "+15550007702", password });
    const image = (await sharp({ create: { width: 160, height: 160, channels: 3, background: "white" } }).png().toBuffer()).toString("base64");
    const qrInput = { recipientName: "Restaurant bank", image };
    for (const [action, input] of [["get", undefined], ["save", qrInput], ["remove", undefined]] as const) {
      await rpc(`admin/paymentQr/${action}`, input, undefined, undefined, 401);
      await rpc(`admin/paymentQr/${action}`, input, staff, rid, 403);
    }
    await admin("paymentQr/save", { ...qrInput, image: "not-a-raster" }, 400);
    expect(await admin("paymentQr/get")).toBeNull();
    const qr = await admin("paymentQr/save", qrInput);
    expect(qr.recipientName).toBe(qrInput.recipientName);
    expect(await admin("paymentQr/get")).toEqual(qr);
    expect(await rpc("admin/paymentQr/get", undefined, otherOwner, other)).toBeNull();

    const item = await admin("menu/create", { name: "Test Mocha", category: "Coffee", priceCents: 5000 });
    const table = await admin("tables/create", { tableNumber: 81 });
    const placement = { restaurantId: rid, tableId: table.id, orderType: "dine_in", customerName: "Local QA", items: [{ menuItemId: item.id, quantity: 1 }] };
    const one = await guest("placeOrder", placement);
    const two = await guest("placeOrder", { ...placement, items: [{ menuItemId: item.id, quantity: 2 }] });
    const takeaway = await guest("placeOrder", { ...placement, orderType: "takeaway" });
    expect(takeaway.receipt).toBeNull();
    expect(one).not.toHaveProperty("qrPng");
    const receiptOne = { restaurantId: rid, orderId: one.orderId, receipt: one.receipt };
    const receiptTwo = { restaurantId: rid, orderId: two.orderId, receipt: two.receipt };
    await guest("tableBill", { ...receiptOne, receipt: "a".repeat(43) }, 404);
    await guest("finalizeTableBill", { ...receiptOne, receipt: two.receipt }, 404);
    await guest("tableBill", { ...receiptOne, restaurantId: other }, 404);
    expect(await guest("tableBill", receiptOne)).toEqual({ state: "open", billNumber: expect.any(Number), tableNumber: 81 });
    expect(await guest("tableBill", receiptTwo)).not.toHaveProperty("qrPng");
    expect((await guest("tables", { restaurantId: rid })).find((t: { id: number }) => t.id === table.id)).toEqual({ id: table.id, tableNumber: 81, status: "occupied", finalized: false, selectable: true });
    const { current } = await admin("tables/get", { id: table.id });
    await admin("sessions/setDiscount", { id: current.session.id, discountCents: 1000 });
    const [bill, concurrent] = await Promise.all([guest("finalizeTableBill", receiptTwo), guest("finalizeTableBill", receiptOne)]);
    expect(bill).toMatchObject({ state: "finalized", billNumber: current.session.id, tableNumber: 81, totalCents: 15400, currency: "NPR", ...qr });
    expect(concurrent).toEqual(bill);
    expect(await guest("tableBill", receiptOne)).toEqual(bill);
    expect((await guest("tables", { restaurantId: rid })).find((t: { id: number }) => t.id === table.id)).toMatchObject({ status: "occupied", finalized: true, selectable: false });
    await guest("placeOrder", placement, 409);
    await admin("sessions/setDiscount", { id: current.session.id, discountCents: 0 }, 409);
    await admin("orders/updateStatus", { orderId: two.orderId, status: "cancelled" }, 409);
    await admin("orders/updateStatus", { orderId: two.orderId, status: "preparing" });
    await admin("paymentQr/save", { ...qrInput, recipientName: "New bank" });
    await admin("paymentQr/remove");
    expect(await admin("paymentQr/get")).toBeNull();
    await admin("settings/update", { name: "Updated restaurant", taxRateBps: 0 });
    expect(await guest("tableBill", receiptTwo)).toEqual(bill);
    expect((await admin("sessions/close", { id: current.session.id })).totalCents).toBe(15400);
    expect(await guest("tableBill", receiptOne)).toEqual({ state: "closed", billNumber: current.session.id, tableNumber: 81 });
    const next = await guest("placeOrder", placement);
    expect(await guest("finalizeTableBill", { restaurantId: rid, orderId: next.orderId, receipt: next.receipt })).toMatchObject({ state: "finalized", totalCents: 5000, qrPng: null, recipientName: null });
  }, 20_000);

  test("rollback spans multiple collections, durable rate limits, and recovery revokes previous sessions", async () => {
    await expect(db.transaction(async (tx) => {
      const [row] = await tx.insert(s.restaurants).values({ name: "Rollback fixture" }).returning();
      await tx.insert(s.restaurantSettings).values({ restaurantId: row.id, name: row.name });
      throw new Error("revert all");
    })).rejects.toThrow("revert all");
    expect(await raw.collection("restaurants").findOne({ name: "Rollback fixture" })).toBeNull();
    expect(await raw.collection("restaurant_settings").findOne({ name: "Rollback fixture" })).toBeNull();
    const attempts = await Promise.all(Array.from({ length: 8 }, () => mongoLimiter(raw, "qa").consume("same key", { max: 3, windowMs: 60_000 })));
    expect(attempts.filter(({ allowed }) => allowed)).toHaveLength(3);
    expect(await raw.collection("form_rate_limits").countDocuments()).toBeGreaterThan(1);
    const phone = "+15550007701";
    await rpc("account/recovery/reset", { phone, answers: questions, newPassword: "Mongo-contract-new-42" });
    await rpc("restaurants/current", undefined, owner, undefined, 401);
    await login("phone-number", { phoneNumber: phone, password }, 401);
    const newSession = await login("phone-number", { phoneNumber: phone, password: "Mongo-contract-new-42" });
    expect((await rpc("restaurants/current", undefined, newSession)).id).toBe(rid);
    expect(await raw.collection("billing_plan").findOne({ id: 1 })).not.toBeNull();
  });
});
