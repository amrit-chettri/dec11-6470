import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useAdminOrders = (input: { status?: "pending" | "preparing" | "served" | "completed" | "cancelled"; orderType?: "dine_in" | "takeaway" }) =>
  useQuery({
    ...orpc.admin.orders.list.queryOptions({ input: { ...input, limit: 200 } }),
    refetchInterval: 5_000,
  });

export const useOrderSummary = (input: { status?: "pending" | "preparing" | "served" | "completed" | "cancelled"; orderType?: "dine_in" | "takeaway"; sinceDays?: number }) =>
  useQuery({
    ...orpc.admin.orders.summary.queryOptions({ input }),
    refetchInterval: 5_000,
  });
