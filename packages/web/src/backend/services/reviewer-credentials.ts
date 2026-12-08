import { createHmac, randomBytes } from "node:crypto";
import { createOTP } from "@better-auth/utils/otp";
import { ORPCError } from "@orpc/server";
import { constantTimeEqual, hashPassword, symmetricEncrypt, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import type { DB } from "../database/db-type";
import { and, eq, gt } from "../database/query";
import * as s from "../database/schema";
import { requireReviewerGrant, reviewerEncryptionKey, type ReviewerIdentity } from "./reviewer-auth";

export const reviewerEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const reviewerPassword = z.string().min(16, "Use a password of at least 16 characters.").max(128);
export const reviewerSetupToken = z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/, "Enter the full setup code.");
export const authenticatorCode = z.string().regex(/^\d{6}$/);
const setupId = (email: string) => `hk-platform-setup:${email}`;
const setupEmail = (id: string) => id.slice(setupId("").length);
const digest = (purpose: string, token: string) => createHmac("sha256", reviewerEncryptionKey()).update(`${purpose}:${token}`).digest("base64url");
const ticketHash = (token: string) => `hk-platform-setup:${digest("invite", token)}`;
const seedFor = (token: string) => digest("authenticator", token).slice(0, 32);
const invalidInvite = () => new ORPCError("FORBIDDEN", { message: "This setup code is invalid, expired, or already used. Request a new one if needed." });

export async function assertReviewerEmailFree(db: DB, email: string, now = new Date()) {
  const [invite] = await db.select({ id: s.verification.id }).from(s.verification)
    .where(and(eq(s.verification.id, setupId(email)), gt(s.verification.expiresAt, now)));
  if (invite) throw new ORPCError("CONFLICT", { message: "This email is not available." });
}

export async function issueReviewerInvite(db: DB, rawEmail: string, now = new Date()) {
  const email = reviewerEmail.parse(rawEmail);
  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60_000);
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
    if (existing) throw new Error("Use a new dedicated email. Existing accounts are never elevated.");
    await tx.delete(s.verification).where(eq(s.verification.id, setupId(email)));
    await tx.insert(s.verification).values({ id: setupId(email), identifier: ticketHash(code), value: "0", expiresAt, createdAt: now, updatedAt: now });
  });
  return { code, expiresAt };
}

async function getInvite(db: DB, code: string, now: Date) {
  const [row] = await db.select().from(s.verification)
    .where(and(eq(s.verification.identifier, ticketHash(code)), gt(s.verification.expiresAt, now)));
  if (!row || !row.id.startsWith(setupId("")) || Number(row.value) >= 5) throw invalidInvite();
  return row;
}

export async function startReviewerSetup(db: DB, token: string, now = new Date()) {
  const row = await getInvite(db, token, now);
  const email = setupEmail(row.id);
  const uri = createOTP(seedFor(token)).url("Himalayan Kitchen Platform", email);
  return { email, setupKey: new URL(uri).searchParams.get("secret")! };
}

export async function finishReviewerSetup(db: DB, input: { token: string; password: string; code: string }, now = new Date()) {
  const result = await db.transaction(async (tx) => {
    const row = await getInvite(tx, input.token, now);
    const seed = seedFor(input.token);
    const otp = createOTP(seed);
    const counter = Math.floor(now.getTime() / 30_000);
    let matched = -1;
    for (const step of [counter - 1, counter, counter + 1]) {
      if (constantTimeEqual(await otp.hotp(step), input.code)) matched = step;
    }
    if (matched < 0) {
      await tx.update(s.verification).set({ value: String(Number(row.value) + 1), updatedAt: now }).where(eq(s.verification.id, row.id));
      return false;
    }
    const email = setupEmail(row.id);
    const [existing] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
    if (existing) throw invalidInvite();
    const id = crypto.randomUUID();
    await tx.insert(s.user).values({ id, name: "Platform owner", email, role: "platform_reviewer", createdAt: now, updatedAt: now });
    await tx.insert(s.account).values({ id: crypto.randomUUID(), accountId: id, providerId: "credential", userId: id,
      password: await hashPassword(input.password), createdAt: now, updatedAt: now });
    await tx.insert(s.platformReviewers).values({ userId: id, totpCiphertext: await symmetricEncrypt({ key: reviewerEncryptionKey(), data: seed }), lastCounter: matched });
    await tx.delete(s.verification).where(eq(s.verification.id, row.id));
    return true;
  });
  if (!result) throw new ORPCError("BAD_REQUEST", { message: "Incorrect authenticator code. Enter the current six-digit code." });
  return { ok: true };
}

export async function changeReviewerCredentials(db: DB, identity: ReviewerIdentity, input: { email: string; currentPassword: string; newPassword?: string }) {
  const credential = and(eq(s.account.userId, identity.userId), eq(s.account.providerId, "credential"));
  const [account] = await db.select({ password: s.account.password }).from(s.account).where(credential);
  if (!account?.password || !(await verifyPassword({ hash: account.password, password: input.currentPassword }))) {
    throw new ORPCError("BAD_REQUEST", { message: "Current password is incorrect." });
  }
  if (input.newPassword === input.currentPassword) throw new ORPCError("BAD_REQUEST", { message: "Choose a different new password." });
  const hash = input.newPassword ? await hashPassword(input.newPassword) : null;
  return db.transaction(async (tx) => {
    await requireReviewerGrant(tx, identity);
    const [live] = await tx.select({ password: s.account.password }).from(s.account).where(credential);
    if (live?.password !== account.password) throw new ORPCError("CONFLICT", { message: "Account settings changed. Sign in again." });
    const [user] = await tx.select({ email: s.user.email }).from(s.user).where(eq(s.user.id, identity.userId));
    if (!user) throw new ORPCError("FORBIDDEN");
    const changedEmail = user.email !== input.email;
    if (!changedEmail && !hash) throw new ORPCError("BAD_REQUEST", { message: "Enter a new email or password." });
    const now = new Date();
    if (changedEmail) {
      await assertReviewerEmailFree(tx, input.email, now);
      const [taken] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, input.email));
      if (taken) throw new ORPCError("CONFLICT", { message: "This email is not available." });
      await tx.update(s.user).set({ email: input.email, emailVerified: false, updatedAt: now }).where(eq(s.user.id, identity.userId));
    }
    if (hash) await tx.update(s.account).set({ password: hash, updatedAt: now }).where(credential);
    await tx.delete(s.reviewerGrants).where(eq(s.reviewerGrants.userId, identity.userId));
    await tx.delete(s.session).where(eq(s.session.userId, identity.userId));
    return { ok: true };
  });
}
