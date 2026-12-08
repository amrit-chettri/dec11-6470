import { asc, eq } from "../database/query";
import { base } from "../../api/__core/app";
import { db } from "../database/backend";
import { licensedPublicRestaurantId, storefrontInput } from "../services/public-access";
import * as s from "../database/schema";

/** Public menu, grouped by category. Prices are the live menu prices. */
export const menu = {
  list: base.input(storefrontInput).handler(async ({ input }) => {
    const rid = await licensedPublicRestaurantId(db, input?.restaurantId);
    const items = await db
      .select()
      .from(s.menuItems)
      .where(eq(s.menuItems.restaurantId, rid))
      .orderBy(asc(s.menuItems.category), asc(s.menuItems.sortOrder), asc(s.menuItems.id));
    return items.map((i) => ({
      id: i.id,
      name: i.name,
      description: i.description,
      category: i.category,
      priceCents: i.priceCents,
      isAvailable: i.isAvailable,
    }));
  }),
};
