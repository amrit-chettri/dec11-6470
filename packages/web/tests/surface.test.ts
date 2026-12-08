import { expect, test } from "bun:test";
import { createClient } from "@libsql/client";
import { createOTP } from "@better-auth/utils/otp";
import { hashPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { tmpdir } from "node:os";
import * as schema from "../src/backend/database/schema";
import { isPlatformPath } from "../src/shared/platform-paths";
import { parseWebSurface, type WebSurface } from "../src/shared/web-surface";

const password = "Surface fixture only password-07";
const staffEmail = "staff@surface.example";
const ownerEmail = "owner@surface.example";
const reviewerKey = `${crypto.randomUUID()}${crypto.randomUUID()}`;
const sessionKey = `${crypto.randomUUID()}${crypto.randomUUID()}`;

test("surface config defaults to combined and rejects misspellings", () => {
  expect(parseWebSurface(undefined)).toBe("combined");
  expect(() => parseWebSurface("owner")).toThrow();
});

test("only the main-panel path and its descendants select the platform surface", () => {
  for (const path of ["/main-panel", "/main-panel/", "/main-panel/setup", "/main-panel/payments"]) {
    expect(isPlatformPath(path)).toBe(true);
  }
  for (const path of ["/", "/admin/login", "/platform", "/platform/restaurants", "/main-panel-extra"]) {
    expect(isPlatformPath(path)).toBe(false);
  }
});

test("same-site review is MFA-gated and separate origins isolate sessions and APIs", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "hk-surface-"));
  const url = `file:${join(tmp, "db.sqlite")}`;
  const sql = createClient({ url });
  const db = drizzle(sql, { schema });
  const processes: ReturnType<typeof Bun.spawn>[] = [];
  async function start(surface: WebSurface) {
    const proc = Bun.spawn([process.execPath, "--no-env-file", join(import.meta.dir, "surface-server.ts")], {
      env: { PATH: process.env.PATH, DATABASE_URL: url, DATABASE_BACKEND: "turso", BETTER_AUTH_SECRET: reviewerKey,
        HK_PLATFORM_AUTH_SECRET: sessionKey, HK_WEB_SURFACE: surface, SURFACE_TEST_FIXTURE: "yes" },
      stdout: "pipe", stderr: "inherit",
    });
    processes.push(proc);
    const reader = proc.stdout.getReader();
    const { value } = await reader.read();
    reader.releaseLock();
    const origin = new TextDecoder().decode(value).trim();
    if (!origin.startsWith("http://")) throw new Error(`Fixture failed: ${surface}`);
    return origin;
  }
  const get = (origin: string, path: string, headers?: HeadersInit) => fetch(`${origin}${path}`, { headers });
  const post = (origin: string, path: string, data: object = {}, headers: Record<string, string> = {}) => fetch(`${origin}${path}`, {
    method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json", Origin: origin, ...headers },
  });
  const rpc = (origin: string, path: string, data?: object, headers?: Record<string, string>) =>
    post(origin, `/api/rpc/${path}`, data === undefined ? {} : { json: data }, headers);
  const signIn = (origin: string, email: string) => post(origin, "/api/auth/sign-in/email", { email, password });
  function cookie(response: Response) {
    const value = response.headers.getSetCookie()[0]?.split(";")[0];
    if (!value) throw new Error(`Missing cookie (${response.status})`);
    return value;
  }
  try {
    await migrate(db, { migrationsFolder: join(import.meta.dir, "../drizzle") });
    const now = new Date();
    const staffId = crypto.randomUUID();
    await db.insert(schema.user).values({ id: staffId, name: "Staff", email: staffEmail, role: "admin", phoneNumber: "+15550009901", createdAt: now, updatedAt: now });
    await db.insert(schema.account).values({ id: staffId, userId: staffId, accountId: staffId, providerId: "credential", password: await hashPassword(password), createdAt: now, updatedAt: now });
    await db.insert(schema.restaurantMemberships).values({ userId: staffId, restaurantId: 1, role: "owner" });
    const { issueReviewerInvite } = await import("../src/backend/services/reviewer-credentials");
    const oldKey = process.env.BETTER_AUTH_SECRET;
    const { code: token } = await (async () => {
      process.env.BETTER_AUTH_SECRET = reviewerKey;
      try { return await issueReviewerInvite(db, ownerEmail); }
      finally {
        if (oldKey === undefined) delete process.env.BETTER_AUTH_SECRET;
        else process.env.BETTER_AUTH_SECRET = oldKey;
      }
    })();
    const [restaurant, platform, combined] = await Promise.all([start("restaurant"), start("platform"), start("combined")]);
    expect((await rpc(restaurant, "review/setup/start", { token })).status).toBe(404);
    expect((await rpc(restaurant, "review/restaurants", {})).status).toBe(404);
    expect((await rpc(platform, "account/questions")).status).toBe(404);
    expect((await rpc(platform, "restaurants/current")).status).toBe(404);
    expect((await post(platform, "/api/auth/sign-in/phone-number")).status).toBe(404);
    expect((await post(platform, "/api/auth/change-password")).status).toBe(404);
    expect((await rpc(platform, "review/session")).status).toBe(401);
    expect((await rpc(platform, "review/setup/start", { token }, { Origin: restaurant, "Sec-Fetch-Site": "same-site" })).status).toBe(403);
    expect((await rpc(platform, "review/setup/start", { token }, { Origin: restaurant })).status).toBe(403);
    expect((await post(platform, "/api/auth/sign-in/email", { email: ownerEmail, password }, { Origin: restaurant })).status).toBe(403);
    expect((await signIn(platform, staffEmail)).status).toBe(401);
    const setup = await rpc(platform, "review/setup/start", { token });
    expect(setup.status).toBe(200);
    expect((await setup.json()).json.email).toBe(ownerEmail);
    const { createHmac } = await import("node:crypto");
    const seed = createHmac("sha256", reviewerKey).update(`authenticator:${token}`).digest("base64url").slice(0, 32);
    const otp = createOTP(seed);
    const counter = Math.floor(Date.now() / 30_000);
    expect((await rpc(platform, "review/setup/finish", { token, password, code: await otp.hotp(counter - 1) })).status).toBe(200);
    expect((await rpc(platform, "review/setup/start", { token })).status).toBe(403);
    const wrongLogin = await signIn(restaurant, ownerEmail);
    expect(wrongLogin.status).toBe(401);
    expect(wrongLogin.headers.getSetCookie()).toHaveLength(0);
    const combinedReviewer = cookie(await signIn(combined, ownerEmail));
    const combinedStaff = cookie(await signIn(combined, staffEmail));
    expect((await rpc(combined, "review/restaurants", {})).status).toBe(401);
    expect((await rpc(combined, "review/restaurants", {}, { Cookie: combinedStaff })).status).toBe(403);
    expect((await rpc(combined, "review/restaurants", {}, { Cookie: combinedReviewer })).status).toBe(412);
    expect((await rpc(combined, "account/profile", undefined, { Cookie: combinedStaff })).status).toBe(200);
    const staff = cookie(await post(restaurant, "/api/auth/sign-in/phone-number", { phoneNumber: "+15550009901", password }));
    const ownerLogin = await signIn(platform, ownerEmail);
    const owner = cookie(ownerLogin);
    expect(owner).toStartWith("hk-platform.session_token=");
    expect(ownerLogin.headers.getSetCookie()[0]).toContain("SameSite=Strict");
    expect(ownerLogin.headers.getSetCookie()[0]).not.toContain("Domain=");
    expect(ownerLogin.headers.get("set-auth-token")).toBeNull();
    const ownerToken = (await ownerLogin.json()).token;
    expect(staff).toStartWith("better-auth.session_token=");
    expect(await (await get(restaurant, "/api/auth/get-session", { Cookie: owner })).json()).toBeNull();
    expect(await (await get(restaurant, "/api/auth/get-session", { Cookie: combinedReviewer })).json()).toBeNull();
    expect(await (await get(restaurant, "/api/auth/get-session", { Authorization: `Bearer ${ownerToken}` })).json()).toBeNull();
    expect((await rpc(platform, "review/session", undefined, { Cookie: staff })).status).toBe(401);
    expect((await rpc(platform, "review/session", undefined, { Cookie: staff.replace("better-auth.", "hk-platform.") })).status).toBe(401);
    expect((await rpc(platform, "review/session", undefined, { Cookie: combinedReviewer.replace("better-auth.", "hk-platform.") })).status).toBe(401);
    expect((await rpc(platform, "review/session", undefined, { Authorization: `Bearer ${ownerToken}` })).status).toBe(401);
    expect((await rpc(restaurant, "account/profile", undefined, { Cookie: staff })).status).toBe(200);
    expect((await rpc(platform, "review/restaurants", {}, { Cookie: owner })).status).toBe(412);
    expect((await rpc(platform, "review/verify", { code: await otp.hotp(counter - 1) }, { Cookie: owner })).status).toBe(401);
    expect((await rpc(platform, "review/verify", { code: await otp.hotp(Math.floor(Date.now() / 30_000)) }, { Cookie: owner })).status).toBe(200);
    const listing = await rpc(platform, "review/restaurants", {}, { Cookie: owner });
    expect(listing.status).toBe(200);
    expect((await listing.json()).json.items.some((item: { id: number }) => item.id === 1)).toBe(true);
    expect((await rpc(platform, "review/queue", {}, { Cookie: owner })).status).toBe(200);
    expect((await rpc(platform, "review/subscriptions", {}, { Cookie: owner })).status).toBe(200);
    expect((await rpc(platform, "review/plan", undefined, { Cookie: owner })).status).toBe(200);
    // A grant on the split origin cannot unlock the reviewer's combined session.
    expect((await rpc(combined, "review/restaurants", {}, { Cookie: combinedReviewer })).status).toBe(412);
    const nextCounter = Math.floor(Date.now() / 30_000) + 1;
    expect((await rpc(combined, "review/verify", { code: await otp.hotp(nextCounter) }, { Cookie: combinedReviewer })).status).toBe(200);
    const combinedListing = await rpc(combined, "review/restaurants", {}, { Cookie: combinedReviewer });
    expect(combinedListing.status).toBe(200);
    expect((await combinedListing.json()).json.items).toContainEqual(expect.objectContaining({ id: 1 }));
    // A request submitted by the staff site appears on the owner site, and
    // its approval changes access on the staff site without any replication.
    await db.update(schema.restaurantAccess).set({ grandfathered: false }).where(eq(schema.restaurantAccess.restaurantId, 1));
    await db.update(schema.billingPlan).set({ qrPng: "test fixture QR", recipientName: "Fixture Bank" }).where(eq(schema.billingPlan.id, 1));
    const staffBilling = { Cookie: staff, "X-Dashboard-Restaurant": "1" };
    const ownerHeaders = { Cookie: owner };
    const bankReference = "SPLIT-TEST-701";
    expect((await rpc(restaurant, "billing/submit", { reference: bankReference, planVersion: 1 }, staffBilling)).status).toBe(200);
    const queue = await rpc(platform, "review/queue", { restaurantId: 1 }, ownerHeaders);
    const { id } = (await queue.json()).json.items[0];
    expect((await rpc(platform, "review/decide", { id, decision: { action: "approve", receivedCents: 1_000_000, bankReference } }, ownerHeaders)).status).toBe(200);
    const status = await rpc(restaurant, "billing/status", undefined, staffBilling);
    expect((await status.json()).json.state).toBe("active");
    expect((await post(platform, "/api/auth/sign-out", {}, { Cookie: owner })).status).toBe(200);
    expect((await rpc(platform, "review/restaurants", {}, { Cookie: owner })).status).toBe(401);
    expect((await rpc(restaurant, "account/profile", undefined, { Cookie: staff })).status).toBe(200);
  } finally {
    for (const proc of processes) proc.kill();
    await Promise.all(processes.map((proc) => proc.exited));
    sql.close();
    await rm(tmp, { recursive: true, force: true });
  }
}, 35_000);
