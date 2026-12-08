import { ORPCError } from "@orpc/server";
import { and, desc, eq, isNull } from "../database/query";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";
import { membershipRole } from "./restaurants";

export async function readAccess(db: DB, restaurantId: number) {
  const [row] = await db.select().from(s.restaurantAccess).where(eq(s.restaurantAccess.restaurantId, restaurantId));
  return row;
}

export function accessStatus(row: Pick<typeof s.restaurantAccess.$inferSelect, "terminatedAt" | "grandfathered" | "paidUntil"> | undefined, now = new Date()): "terminated" | "grandfathered" | "pending" | "active" | "expired" {
  if (row?.terminatedAt) return "terminated";
  if (row?.grandfathered) return "grandfathered";
  if (!row?.paidUntil) return "pending";
  return row.paidUntil > now ? "active" : "expired";
}

export async function requirePaidRestaurant(db: DB, restaurantId: number) {
  const state = accessStatus(await readAccess(db, restaurantId));
  if (state !== "active" && state !== "grandfathered") {
    throw new ORPCError("FORBIDDEN", { message: "Restaurant access is locked. Open Billing to check your subscription." });
  }
}

export async function requireOwner(db: DB, userId: string, restaurantId: number) {
  if (await membershipRole(db, userId, restaurantId) !== "owner") {
    throw new ORPCError("FORBIDDEN", { message: "Only the restaurant owner can manage payments." });
  }
}

export async function readPlan(db: DB) {
  const [plan] = await db.select().from(s.billingPlan).where(eq(s.billingPlan.id, 1));
  if (!plan) throw new ORPCError("INTERNAL_SERVER_ERROR");
  return plan;
}

export const normalizeReference = (value: string) => value.replace(/[\s-]/g, "").toUpperCase();

export function annualExpiration(start: Date) {
  const next = new Date(start);
  const day = start.getUTCDate();
  next.setUTCDate(1);
  next.setUTCFullYear(start.getUTCFullYear() + 1);
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, last));
  return next;
}

export async function audit(db: DB, input: { actorId: string; action: string; restaurantId?: number; requestId?: string; detail: object; createdAt: Date }) {
  await db.insert(s.billingAudit).values({ ...input, id: crypto.randomUUID(), detail: JSON.stringify(input.detail) });
}

export async function ownerBilling(db: DB, actorId: string, restaurantId: number) {
  await requireOwner(db, actorId, restaurantId);
  const access = await readAccess(db, restaurantId);
  const state = accessStatus(access);
  const [request] = await db.select({
    id: s.paymentRequests.id, status: s.paymentRequests.status, amountCents: s.paymentRequests.amountCents,
    submittedReference: s.paymentRequests.submittedReference, reviewNote: s.paymentRequests.reviewNote, createdAt: s.paymentRequests.createdAt,
  }).from(s.paymentRequests).where(eq(s.paymentRequests.restaurantId, restaurantId))
    .orderBy(desc(s.paymentRequests.createdAt), desc(s.paymentRequests.id)).limit(1);
  const plan = state === "grandfathered" || state === "terminated" || request?.status === "pending" ? null : await readPlan(db);
  return { state, paidUntil: access?.paidUntil ?? null, request: request ?? null,
    plan: plan ? { amountCents: plan.amountCents, version: plan.version, qrPng: plan.qrPng, recipientName: plan.recipientName } : null };
}

export async function submitPayment(db: DB, input: { actorId: string; restaurantId: number; planVersion: number; reference: string }) {
  return db.transaction(async (tx) => {
    await requireOwner(tx, input.actorId, input.restaurantId);
    const state = accessStatus(await readAccess(tx, input.restaurantId));
    if (state === "terminated" || state === "grandfathered") throw new ORPCError("FORBIDDEN");
    const plan = await readPlan(tx);
    if (plan.version !== input.planVersion || !plan.qrPng) {
      throw new ORPCError("CONFLICT", { message: "Payment instructions changed or are unavailable. Refresh, and contact the platform operator if you already paid." });
    }
    const now = new Date();
    const [pending] = await tx.select({ id: s.paymentRequests.id }).from(s.paymentRequests)
      .where(and(eq(s.paymentRequests.restaurantId, input.restaurantId), eq(s.paymentRequests.status, "pending"))).limit(1);
    if (pending) throw new ORPCError("CONFLICT", { message: "There is already a payment awaiting review." });
    const [payment] = await tx.insert(s.paymentRequests).values({
      id: crypto.randomUUID(), restaurantId: input.restaurantId, submittedBy: input.actorId,
      submittedReference: input.reference, amountCents: plan.amountCents, planVersion: plan.version, createdAt: now,
    }).returning({ id: s.paymentRequests.id });
    if (!payment) throw new ORPCError("CONFLICT", { message: "There is already a payment awaiting review." });
    await audit(tx, { actorId: input.actorId, action: "submitted", restaurantId: input.restaurantId, requestId: payment.id, detail: { planVersion: plan.version, amountCents: plan.amountCents }, createdAt: now });
    return payment;
  });
}

/** Call inside the reviewer authorization transaction. Amount and bank reference are independently confirmed. */
export async function reviewPayment(tx: DB, input: {
  actorId: string; requestId: string;
  decision: { action: "approve"; bankReference: string; receivedCents: number } | { action: "reject"; note: string };
}) {
  const [payment] = await tx.select().from(s.paymentRequests).where(eq(s.paymentRequests.id, input.requestId));
  if (!payment || payment.status !== "pending") throw new ORPCError("CONFLICT", { message: "This payment is no longer pending." });
  const access = await readAccess(tx, payment.restaurantId);
  const now = new Date();
  const state = accessStatus(access, now);
  const decision = input.decision;
  if (decision.action === "reject") {
    await tx.update(s.paymentRequests).set({ status: "rejected", reviewNote: decision.note })
      .where(eq(s.paymentRequests.id, payment.id));
    await audit(tx, { actorId: input.actorId, action: "rejected", restaurantId: payment.restaurantId, requestId: payment.id, detail: { note: decision.note }, createdAt: now });
    return { status: "rejected" as const };
  }
  if (!access || state === "terminated" || state === "grandfathered") throw new ORPCError("CONFLICT", { message: "This restaurant cannot be activated." });
  if (payment.amountCents !== decision.receivedCents || payment.submittedReference !== decision.bankReference) {
    throw new ORPCError("BAD_REQUEST", { message: "The amount and transaction ID must match the submitted payment." });
  }
  const [existing] = await tx.select({ id: s.paymentRequests.id }).from(s.paymentRequests)
    .where(eq(s.paymentRequests.verifiedReference, decision.bankReference));
  if (existing) throw new ORPCError("CONFLICT", { message: "That bank transaction has already been credited." });
  const paidUntil = annualExpiration(access.paidUntil && access.paidUntil > now ? access.paidUntil : now);
  await tx.update(s.paymentRequests).set({ status: "approved", verifiedReference: decision.bankReference })
    .where(eq(s.paymentRequests.id, payment.id));
  await tx.update(s.restaurantAccess).set({ paidUntil }).where(eq(s.restaurantAccess.restaurantId, payment.restaurantId));
  await audit(tx, { actorId: input.actorId, action: "approved", restaurantId: payment.restaurantId, requestId: payment.id,
    detail: { amountCents: payment.amountCents, bankReference: decision.bankReference, paidUntil: paidUntil.toISOString() }, createdAt: now });
  return { status: "approved" as const, paidUntil };
}

export async function terminateAccess(tx: DB, input: { actorId: string; restaurantId: number; note: string }) {
  const now = new Date();
  const [updated] = await tx.update(s.restaurantAccess).set({ terminatedAt: now })
    .where(and(eq(s.restaurantAccess.restaurantId, input.restaurantId), eq(s.restaurantAccess.grandfathered, false), isNull(s.restaurantAccess.terminatedAt)))
    .returning({ id: s.restaurantAccess.restaurantId });
  if (!updated) throw new ORPCError("CONFLICT", { message: "This restaurant cannot be terminated or is already terminated." });
  const rejected = await tx.update(s.paymentRequests).set({ status: "rejected", reviewNote: input.note })
    .where(and(eq(s.paymentRequests.restaurantId, input.restaurantId), eq(s.paymentRequests.status, "pending")))
    .returning({ id: s.paymentRequests.id });
  await audit(tx, { actorId: input.actorId, action: "terminated", restaurantId: input.restaurantId, requestId: rejected[0]?.id,
    detail: { note: input.note }, createdAt: now });
  return { ok: true };
}
