import { z } from "zod";
import { and, desc, eq } from "../database/query";
import { ORPCError } from "@orpc/server";
import { adminOnly } from "../middleware/auth";
import { db } from "../database/backend";
import * as s from "../database/schema";
import { insertAdminUser } from "../services/accounts";
import { isPlaceholderEmail } from "../../shared/phone";
import { phoneInput } from "./account";

/**
 * Administrators of the current restaurant. Only a member can reach these
 * procedures, and a new admin is added to the current restaurant only.
 */
export const adminUsers = {
  list: adminOnly.handler(async ({ context }) => {
    const rows = await db
      .select({
        id: s.user.id,
        name: s.user.name,
        email: s.user.email,
        phone: s.user.phoneNumber,
        role: s.restaurantMemberships.role,
        createdAt: s.user.createdAt,
      })
      .from(s.restaurantMemberships)
      .innerJoin(s.user, eq(s.user.id, s.restaurantMemberships.userId))
      .where(
        and(
          eq(s.restaurantMemberships.restaurantId, context.restaurantId),
          eq(s.user.role, "admin"),
        ),
      )
      .orderBy(desc(s.user.createdAt));
    return rows.map((r) => ({ ...r, email: isPlaceholderEmail(r.email) ? null : r.email }));
  }),

  create: adminOnly
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(80),
        phone: phoneInput,
        email: z
          .union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email").max(120)])
          .optional()
          .transform((v) => (v ? v : null)),
        password: z.string().min(8, "Password must be at least 8 characters").max(128),
      }),
    )
    .handler(async ({ input, context }) => {
      const created = await db.transaction(async (tx) => {
        const user = await insertAdminUser(tx, input);
        await tx.insert(s.restaurantMemberships).values({
          restaurantId: context.restaurantId,
          userId: user.id,
          role: "staff",
          createdAt: user.createdAt,
        });
        return user;
      });
      if (!created) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "Could not create the admin" });
      return {
        id: created.id,
        name: input.name,
        email: input.email,
        phone: input.phone,
        role: "staff" as const,
        createdAt: created.createdAt,
      };
    }),
};
