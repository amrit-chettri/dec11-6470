import { and, eq, gt, isNull, lt } from "../database/query";
import { constantTimeEqual, symmetricDecrypt } from "better-auth/crypto";
import { createOTP } from "@better-auth/utils/otp";
import { ORPCError } from "@orpc/server";
import type { DB } from "../database/db-type";
import { platformReviewers, reviewerGrants, session } from "../database/schema";

const WINDOW_MS = 5 * 60_000;
const GRANT_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
export type ReviewerIdentity = { userId: string; sessionId: string };

export function reviewerEncryptionKey() {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key || key.length < 32) throw new Error("A strong Better Auth secret is required for reviewer enrollment.");
  return key;
}

export async function isEnrolledReviewer(db: DB, userId: string) {
  const [row] = await db.select({ userId: platformReviewers.userId }).from(platformReviewers)
    .where(and(eq(platformReviewers.userId, userId), isNull(platformReviewers.disabledAt)));
  return !!row;
}

export async function reviewerGrant(db: DB, identity: ReviewerIdentity, now = new Date()) {
  const [row] = await db.select({ expiresAt: reviewerGrants.expiresAt }).from(reviewerGrants)
    .innerJoin(platformReviewers, eq(platformReviewers.userId, reviewerGrants.userId))
    .innerJoin(session, eq(session.id, reviewerGrants.sessionId))
    .where(and(eq(session.id, identity.sessionId), eq(session.userId, identity.userId), gt(session.expiresAt, now),
      eq(reviewerGrants.userId, identity.userId), isNull(platformReviewers.disabledAt), gt(reviewerGrants.expiresAt, now)));
  return row ?? null;
}

export async function requireReviewerGrant(db: DB, identity: ReviewerIdentity) {
  const grant = await reviewerGrant(db, identity);
  if (!grant) throw new ORPCError("PRECONDITION_FAILED", { message: "Verify your authenticator code to continue." });
  return grant;
}

export async function verifyReviewerOtp(db: DB, identity: ReviewerIdentity, code: string, now = new Date()) {
  const result = await db.transaction(async (tx) => {
    const [reviewer] = await tx.select().from(platformReviewers).where(and(eq(platformReviewers.userId, identity.userId), isNull(platformReviewers.disabledAt)));
    if (!reviewer) return "forbidden" as const;
    const [current] = await tx.select({ id: session.id }).from(session).where(and(eq(session.id, identity.sessionId), eq(session.userId, identity.userId), gt(session.expiresAt, now)));
    if (!current) return "forbidden" as const;
    const reset = now.getTime() - reviewer.windowStart >= WINDOW_MS;
    const attempts = reset ? 0 : reviewer.attempts;
    if (attempts >= MAX_ATTEMPTS) return "throttled" as const;
    await tx.update(platformReviewers).set({ windowStart: reset ? now.getTime() : reviewer.windowStart, attempts: attempts + 1 })
      .where(eq(platformReviewers.userId, identity.userId));
    const secret = await symmetricDecrypt({ key: reviewerEncryptionKey(), data: reviewer.totpCiphertext });
    const otp = createOTP(secret);
    const currentCounter = Math.floor(now.getTime() / 30_000);
    let accepted = -1;
    for (const counter of [currentCounter - 1, currentCounter, currentCounter + 1]) {
      if (constantTimeEqual(await otp.hotp(counter), code) && counter > reviewer.lastCounter) accepted = counter;
    }
    if (accepted < 0) return "invalid" as const;
    const [updated] = await tx.update(platformReviewers).set({ lastCounter: accepted, attempts: 0 })
      .where(and(eq(platformReviewers.userId, identity.userId), lt(platformReviewers.lastCounter, accepted)))
      .returning({ userId: platformReviewers.userId });
    if (!updated) return "invalid" as const;
    const expiresAt = new Date(now.getTime() + GRANT_MS);
    await tx.insert(reviewerGrants).values({ sessionId: identity.sessionId, userId: identity.userId, expiresAt })
      .onConflictDoUpdate({ target: reviewerGrants.sessionId, set: { expiresAt } });
    return { expiresAt };
  });
  if (result === "forbidden") throw new ORPCError("FORBIDDEN");
  if (result === "throttled") throw new ORPCError("TOO_MANY_REQUESTS", { message: "Too many attempts. Wait five minutes." });
  if (result === "invalid") throw new ORPCError("UNAUTHORIZED", { message: "Invalid or already used code. Wait for a new code and try again." });
  return result;
}
