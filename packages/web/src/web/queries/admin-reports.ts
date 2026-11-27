import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useOverview = () =>
  useQuery({ ...orpc.admin.reports.overview.queryOptions(), refetchInterval: 15_000 });

export const useSales = (days: number) =>
  useQuery(orpc.admin.reports.sales.queryOptions({ input: { days } }));
