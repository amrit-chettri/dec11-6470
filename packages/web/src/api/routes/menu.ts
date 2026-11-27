import { asc, eq } from "drizzle-orm";
import { base } from "../__core/app";
import { db } from "../database";
import { licensedPublicRestaurantId } from "../services/public-access";
import * as s from "../database/schema";

/** Public menu, grouped by category. Prices are the live menu prices. */
export const menu = {
  list: base.handler(async () => {
    const rid = await licensedPublicRestaurantId(db);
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
