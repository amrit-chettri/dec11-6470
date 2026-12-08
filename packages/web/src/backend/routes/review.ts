import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, gt, isNotNull, lt, or } from "../database/query";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { listMongoSignups } from "../database/mongo-signups";
import { db, mongo } from "../database/backend";
import * as s from "../database/schema";
import { base } from "../../api/__core/app";
import { mongoLimiter } from "../database/mongo-rate-limit";
import { createLimiter } from "../services/attempt-limiter";
import { authenticatorCode, changeReviewerCredentials, finishReviewerSetup, reviewerEmail, reviewerPassword, reviewerSetupToken, startReviewerSetup } from "../services/reviewer-credentials";
import { authed } from "../middleware/auth";
import { accessStatus, audit, readPlan, reviewPayment, terminateAccess } from "../services/billing";
import { MAX_QR_BASE64, normalizeBankQr } from "../services/bank-qr";
import { isEnrolledReviewer, requireReviewerGrant, reviewerGrant, verifyReviewerOtp } from "../services/reviewer-auth";
import { bankReference } from "./billing";

const reviewer = authed.use(async ({ context, next }) => {
  if (context.user.role !== "platform_reviewer" || !(await isEnrolledReviewer(db, context.user.id))) {
    throw new ORPCError("FORBIDDEN", { message: "Platform reviewer access required." });
  }
  return next({ context: { reviewer: { userId: context.user.id, sessionId: context.session.id } } });
});
const verified = reviewer.use(async ({ context, next }) => {
  await requireReviewerGrant(db, context.reviewer);
  return next();
});
const pageSize = 25;
const note = z.string().trim().min(3).max(300);
const amount = z.number().int().min(100).max(100_000_000);

const credentialLimit = { max: 8, windowMs: 5 * 60_000 };
const credentialAttempts = createLimiter(credentialLimit);
const sharedCredentialAttempts = mongo ? mongoLimiter(mongo.database, "platform-credentials") : null;

export const review = {
  setup: {
    start: base.input(z.object({ token: reviewerSetupToken }))
      .handler(({ input }) => startReviewerSetup(db, input.token)),
    finish: base.input(z.object({ token: reviewerSetupToken, password: reviewerPassword, code: authenticatorCode }))
      .handler(({ input }) => finishReviewerSetup(db, input)),
  },
  changeCredentials: verified.input(z.object({ email: reviewerEmail, currentPassword: z.string().min(1).max(128), newPassword: reviewerPassword.optional() }))
    .handler(async ({ input, context }) => {
      const id = context.reviewer.userId;
      const allowed = sharedCredentialAttempts ? (await sharedCredentialAttempts.consume(id, credentialLimit)).allowed : credentialAttempts.take(id);
      if (!allowed) throw new ORPCError("TOO_MANY_REQUESTS", { message: "Too many attempts. Wait five minutes and try again." });
      return changeReviewerCredentials(db, context.reviewer, input);
    }),
  session: reviewer.handler(async ({ context }) => ({ grant: await reviewerGrant(db, context.reviewer) })),
  verify: reviewer.input(z.object({ code: authenticatorCode }))
    .handler(({ input, context }) => verifyReviewerOtp(db, context.reviewer, input.code)),

  restaurants: verified.input(z.object({ before: z.number().int().positive().optional() }))
    .handler(async ({ input }) => {
      const r = s.restaurants;
      const a = s.restaurantAccess;
      const p = s.paymentRequests;
      const m = s.restaurantMemberships;
      const rows = mongo ? await listMongoSignups(mongo.database, input.before, pageSize + 1) : await (async () => {
        const ownerName = db.select({ name: s.user.name }).from(m).innerJoin(s.user, eq(s.user.id, m.userId))
          .where(and(eq(m.restaurantId, r.id), eq(m.role, "owner"))).orderBy(asc(m.id)).limit(1);
        const latestPayment = db.select({ status: p.status }).from(p).where(eq(p.restaurantId, r.id))
          .orderBy(desc(p.createdAt), desc(p.id)).limit(1);
        return db.select({ id: r.id, name: r.name, createdAt: r.createdAt,
          ownerName: sql<string | null>`(${ownerName})`, payment: sql<typeof p.$inferSelect.status | null>`(${latestPayment})`,
          access: { grandfathered: a.grandfathered, paidUntil: a.paidUntil, terminatedAt: a.terminatedAt },
        }).from(r).leftJoin(a, eq(a.restaurantId, r.id))
          .where(input.before ? lt(r.id, input.before) : undefined).orderBy(desc(r.id)).limit(pageSize + 1);
      })();
      const items = rows.slice(0, pageSize).map(({ access, ...row }) => ({ ...row, state: accessStatus(access ?? undefined) }));
      return { items, next: rows.length > pageSize ? items.at(-1)?.id ?? null : null };
    }),

  queue: verified.input(z.object({
    after: z.object({ createdAt: z.date(), id: z.uuid() }).optional(),
    status: z.enum(["pending", "approved", "rejected", "all"]).default("pending"),
    restaurantId: z.number().int().positive().optional(),
  })).handler(async ({ input }) => {
    const p = s.paymentRequests;
    const after = input.after;
    const restaurant = input.restaurantId === undefined ? null : (await db.select({ name: s.restaurants.name })
      .from(s.restaurants).where(eq(s.restaurants.id, input.restaurantId)))[0];
    if (restaurant === undefined) throw new ORPCError("NOT_FOUND", { message: "Restaurant not found." });
    const rows = await db.select({ id: p.id, createdAt: p.createdAt, restaurantId: p.restaurantId,
      restaurantName: s.restaurants.name, ownerName: s.user.name, amountCents: p.amountCents, reference: p.submittedReference,
      status: p.status, reviewNote: p.reviewNote,
    }).from(p).innerJoin(s.restaurants, eq(s.restaurants.id, p.restaurantId)).innerJoin(s.user, eq(s.user.id, p.submittedBy))
      .where(and(input.status === "all" ? undefined : eq(p.status, input.status),
        input.restaurantId ? eq(p.restaurantId, input.restaurantId) : undefined,
        after ? or(lt(p.createdAt, after.createdAt), and(eq(p.createdAt, after.createdAt), lt(p.id, after.id))) : undefined))
      .orderBy(desc(p.createdAt), desc(p.id)).limit(pageSize + 1);
    const items = rows.slice(0, pageSize);
    const last = items.at(-1);
    return { items, restaurant, next: rows.length > pageSize && last ? { createdAt: last.createdAt, id: last.id } : null };
  }),

  subscriptions: verified.input(z.object({ after: z.number().int().nonnegative().default(0) }))
    .handler(async ({ input }) => {
      const a = s.restaurantAccess;
      const rows = await db.select({ restaurantId: a.restaurantId, name: s.restaurants.name,
        grandfathered: a.grandfathered, paidUntil: a.paidUntil, terminatedAt: a.terminatedAt,
      }).from(a).innerJoin(s.restaurants, eq(s.restaurants.id, a.restaurantId))
        .where(and(gt(a.restaurantId, input.after), eq(a.grandfathered, false), or(isNotNull(a.paidUntil), isNotNull(a.terminatedAt))))
        .orderBy(asc(a.restaurantId)).limit(pageSize + 1);
      const items = rows.slice(0, pageSize).map((r) => ({ ...r, state: accessStatus(r) }));
      return { items, next: rows.length > pageSize ? items.at(-1)?.restaurantId ?? null : null };
    }),

  decide: verified.input(z.object({ id: z.uuid(), decision: z.discriminatedUnion("action", [
    z.object({ action: z.literal("approve"), bankReference, receivedCents: amount }),
    z.object({ action: z.literal("reject"), note }),
  ]) })).handler(({ input, context }) => db.transaction(async (tx) => {
    await requireReviewerGrant(tx, context.reviewer);
    return reviewPayment(tx, { actorId: context.reviewer.userId, requestId: input.id, decision: input.decision });
  })),

  terminate: verified.input(z.object({ restaurantId: z.number().int().positive(), note }))
    .handler(({ input, context }) => db.transaction(async (tx) => {
      await requireReviewerGrant(tx, context.reviewer);
      return terminateAccess(tx, { ...input, actorId: context.reviewer.userId });
    })),

  plan: verified.handler(() => readPlan(db)),
  updatePlan: verified.input(z.object({
    version: z.number().int().positive(), amountCents: amount,
    qr: z.discriminatedUnion("action", [z.object({ action: z.literal("keep") }), z.object({ action: z.literal("remove") }),
      z.object({ action: z.literal("replace"), image: z.string().min(1).max(MAX_QR_BASE64), recipientName: z.string().trim().min(2).max(100) })]),
  })).handler(async ({ input, context }) => {
    const qr = input.qr;
    const image = qr.action === "replace" ? await normalizeBankQr(qr.image) : null;
    return db.transaction(async (tx) => {
      await requireReviewerGrant(tx, context.reviewer);
      const before = await readPlan(tx);
      const [row] = await tx.update(s.billingPlan).set({ amountCents: input.amountCents, version: input.version + 1,
        ...(qr.action === "keep" ? {} : { qrPng: image, recipientName: qr.action === "replace" ? qr.recipientName : null }),
      }).where(and(eq(s.billingPlan.id, 1), eq(s.billingPlan.version, input.version))).returning({ version: s.billingPlan.version });
      if (!row) throw new ORPCError("CONFLICT", { message: "Settings changed in another session. Refresh before saving." });
      await audit(tx, { actorId: context.reviewer.userId, action: "plan_updated", detail: { oldAmountCents: before.amountCents,
        amountCents: input.amountCents, oldVersion: before.version, version: row.version, qr: qr.action }, createdAt: new Date() });
      return row;
    });
  }),
};
