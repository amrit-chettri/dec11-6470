import { ORPCError } from "@orpc/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useStorefrontId } from "../lib/storefront";

const retry = (failures: number, error: unknown) => failures < 2 && !(error instanceof ORPCError && error.status < 500);

export function useMenu() {
  const restaurantId = useStorefrontId();
  return useQuery({ ...orpc.menu.list.queryOptions({ input: { restaurantId } }), enabled: restaurantId !== 0, retry, refetchInterval: 10_000 });
}
export function useRestaurant() {
  const restaurantId = useStorefrontId();
  return useQuery({ ...orpc.settings.public.queryOptions({ input: { restaurantId } }), enabled: restaurantId !== 0, retry, refetchInterval: 15_000 });
}
export function useCheckoutTables() {
  const restaurantId = useStorefrontId();
  return useQuery({ ...orpc.checkout.tables.queryOptions({ input: { restaurantId } }), enabled: restaurantId !== 0, retry, refetchInterval: 10_000 });
}
export const usePlaceOrder = () => useMutation(orpc.checkout.placeOrder.mutationOptions());
