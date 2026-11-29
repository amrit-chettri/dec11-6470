import { z } from "zod";
import { adminOnly } from "../middleware/auth";
import { db } from "../database/backend";
import * as s from "../database/schema";
import { eq } from "../database/query";
import { getSettings } from "../services/restaurants";

const settingsFields = {
  name: z.string().trim().min(1).max(100),
  tagline: z.string().trim().max(160).default(""),
  address: z.string().trim().max(300).default(""),
  phone: z.string().trim().max(40).default(""),
  currency: z.string().trim().min(1).max(6).default("NPR"),
  /** Basis points: 1000 = 10%. Default 0 = no tax. */
  taxRateBps: z.number().int().min(0).max(5000).default(0),
};

export const adminSettings = {
  get: adminOnly.handler(({ context }) => getSettings(db, context.restaurantId)),

  update: adminOnly
    .input(z.object(settingsFields))
    .handler(async ({ input, context }) => {
      const rid = context.restaurantId;
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(s.restaurantSettings)
          .values({ restaurantId: rid, ...input })
          .onConflictDoUpdate({
            target: s.restaurantSettings.restaurantId,
            set: { ...input, updatedAt: new Date() },
          })
          .returning();
        // Keep the restaurant's display name (used by the picker) in sync.
        await tx.update(s.restaurants).set({ name: input.name }).where(eq(s.restaurants.id, rid));
        return row;
      });
    }),
};

