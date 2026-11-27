import { useMutation, useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useMenu = () =>
  useQuery({ ...orpc.menu.list.queryOptions(), refetchInterval: 10_000 });
export const useRestaurant = () => useQuery(orpc.settings.public.queryOptions());
export const useCheckoutTables = () =>
  useQuery({ ...orpc.checkout.tables.queryOptions(), refetchInterval: 10_000 });
export const usePlaceOrder = () => useMutation(orpc.checkout.placeOrder.mutationOptions());
