import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import type { AppRouterClient } from "../../shared/rpc-types";

// Pin this dashboard document to the restaurant it initially opened. A separate
// tab can change the server session, but should not redirect this tab's writes.
let dashboardRestaurantId: number | undefined;
export function pinDashboardRestaurant(id: number) {
  dashboardRestaurantId ??= id;
  return dashboardRestaurantId === id;
}

const link = new RPCLink({
  url: `${window.location.origin}/api/rpc`,
  headers: (_options, path) => {
    const headers = new Headers();
    if ((path[0] === "admin" || path[0] === "billing") && dashboardRestaurantId !== undefined) {
      headers.set("X-Dashboard-Restaurant", String(dashboardRestaurantId));
    }
    return headers;
  },
});

/** Direct typed client: await client.ping() */
export const client: AppRouterClient = createORPCClient(link);

/** TanStack Query helpers: useQuery(orpc.ping.queryOptions()) */
export const orpc = createTanstackQueryUtils(client);
