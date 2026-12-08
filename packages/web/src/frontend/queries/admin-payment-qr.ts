import { useMutation, useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export const paymentQrQuery = () => orpc.admin.paymentQr.get.queryOptions();
export const usePaymentQr = () => useQuery({ ...paymentQrQuery(), retry: false });
export const useSavePaymentQr = () => useMutation(orpc.admin.paymentQr.save.mutationOptions());
export const useRemovePaymentQr = () => useMutation(orpc.admin.paymentQr.remove.mutationOptions());
