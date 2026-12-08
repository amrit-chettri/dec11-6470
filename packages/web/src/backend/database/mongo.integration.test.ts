import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Db, MongoClient } from "mongodb";
import sharp from "sharp";
import { createClient } from "@libsql/client";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importMongoToTurso } from "./mongo-turso-import";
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
let app: typeof import("../../api").default;
let db: typeof import("./backend").db;
let raw: Db;
let client: MongoClient;
let owner = "";
let reviewer = "";
let rid = 0;
let other = 0;
let originalOtp: string;
let archivedQr: { recipientName: string; qrPng: string };
let migratedReceipt: { restaurantId: number; orderId: number; receipt: string };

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
    ({ default: app } = await import("../../api"));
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
    const code = originalOtp = await createOTP(seed).totp();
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
    archivedQr = qr;
    expect(await admin("paymentQr/save", qrInput)).toEqual(qr);
    expect(await raw.collection("restaurant_payment_qr_versions").countDocuments({ restaurantId: rid })).toBe(1);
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
    const next = await guest("placeOrder", { ...placement, customerPhone: "+15550007009", notes: "Leave at the counter" });
    migratedReceipt = { restaurantId: rid, orderId: next.orderId, receipt: next.receipt };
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
  test("migrates current and legacy Mongo into Turso with durable credentials, MFA and tenant history", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "hk-mongo-to-turso-"));
    const modern = createClient({ url: `file:${join(tmp, "modern.db")}` });
    const url = `file:${join(tmp, "legacy.db")}`;
    const target = createClient({ url });
    let fixture: ReturnType<typeof Bun.spawn> | undefined;
    try {
      const orders = await raw.collection("orders").countDocuments();
      const restaurants = await raw.collection("restaurants").countDocuments();
      const counters = raw.collection<{ _id: string; value: number }>("storage_counters");
      const counter = await counters.findOne({ _id: "orders" });
      const high = counter!.value + 37;
      await counters.updateOne({ _id: "orders" }, { $set: { value: high } });
      const date = new Date("2026-10-23T10:11:12.897Z");
      await raw.collection("orders").updateOne({ id: migratedReceipt.orderId }, { $set: { createdAt: date } });
      const unknown = raw.collection("unknown_business_records");
      await unknown.insertOne({ business: "must not be discarded" });
      await expect(importMongoToTurso(raw, modern, secret)).rejects.toThrow("unmapped collection");
      expect((await modern.execute("SELECT name FROM sqlite_schema")).rows).toHaveLength(0);
      await unknown.drop();
      expect(await importMongoToTurso(raw, modern, secret)).toMatchObject({ activeReviewers: 1, qrVersions: 2, rows: { restaurants, orders, finalized_table_bills: 2 } });
      await expect(importMongoToTurso(raw, modern, secret)).rejects.toThrow("fresh, empty database");
      expect(await importMongoToTurso(raw, modern, secret, undefined, true)).toMatchObject({ rows: { restaurants, orders } });
      await expect(modern.execute("UPDATE finalized_table_bills SET qr_version_id=-1")).rejects.toThrow();

      // Recreate the deployed v1 format inside the disposable source. A closed
      // bill and the active setting duplicate a QR; another bill has no QR.
      for (const row of await raw.collection("finalized_table_bills").find().toArray()) {
        const qr = row.qrVersionId == null ? null : await raw.collection("restaurant_payment_qr_versions").findOne({ id: row.qrVersionId });
        await raw.collection("finalized_table_bills").updateOne({ _id: row._id }, {
          $set: { qrPng: qr?.qrPng ?? null, recipientName: qr?.recipientName ?? null }, $unset: { qrVersionId: "" },
        });
      }
      await raw.collection("restaurant_payment_qr_versions").drop();
      await raw.collection("restaurant_payment_qr").insertOne({ restaurantId: rid, ...archivedQr });
      await raw.collection<{ _id: string; version: number }>("storage_metadata").updateOne({ _id: "schema" }, { $set: { version: 1 } });
      await counters.deleteOne({ _id: "restaurant_payment_qr_versions" });
      expect(await importMongoToTurso(raw, target, secret)).toMatchObject({ activeReviewers: 1, qrVersions: 1, rows: {
        restaurants, orders, restaurant_payment_qr: 1, finalized_table_bills: 2, payment_requests: 1, billing_audit: 2,
      } });
      expect(await raw.collection("restaurant_payment_qr").findOne({ restaurantId: rid })).toMatchObject(archivedQr);
      expect(await raw.collection("orders").countDocuments()).toBe(orders);
      expect(await raw.collection("session").countDocuments()).toBeGreaterThan(0);
      expect((await target.execute("SELECT count(*) AS n FROM session")).rows[0]?.n).toBe(0);
      expect((await target.execute("SELECT seq FROM sqlite_sequence WHERE name='orders'")).rows[0]?.seq).toBe(high);
      expect((await target.execute(`SELECT q.qr_version_id=b.qr_version_id AS shared
        FROM restaurant_payment_qr q JOIN finalized_table_bills b USING(restaurant_id) WHERE b.qr_version_id IS NOT NULL`)).rows[0]?.shared).toBe(1);
      expect((await target.execute({ sql: "SELECT customer_name, customer_phone, notes, created_at FROM orders WHERE id=?", args: [migratedReceipt.orderId] })).rows[0])
        .toMatchObject({ customer_name: "Local QA", customer_phone: "+15550007009", notes: "Leave at the counter", created_at: date.getTime() / 1000 });

      const server = Bun.spawn([process.execPath, "--no-env-file", join(import.meta.dir, "../../../tests/surface-server.ts")], {
        env: { PATH: process.env.PATH, DATABASE_URL: url, DATABASE_BACKEND: "turso", BETTER_AUTH_SECRET: secret, HK_WEB_SURFACE: "combined", SURFACE_TEST_FIXTURE: "yes" },
        stdout: "pipe", stderr: "inherit",
      });
      fixture = server;
      const stream = server.stdout.getReader();
      const { value } = await stream.read();
      stream.releaseLock();
      const web = new TextDecoder().decode(value).trim();
      expect(web).toStartWith("http://");
      const post = (path: string, payload: unknown, cookie = "") => fetch(`${web}/api/${path}`, {
        method: "POST", headers: { "content-type": "application/json", origin: web, cookie }, body: JSON.stringify(payload),
      });
      const signIn = async (path: string, payload: unknown) => {
        const response = await post(`auth/sign-in/${path}`, payload);
        expect(response.status).toBe(200);
        const cookie = response.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
        expect(cookie).not.toBe("");
        return cookie;
      };
      const newOwner = await signIn("phone-number", { phoneNumber: "+15550007701", password: "Mongo-contract-new-42" });
      const staff = await signIn("phone-number", { phoneNumber: "+15550007704", password });
      expect((await (await post("rpc/admin/paymentQr/get", {}, newOwner)).json()).json).toEqual(archivedQr);
      expect((await post("rpc/admin/paymentQr/get", {}, staff)).status).toBe(403);
      expect((await post("rpc/review/restaurants", { json: {} }, newOwner)).status).toBe(403);
      expect((await post("rpc/review/restaurants", { json: {} }, reviewer)).status).toBe(401);
      const newReviewer = await signIn("email", { email: "reviewer@example.test", password });
      expect((await post("rpc/review/restaurants", { json: {} }, newReviewer)).status).toBe(412);
      expect((await post("rpc/review/verify", { json: { code: originalOtp } }, newReviewer)).status).toBe(401);
      const code = await createOTP(seed).hotp(Math.floor(Date.now() / 30_000) + 1);
      expect((await post("rpc/review/verify", { json: { code } }, newReviewer)).status).toBe(200);
      const listing = await post("rpc/review/restaurants", { json: {} }, newReviewer);
      expect(listing.status).toBe(200);
      expect((await listing.json()).json.items).toHaveLength(restaurants);
      const receipt = await post("rpc/checkout/tableBill", { json: migratedReceipt });
      expect(receipt.status).toBe(200);
      expect((await receipt.json()).json).toMatchObject({ state: "finalized", totalCents: 5000, qrPng: null });
    } finally {
      if (fixture) { fixture.kill(); await fixture.exited; }
      modern.close(); target.close(); await rm(tmp, { recursive: true, force: true });
    }
  }, 20_000);
});
