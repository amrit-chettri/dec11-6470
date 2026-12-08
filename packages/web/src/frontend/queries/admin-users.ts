import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useAdminUsers = () => useQuery(orpc.admin.users.list.queryOptions());

export function useAddAdmin() {
  const qc = useQueryClient();
  return useMutation({
    ...orpc.admin.users.create.mutationOptions(),
    onSuccess: () => qc.invalidateQueries({ queryKey: orpc.admin.users.key() }),
  });
}
