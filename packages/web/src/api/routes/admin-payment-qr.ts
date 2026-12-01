import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { db } from "../database/backend";
import { eq } from "../database/query";
import { restaurantPaymentQr } from "../database/schema";
import { adminOnly } from "../middleware/auth";
import { MAX_QR_BASE64, normalizeBankQr } from "../services/bank-qr";
import { getActiveQrId, getPaymentQr, savePaymentQr } from "../services/restaurant-payment-qr";

const ownerOnly = adminOnly.use(({ context, next }) => {
  if (context.restaurantRole !== "owner") throw new ORPCError("FORBIDDEN", { message: "Only restaurant owners can manage the payment QR." });
  return next();
});

export const adminPaymentQr = {
  get: ownerOnly.handler(async ({ context }) => {
    return getPaymentQr(db, context.restaurantId, await getActiveQrId(db, context.restaurantId));
  }),
  save: ownerOnly.input(z.object({ recipientName: z.string().trim().min(2).max(100), image: z.string().min(1).max(MAX_QR_BASE64) }))
    .handler(async ({ input, context }) => {
      const details = { recipientName: input.recipientName, qrPng: await normalizeBankQr(input.image) };
      return savePaymentQr(db, context.restaurantId, details);
    }),
  remove: ownerOnly.handler(async ({ context }) => {
    await db.delete(restaurantPaymentQr).where(eq(restaurantPaymentQr.restaurantId, context.restaurantId));
    return { removed: true };
  }),
};
