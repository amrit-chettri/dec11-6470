import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export type QueueCursor = { createdAt: Date; id: string };
const privateQuery = { gcTime: 0, retry: false } as const;
export const useReviewerSession = () => useQuery({ ...orpc.review.session.queryOptions(), ...privateQuery, refetchInterval: 10_000 });
export const useReviewQueue = (after?: QueueCursor) => useQuery({ ...orpc.review.queue.queryOptions({ input: { after } }), ...privateQuery });
export const useReviewSubscriptions = (after: number) => useQuery({ ...orpc.review.subscriptions.queryOptions({ input: { after } }), ...privateQuery });
export const useReviewPlan = () => useQuery({ ...orpc.review.plan.queryOptions(), ...privateQuery });

export function useReviewActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: orpc.review.key() });
  const verify = useMutation({ ...orpc.review.verify.mutationOptions(), gcTime: 0, onSuccess: refresh });
  const decide = useMutation({ ...orpc.review.decide.mutationOptions(), gcTime: 0, onSuccess: refresh });
  const terminate = useMutation({ ...orpc.review.terminate.mutationOptions(), gcTime: 0, onSuccess: refresh });
  const updatePlan = useMutation({ ...orpc.review.updatePlan.mutationOptions(), gcTime: 0, onSuccess: refresh });
  return { verify, decide, terminate, updatePlan };
}
