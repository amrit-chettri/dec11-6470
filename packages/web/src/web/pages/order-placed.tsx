import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, QrCode } from "lucide-react";
import { Link, useParams, useSearch } from "wouter";
import { useStorefrontId, storefrontCheckout, storefrontMenu } from "../lib/storefront";
import { readTableReceipt } from "../lib/table-receipt";
import { useCart } from "../lib/cart";
import { errorMessage } from "../lib/format";
import { PublicLayout } from "../components/public-layout";
import { Btn, Card, ErrorBox, Loading, Modal, money } from "../components/kit";
import { tableBillQuery, useCustomerTableBill, useFinalizeTableBill } from "../queries/public";

function OrderPlaced() {
  const restaurantId = useStorefrontId();
  const { id } = useParams<{ id: string }>();
  const search = new URLSearchParams(useSearch());
  const orderId = Number(id);
  const receipt = Number.isSafeInteger(orderId) && orderId > 0 ? readTableReceipt(restaurantId, orderId) : null;
  const input = { restaurantId, orderId, receipt: receipt?.receipt ?? "" };
  const tableBill = useCustomerTableBill(input);
  const finalized = useFinalizeTableBill();
  const cache = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const { count } = useCart();
  const bill = tableBill.isError ? undefined : tableBill.data;
  const table = bill?.tableNumber ?? receipt?.tableNumber ?? search.get("table");
  const total = receipt?.subtotalCents ?? Number(search.get("total") ?? 0);
  return (
    <PublicLayout>
      <Card className="mx-auto max-w-lg text-center">
        <p className="hk-kicker">Order received</p>
        <h1 className="font-display mt-2 text-4xl font-bold">Thank you</h1>
        <p className="mt-4 text-[var(--hk-muted)]">
          Order <span className="font-semibold text-[var(--hk-ink)]">#{id}</span>
          {table ? <> for table <span className="font-semibold text-[var(--hk-ink)]">{table}</span></> : !receipt && search.has("table") ? " for takeaway" : null}
        </p>
        {total > 0 && bill?.state !== "finalized" && <p className="mt-2 tabular-nums">Order subtotal {money(total)}</p>}
        <Link href={storefrontMenu(restaurantId)} className="mt-4 inline-block text-sm font-semibold text-[var(--hk-blue)]">
          {bill?.state === "open" || !receipt ? "Order more" : "Back to menu"}
        </Link>
      </Card>
      {receipt && <Card className="mx-auto mt-5 max-w-lg text-center">
        <p className="hk-kicker">Combined dine-in bill{bill ? ` · #${bill.billNumber}` : ""}</p>
        {tableBill.isLoading && <Loading label="Loading table bill…" />}
        {tableBill.isError && <div className="mt-3"><ErrorBox message={errorMessage(tableBill.error)} onRetry={() => tableBill.refetch()} /></div>}
        {bill?.state === "open" && <>
          <h2 className="font-display mt-2 text-2xl font-bold">Ready to pay?</h2>
          <p className="mt-2 text-sm text-[var(--hk-muted)]">Go back to the menu to order more, or finalize one bill for all orders at this table.</p>
          <Btn className="mt-4" onClick={() => { finalized.reset(); setConfirm(true); }}><QrCode size={17} aria-hidden="true" /> Finalize table bill</Btn>
        </>}
        {bill?.state === "closed" && <>
          <h2 className="font-display mt-2 text-2xl font-bold">Table bill closed</h2>
          <p className="mt-2 text-sm text-[var(--hk-muted)]">Restaurant staff have closed this session.</p>
        </>}
        {bill?.state === "finalized" && <>
          <h2 className="font-display mt-2 text-2xl font-bold">{bill.qrPng ? "Scan to pay" : bill.totalCents > 0 ? "Pay at the counter" : "No payment due"}</h2>
          <p className="font-display mt-2 text-4xl font-bold tabular-nums">{money(bill.totalCents, bill.currency)}</p>
          {bill.recipientName && <p className="mt-1 break-words text-sm text-[var(--hk-muted)]">Pay to {bill.recipientName}</p>}
          {bill.qrPng && <>
            <img alt="Restaurant payment QR" src={`data:image/png;base64,${bill.qrPng}`} className="mx-auto mt-4 w-56 max-w-full rounded-xl bg-white p-3 sm:w-64" />
            <a href={`data:image/png;base64,${bill.qrPng}`} download={`table-bill-${bill.billNumber}-payment-qr.png`} className="hk-secondary mt-3 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"><Download size={16} aria-hidden="true" /> Download QR</a>
            <p className="mt-4 text-sm text-[var(--hk-muted)]">Enter the total shown above in your payment app. Ask staff to verify payment and close the table.</p>
          </>}
          {!bill.qrPng && <p className="mt-3 text-sm text-[var(--hk-muted)]">{bill.totalCents > 0 ? "Give staff your table or bill number when paying." : "Ask staff to close the table."}</p>}
        </>}
      </Card>}
      <Modal open={confirm && bill?.state === "open"} title="Finalize the full table bill?" onClose={() => { if (!finalized.isPending) setConfirm(false); }}>
        <p className="text-sm text-[var(--hk-muted)]">This locks the total for everyone at this table. No more orders can be added once the bill is finalized.</p>
        {count > 0 && <p className="mt-3 text-sm font-semibold">You have unsubmitted items. <Link href={storefrontCheckout(restaurantId)} className="text-[var(--hk-blue)] underline">Go to checkout</Link> to place them first.</p>}
        {finalized.isError && <div className="mt-3"><ErrorBox message={errorMessage(finalized.error)} /></div>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Btn variant="secondary" disabled={finalized.isPending} onClick={() => setConfirm(false)}>Cancel</Btn>
          <Btn disabled={finalized.isPending || count > 0} onClick={() => finalized.mutate(input, { onSuccess: async (result) => {
            const key = tableBillQuery(input).queryKey;
            await cache.cancelQueries({ queryKey: key });
            cache.setQueryData(key, result);
            setConfirm(false);
          } })}>{finalized.isPending ? "Finalizing…" : "Finalize bill"}</Btn>
        </div>
      </Modal>
    </PublicLayout>
  );
}

export default OrderPlaced;
