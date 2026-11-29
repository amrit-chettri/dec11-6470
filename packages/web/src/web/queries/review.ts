import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export type QueueCursor = { createdAt: Date; id: string };
const privateQuery = { gcTime: 0, retry: false } as const;
export const useReviewerSession = () => useQuery({ ...orpc.review.session.queryOptions(), ...privateQuery, refetchInterval: 10_000 });
export type PaymentFilter = "pending" | "approved" | "rejected" | "all";
export const useReviewRestaurants = (before?: number) => useQuery({ ...orpc.review.restaurants.queryOptions({ input: { before } }), ...privateQuery, refetchInterval: 15_000 });
export const useReviewQueue = (status: PaymentFilter, after?: QueueCursor, restaurantId?: number) => useQuery({ ...orpc.review.queue.queryOptions({ input: { after, status, restaurantId } }), ...privateQuery, refetchInterval: 15_000 });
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

export const useStartReviewerSetup = () => useMutation({ ...orpc.review.setup.start.mutationOptions(), gcTime: 0 });
export const useFinishReviewerSetup = () => useMutation({ ...orpc.review.setup.finish.mutationOptions(), gcTime: 0 });
export const useChangeReviewerCredentials = () => useMutation({ ...orpc.review.changeCredentials.mutationOptions(), gcTime: 0 });
