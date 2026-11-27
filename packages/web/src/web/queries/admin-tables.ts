import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

/** Live table grid: polls every 5 seconds. */
export const useAdminTables = () =>
  useQuery({ ...orpc.admin.tables.list.queryOptions(), refetchInterval: 5_000 });

export const useArchivedTables = (enabled: boolean) =>
  useQuery({ ...orpc.admin.tables.archived.queryOptions(), enabled });

/** Table detail with its active session and bill: polls every 5 seconds. */
export const useAdminTable = (id: number) =>
  useQuery({ ...orpc.admin.tables.get.queryOptions({ input: { id } }), refetchInterval: 5_000 });

export const useSessionBill = (sessionId: number) =>
  useQuery(orpc.admin.sessions.bill.queryOptions({ input: { id: sessionId } }));

/** Invalidates everything that shows table, session or order state. */
export function useTableInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: orpc.admin.tables.key() }),
      qc.invalidateQueries({ queryKey: orpc.checkout.tables.key() }),
      qc.invalidateQueries({ queryKey: orpc.admin.sessions.key() }),
      qc.invalidateQueries({ queryKey: orpc.admin.orders.key() }),
      qc.invalidateQueries({ queryKey: orpc.admin.reports.key() }),
    ]);
}

export function useCloseSession() {
  const invalidate = useTableInvalidate();
  return useMutation({
    ...orpc.admin.sessions.close.mutationOptions(),
    onSuccess: () => invalidate(),
  });
}

export function useSetDiscount() {
  const invalidate = useTableInvalidate();
  return useMutation({
    ...orpc.admin.sessions.setDiscount.mutationOptions(),
    onSuccess: () => invalidate(),
  });
}

export function useSetTableStatus() {
  const invalidate = useTableInvalidate();
  return useMutation({
    ...orpc.admin.tables.update.mutationOptions(),
    onSuccess: () => invalidate(),
  });
}

export function useCreateTable() {
  const invalidate = useTableInvalidate();
  return useMutation({
    ...orpc.admin.tables.create.mutationOptions(),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateOrderStatus() {
  const invalidate = useTableInvalidate();
  return useMutation({
    ...orpc.admin.orders.updateStatus.mutationOptions(),
    onSuccess: () => invalidate(),
  });
}

export function useRemoveTable() {
  const invalidate = useTableInvalidate();
  return useMutation({
    ...orpc.admin.tables.remove.mutationOptions(),
    onSuccess: () => invalidate(),
  });
}
