import { base } from "../../api/__core/app";
import { db } from "../database/backend";
import { licensedPublicRestaurantId, storefrontInput } from "../services/public-access";
import { getSettings } from "../services/restaurants";

export const settings = {
  /** Settings of the restaurant the public site serves. */
  public: base.input(storefrontInput).handler(async ({ input }) => {
    const row = await getSettings(db, await licensedPublicRestaurantId(db, input?.restaurantId));
    return {
      name: row.name,
      tagline: row.tagline,
      address: row.address,
      phone: row.phone,
      currency: row.currency,
      taxRateBps: row.taxRateBps,
    };
  }),
};
