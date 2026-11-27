import type { DB } from "../database/db-type";
import { requirePaidRestaurant } from "./billing";
import { publicRestaurantId } from "./restaurants";

export async function licensedPublicRestaurantId(db: DB) {
  const rid = await publicRestaurantId(db);
  await requirePaidRestaurant(db, rid);
  return rid;
}
