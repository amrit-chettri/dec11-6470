import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useAdminMenu = () => useQuery(orpc.admin.menu.list.queryOptions());

export function useMenuMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: orpc.admin.menu.key() });
  return {
    create: useMutation({ ...orpc.admin.menu.create.mutationOptions(), onSuccess: done }),
    update: useMutation({ ...orpc.admin.menu.update.mutationOptions(), onSuccess: done }),
    remove: useMutation({ ...orpc.admin.menu.delete.mutationOptions(), onSuccess: done }),
  };
}
