import { ORPCError } from "@orpc/server";
import { and, asc, eq, gt, isNotNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import * as s from "../database/schema";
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

export const review = {
  session: reviewer.handler(async ({ context }) => ({ grant: await reviewerGrant(db, context.reviewer) })),
  verify: reviewer.input(z.object({ code: z.string().regex(/^\d{6}$/) }))
    .handler(({ input, context }) => verifyReviewerOtp(db, context.reviewer, input.code)),

  queue: verified.input(z.object({ after: z.object({ createdAt: z.date(), id: z.uuid() }).optional() }))
    .handler(async ({ input }) => {
      const p = s.paymentRequests;
      const after = input.after;
      const rows = await db.select({ id: p.id, createdAt: p.createdAt, restaurantId: p.restaurantId,
        restaurantName: s.restaurants.name, ownerName: s.user.name, amountCents: p.amountCents, reference: p.submittedReference,
      }).from(p).innerJoin(s.restaurants, eq(s.restaurants.id, p.restaurantId)).innerJoin(s.user, eq(s.user.id, p.submittedBy))
        .where(and(eq(p.status, "pending"), after ? or(gt(p.createdAt, after.createdAt), and(eq(p.createdAt, after.createdAt), gt(p.id, after.id))) : undefined))
        .orderBy(asc(p.createdAt), asc(p.id)).limit(pageSize + 1);
      const items = rows.slice(0, pageSize);
      const last = items.at(-1);
      return { items, next: rows.length > pageSize && last ? { createdAt: last.createdAt, id: last.id } : null };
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
