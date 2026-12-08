import { useMutation, useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useSecurityQuestions = () => useQuery(orpc.account.questions.queryOptions());
export const useProfile = () => useQuery(orpc.account.profile.queryOptions());
export const useSignup = () => useMutation(orpc.account.signup.mutationOptions());
export const useRecoveryLookup = () => useMutation(orpc.account.recovery.questions.mutationOptions());
export const useRecoveryReset = () => useMutation(orpc.account.recovery.reset.mutationOptions());
export const useUpdateRecovery = () => useMutation(orpc.account.updateRecovery.mutationOptions());
