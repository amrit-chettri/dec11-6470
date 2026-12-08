import { ORPCError } from "@orpc/server";
import { base } from "../../api/__core/app";
import { auth } from "../auth";
import { db } from "../database/backend";
import { requirePaidRestaurant } from "../services/billing";
import { membershipRole } from "../services/restaurants";
import { roleOnSurface } from "../surface";

async function surfaceSession(headers: Headers) {
  const session = await auth.api.getSession({ headers });
  return session && roleOnSurface(session.user.role) ? session : null;
}

/** Optional auth — `context.user` is the session user or null. */
export const withUser = base.use(async ({ context, next }) => {
  const session = await surfaceSession(context.headers);
  return next({
    context: { user: session?.user ?? null, session: session?.session ?? null },
  });
});

/** Any signed-in user. */
export const authed = base.use(async ({ context, next }) => {
  const session = await surfaceSession(context.headers);
  if (!session) throw new ORPCError("UNAUTHORIZED", { message: "Sign in required" });
  return next({ context: { user: session.user, session: session.session } });
});

/**
 * Administrator, before a restaurant is chosen. Used by the restaurant picker.
 * The role comes from the database user row, never from the client.
 */
export const adminAnyRestaurant = authed.use(async ({ context, next }) => {
  if (context.user.role !== "admin") {
    throw new ORPCError("FORBIDDEN", { message: "Administrator access required" });
  }
  return next({ context: { user: context.user, session: context.session } });
});

/**
 * Administrator working inside one restaurant. Enforced on the server for every
 * admin procedure. The active restaurant is read from the server-side session row
 * and membership is re-checked on every call, so a client cannot reach another
 * restaurant's data by sending a different id.
 */
export const adminOnly = adminAnyRestaurant.use(async ({ context, next }) => {
  const rid = (context.session as { activeRestaurantId?: number | null }).activeRestaurantId;
  if (!rid) {
    throw new ORPCError("PRECONDITION_FAILED", { message: "Choose a restaurant first" });
  }
  const expected = context.headers.get("x-dashboard-restaurant");
  if (expected !== null && expected !== String(rid)) {
    throw new ORPCError("PRECONDITION_FAILED", { message: "Restaurant changed in another tab. Choose your restaurant again." });
  }
  const role = await membershipRole(db, context.user.id, rid);
  if (!role) {
    throw new ORPCError("FORBIDDEN", { message: "You are not a member of this restaurant" });
  }
  await requirePaidRestaurant(db, rid);
  return next({ context: { user: context.user, restaurantId: rid, restaurantRole: role } });
});
