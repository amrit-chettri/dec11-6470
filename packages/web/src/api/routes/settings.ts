import { base } from "../__core/app";
import { db } from "../database";
import { licensedPublicRestaurantId } from "../services/public-access";
import { getSettings } from "../services/restaurants";

export const settings = {
  /** Settings of the restaurant the public site serves. */
  public: base.handler(async () => {
    const row = await getSettings(db, await licensedPublicRestaurantId(db));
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
