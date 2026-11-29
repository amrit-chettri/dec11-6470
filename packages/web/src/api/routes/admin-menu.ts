import { z } from "zod";
import { and, eq } from "../database/query";
import { ORPCError } from "@orpc/server";
import { adminOnly } from "../middleware/auth";
import { db } from "../database/backend";
import * as s from "../database/schema";

const itemFields = {
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(""),
  category: z.string().trim().min(1).max(60),
  priceCents: z.number().int().min(0).max(100_000_00),
  isAvailable: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(9999).default(0),
};

export const adminMenu = {
  list: adminOnly.handler(({ context }) =>
    db
      .select()
      .from(s.menuItems)
      .where(eq(s.menuItems.restaurantId, context.restaurantId))
      .orderBy(s.menuItems.category, s.menuItems.sortOrder, s.menuItems.id),
  ),

  create: adminOnly.input(z.object(itemFields)).handler(async ({ input, context }) => {
    const [row] = await db
      .insert(s.menuItems)
      .values({ ...input, restaurantId: context.restaurantId })
      .returning();
    return row;
  }),

  /** Editing a price here never changes existing order items: they hold their own snapshot. */
  update: adminOnly
    .input(z.object({ id: z.number().int().positive(), ...itemFields }))
    .handler(async ({ input, context }) => {
      const { id, ...values } = input;
      const [row] = await db
        .update(s.menuItems)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(s.menuItems.restaurantId, context.restaurantId), eq(s.menuItems.id, id)))
        .returning();
      if (!row) throw new ORPCError("NOT_FOUND", { message: "Menu item not found" });
      return row;
    }),

  delete: adminOnly
    .input(z.object({ id: z.number().int().positive() }))
    .handler(async ({ input, context }) => {
      // order_items.menu_item_id is set to NULL on delete; the name and price snapshots remain.
      await db
        .delete(s.menuItems)
        .where(
          and(eq(s.menuItems.restaurantId, context.restaurantId), eq(s.menuItems.id, input.id)),
        );
      return { ok: true };
    }),
};
