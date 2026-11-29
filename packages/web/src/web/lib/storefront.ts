import { useParams } from "wouter";

export const storefrontMenu = (id?: number) => id === undefined ? "/menu" : `/r/${id}/menu`;
export const storefrontCheckout = (id?: number) => id === undefined ? "/checkout" : `/r/${id}/checkout`;
export const storefrontOrder = (orderId: number, id?: number) => id === undefined ? `/order/${orderId}` : `/r/${id}/order/${orderId}`;

export function useStorefrontId() {
  const { restaurantId } = useParams<{ restaurantId?: string }>();
  if (restaurantId === undefined) return undefined;
  const id = /^[1-9]\d*$/.test(restaurantId) ? Number(restaurantId) : 0;
  // Never fall back to the default tenant for a malformed scoped URL.
  return Number.isSafeInteger(id) ? id : 0;
}
