import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { db } from "../database/backend";
import { adminAnyRestaurant } from "../middleware/auth";
import { normalizeReference, ownerBilling, submitPayment } from "../services/billing";

export const bankReference = z.string().trim().min(5).max(80)
  .regex(/^[a-zA-Z0-9 -]+$/, "Enter the transaction ID exactly as it appears on your statement.")
  .transform(normalizeReference).pipe(z.string().min(5));

const ownerSession = adminAnyRestaurant.use(({ context, next }) => {
  const rid = context.session.activeRestaurantId;
  if (!rid || context.headers.get("x-dashboard-restaurant") !== String(rid)) {
    throw new ORPCError("PRECONDITION_FAILED", { message: "Open your restaurant again before managing payments." });
  }
  return next({ context: { restaurantId: rid } });
});

export const billing = {
  status: ownerSession.handler(({ context }) => ownerBilling(db, context.user.id, context.restaurantId)),
  submit: ownerSession.input(z.object({ planVersion: z.number().int().positive(), reference: bankReference }))
    .handler(({ input, context }) => submitPayment(db, { ...input, actorId: context.user.id, restaurantId: context.restaurantId })),
};
