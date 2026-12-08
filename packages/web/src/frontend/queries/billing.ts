import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useBillingStatus = (enabled: boolean) => useQuery({ ...orpc.billing.status.queryOptions(), enabled, refetchInterval: (query) => query.state.data?.request?.status === "pending" ? 15_000 : false });
export function useSubmitPayment() {
  const qc = useQueryClient();
  return useMutation({ ...orpc.billing.submit.mutationOptions(), onSuccess: () => qc.invalidateQueries({ queryKey: orpc.billing.key() }) });
}
