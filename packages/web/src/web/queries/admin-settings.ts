import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const useAdminSettings = () => useQuery(orpc.admin.settings.get.queryOptions());

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    ...orpc.admin.settings.update.mutationOptions(),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: orpc.admin.settings.key() }),
      qc.invalidateQueries({ queryKey: orpc.settings.public.key() }),
      qc.invalidateQueries({ queryKey: orpc.restaurants.key() }),
    ]),
  });
}
