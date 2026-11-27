import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createOTP } from "@better-auth/utils/otp";
import { symmetricEncrypt } from "better-auth/crypto";
import sharp from "sharp";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";
import { accessStatus, annualExpiration, normalizeReference, ownerBilling, readAccess, readPlan, requirePaidRestaurant, reviewPayment, submitPayment, terminateAccess } from "./billing";
import { normalizeBankQr } from "./bank-qr";
import { reviewerGrant, verifyReviewerOtp } from "./reviewer-auth";

const dir = mkdtempSync(join(tmpdir(), "hk-billing-"));
const client = createClient({ url: `file:${join(dir, "test.db")}` });
const db = drizzle(client, { schema: s }) as unknown as DB;
const now = new Date();
const actorId = "reviewer";
const seed = "testing-only-seed-for-authenticator";
const key = "isolated-test-encryption-key-not-production";
let a: number, b: number;
let priorKey: string | undefined;

beforeAll(async () => {
  priorKey = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = key;
  await migrate(drizzle(client, { schema: s }), { migrationsFolder: join(import.meta.dirname, "../../../drizzle") });
  const restaurants = await db.insert(s.restaurants).values([{ name: "New A" }, { name: "New B" }]).returning();
  [a, b] = restaurants.map((r) => r.id);
  for (const id of [actorId, "owner-a", "owner-b", "staff"]) {
    await db.insert(s.user).values({ id, name: id, email: `${id}@example.test`, role: id === actorId ? "platform_reviewer" : "admin", createdAt: now, updatedAt: now });
  }
  await db.insert(s.restaurantMemberships).values([{ restaurantId: a, userId: "owner-a", role: "owner" },
    { restaurantId: a, userId: "staff", role: "staff" }, { restaurantId: b, userId: "owner-b", role: "owner" }]);
  await db.insert(s.platformReviewers).values({ userId: actorId, totpCiphertext: await symmetricEncrypt({ key, data: seed }) });
  for (const id of ["one", "two"]) await db.insert(s.session).values({ id, token: id, userId: actorId, expiresAt: new Date(now.getTime() + 86_400_000), createdAt: now, updatedAt: now });
});
afterAll(() => {
  if (priorKey === undefined) delete process.env.BETTER_AUTH_SECRET;
  else process.env.BETTER_AUTH_SECRET = priorKey;
  client.close(); rmSync(dir, { recursive: true, force: true });
});

const fixturePng = async () => (await sharp({ create: { width: 128, height: 128, channels: 3, background: "white" } }).png().toBuffer()).toString("base64");
const submit = (restaurantId: number, who: string, ref = "TX12345", planVersion = 2) => submitPayment(db, { restaurantId, actorId: who, reference: normalizeReference(ref), planVersion });
const approve = (requestId: string, bankReference = "TX12345", receivedCents = 1_000_000) => db.transaction((tx) => reviewPayment(tx, { actorId, requestId, decision: { action: "approve", bankReference: normalizeReference(bankReference), receivedCents } }));

test("migration preserves legacy access and locks new/missing rows; payment requires configured QR and owner membership", async () => {
  expect(accessStatus(await readAccess(db, 1))).toBe("grandfathered");
  await requirePaidRestaurant(db, 1);
  expect(accessStatus(await readAccess(db, a))).toBe("pending");
  await expect(requirePaidRestaurant(db, a)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(requirePaidRestaurant(db, 9999)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await readPlan(db)).toMatchObject({ amountCents: 1_000_000, version: 1, qrPng: null, recipientName: null });
  await expect(submit(a, "owner-a", "TX12345", 1)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(ownerBilling(db, "staff", a)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(submit(b, "owner-a")).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("QR accepts bounded raster and rejects SVG / malformed input", async () => {
  await expect(normalizeBankQr(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64"))).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(normalizeBankQr("?not-base64")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const png = Buffer.from(await normalizeBankQr(await fixturePng()), "base64");
  expect(await sharp(png).metadata()).toMatchObject({ format: "png", width: 128, height: 128 });
});

test("amount snapshot, duplicate prevention across tenants, renewal, rejection, expiration and termination", async () => {
  await db.update(s.billingPlan).set({ version: 2, qrPng: await fixturePng(), recipientName: "Test Only" });
  await expect(submit(a, "owner-a", "TX12345", 1)).rejects.toMatchObject({ code: "CONFLICT" });
  const first = await submit(a, "owner-a", "tx-123 45");
  await expect(submit(a, "owner-a", "OTHER1")).rejects.toMatchObject({ code: "CONFLICT" });
  const duplicate = await submit(b, "owner-b");
  await db.update(s.billingPlan).set({ version: 3, amountCents: 1_100_000 });
  await expect(approve(first.id, "WRONG3")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(approve(first.id, "TX12345", 1_100_000)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const firstApproval = await approve(first.id);
  if (firstApproval.status !== "approved") throw new Error("expected approval");
  await expect(approve(first.id)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(approve(duplicate.id)).rejects.toMatchObject({ code: "CONFLICT" });
  await db.transaction((tx) => reviewPayment(tx, { actorId, requestId: duplicate.id, decision: { action: "reject", note: "Duplicate bank credit" } }));
  expect((await ownerBilling(db, "owner-b", b)).request).toMatchObject({ status: "rejected", reviewNote: "Duplicate bank credit" });
  expect(await submit(b, "owner-b", "BETTER1", 3)).toHaveProperty("id");
  await requirePaidRestaurant(db, a);
  const renewal = await submit(a, "owner-a", "RENEWAL", 3);
  const secondApproval = await approve(renewal.id, "renewal", 1_100_000);
  expect(secondApproval).toEqual({ status: "approved", paidUntil: annualExpiration(firstApproval.paidUntil) });
  const access = await readAccess(db, a);
  expect(accessStatus(access, access?.paidUntil ?? now)).toBe("expired");
  expect(annualExpiration(new Date("2024-02-29T01:02:03Z")).toISOString()).toBe("2025-02-28T01:02:03.000Z");
  const pending = await submit(a, "owner-a", "AFTERTHAT", 3);
  await db.transaction((tx) => terminateAccess(tx, { actorId, restaurantId: a, note: "Test termination" }));
  await expect(requirePaidRestaurant(db, a)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(approve(pending.id, "AFTERTHAT", 1_100_000)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(db.transaction((tx) => terminateAccess(tx, { actorId, restaurantId: 1, note: "Legacy protected" }))).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await db.select().from(s.restaurants).where(eq(s.restaurants.id, a))).toHaveLength(1);
  expect((await db.select().from(s.billingAudit)).map((r) => r.action)).toEqual(expect.arrayContaining(["submitted", "approved", "rejected", "terminated"]));
});

test("MFA is session-bound, rejects replay and expires; failed attempts throttle and disabling revokes", async () => {
  const first = { userId: actorId, sessionId: "one" };
  const second = { userId: actorId, sessionId: "two" };
  const counter = Math.floor(now.getTime() / 30_000);
  const otp = createOTP(seed);
  const code = await otp.hotp(counter);
  const grant = await verifyReviewerOtp(db, first, code, now);
  expect(await reviewerGrant(db, first, now)).toEqual(grant);
  expect(await reviewerGrant(db, second, now)).toBeNull();
  expect(await reviewerGrant(db, first, grant.expiresAt)).toBeNull();
  await expect(verifyReviewerOtp(db, second, code, now)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const adjacent = await Promise.all([-1, 0, 1].map((i) => otp.hotp(counter + i)));
  const wrong = ["000000", "111111", "222222", "333333"].find((n) => !adjacent.includes(n))!;
  for (let i = 0; i < 4; i++) await expect(verifyReviewerOtp(db, second, wrong, now)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(verifyReviewerOtp(db, second, await otp.hotp(counter + 1), now)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  await db.update(s.platformReviewers).set({ disabledAt: now }).where(eq(s.platformReviewers.userId, actorId));
  expect(await reviewerGrant(db, first, now)).toBeNull();
  await expect(verifyReviewerOtp(db, first, code, now)).rejects.toMatchObject({ code: "FORBIDDEN" });
});
