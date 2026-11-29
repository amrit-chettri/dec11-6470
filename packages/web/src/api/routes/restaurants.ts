import { z } from "zod";
import { eq } from "../database/query";
import { ORPCError } from "@orpc/server";
import { adminAnyRestaurant } from "../middleware/auth";
import { db } from "../database/backend";
import * as s from "../database/schema";
import { accessStatus, readAccess } from "../services/billing";
import { listMemberships, membershipRole } from "../services/restaurants";

const activeId = (session: unknown) =>
  (session as { activeRestaurantId?: number | null }).activeRestaurantId ?? null;

/**
 * The restaurant picker. An admin only ever sees restaurants they are a member of,
 * and can only select one of those.
 */
export const restaurants = {
  list: adminAnyRestaurant.handler(async ({ context }) => {
    const items = await listMemberships(db, context.user.id);
    return { activeId: activeId(context.session), items };
  }),

  /** The active restaurant, or null when none is chosen (or membership was removed). */
  current: adminAnyRestaurant.handler(async ({ context }) => {
    const rid = activeId(context.session);
    if (!rid) return null;
    const role = await membershipRole(db, context.user.id, rid);
    if (!role) return null;
    const [row] = await db.select().from(s.restaurants).where(eq(s.restaurants.id, rid));
    return row ? { id: row.id, name: row.name, role, access: accessStatus(await readAccess(db, rid)) } : null;
  }),

  select: adminAnyRestaurant
    .input(z.object({ id: z.number().int().positive() }))
    .handler(async ({ input, context }) => {
      return db.transaction(async (tx) => {
        const role = await membershipRole(tx, context.user.id, input.id);
        if (!role) throw new ORPCError("FORBIDDEN", { message: "You are not a member of this restaurant" });
        await tx.update(s.session).set({ activeRestaurantId: input.id, updatedAt: new Date() }).where(eq(s.session.id, context.session.id));
        await tx.update(s.user).set({ lastRestaurantId: input.id }).where(eq(s.user.id, context.user.id));
        return { id: input.id, role };
      });
    }),
};
