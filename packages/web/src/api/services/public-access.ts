import { z } from "zod";
import type { DB } from "../database/db-type";
import { requirePaidRestaurant } from "./billing";
import { publicRestaurantId } from "./restaurants";

export const storefrontId = z.number().int().positive().optional();
export const storefrontInput = z.object({ restaurantId: storefrontId }).optional();

export async function licensedPublicRestaurantId(db: DB, storefront?: number) {
  const rid = storefront ?? await publicRestaurantId(db);
  await requirePaidRestaurant(db, rid);
  return rid;
}
