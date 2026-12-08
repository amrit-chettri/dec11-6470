import { and, asc, desc, eq } from "../database/query";
import { ORPCError } from "@orpc/server";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";

export const DEFAULT_SETTINGS = {
  name: "Restaurant",
  tagline: "",
  address: "",
  phone: "",
  currency: "NPR",
  taxRateBps: 0,
};

/** Settings row for one restaurant. Falls back to defaults if the row is missing. */
export async function getSettings(db: DB, rid: number) {
  const [row] = await db
    .select()
    .from(s.restaurantSettings)
    .where(eq(s.restaurantSettings.restaurantId, rid));
  return row ?? DEFAULT_SETTINGS;
}

/**
 * The restaurant the public customer site serves. PUBLIC_RESTAURANT_ID in .env
 * picks it explicitly; otherwise the oldest restaurant is used.
 */
export async function publicRestaurantId(db: DB): Promise<number> {
  const configured = Number(process.env.PUBLIC_RESTAURANT_ID);
  if (Number.isInteger(configured) && configured > 0) return configured;
  const [first] = await db
    .select({ id: s.restaurants.id })
    .from(s.restaurants)
    .orderBy(asc(s.restaurants.id))
    .limit(1);
  if (!first) throw new ORPCError("NOT_FOUND", { message: "No restaurant is set up yet" });
  return first.id;
}

/** Restaurants an admin belongs to, newest membership first. */
export async function listMemberships(db: DB, userId: string) {
  return db
    .select({
      id: s.restaurants.id,
      name: s.restaurants.name,
      role: s.restaurantMemberships.role,
    })
    .from(s.restaurantMemberships)
    .innerJoin(s.restaurants, eq(s.restaurants.id, s.restaurantMemberships.restaurantId))
    .where(eq(s.restaurantMemberships.userId, userId))
    .orderBy(desc(s.restaurantMemberships.id));
}

/** Returns the membership role, or null when the user is not a member. */
export async function membershipRole(db: DB, userId: string, rid: number) {
  const [row] = await db
    .select({ role: s.restaurantMemberships.role })
    .from(s.restaurantMemberships)
    .where(
      and(
        eq(s.restaurantMemberships.userId, userId),
        eq(s.restaurantMemberships.restaurantId, rid),
      ),
    );
  return row?.role ?? null;
}

/**
 * Inserts a restaurant, its settings row and the owner membership.
 * Call inside the owner signup transaction.
 */
export async function insertRestaurant(tx: DB, userId: string, name: string) {
  const now = new Date();
  const [restaurant] = await tx.insert(s.restaurants).values({ name, createdAt: now }).returning();
  await tx.insert(s.restaurantSettings).values({
    restaurantId: restaurant.id,
    ...DEFAULT_SETTINGS,
    name,
    updatedAt: now,
  });
  await tx.insert(s.restaurantMemberships).values({
    restaurantId: restaurant.id,
    userId,
    role: "owner",
    createdAt: now,
  });
  return restaurant;
}

/** Most recently selected valid membership, otherwise prefer an owned restaurant. */
export async function defaultRestaurantId(db: DB, userId: string) {
  const [account] = await db.select({ preferred: s.user.lastRestaurantId }).from(s.user).where(eq(s.user.id, userId));
  const memberships = await listMemberships(db, userId);
  return (memberships.find((r) => r.id === account?.preferred) ??
    memberships.find((r) => r.role === "owner") ?? memberships[0])?.id ?? null;
}
