import { useStorefrontId, storefrontMenu, storefrontOrder } from "../lib/storefront";
import { useState } from "react";
import { useLocation, Link } from "wouter";
import { PublicLayout } from "../components/public-layout";
import { Btn, Card, ErrorBox, Field, Input, Loading, money, TableStatusPill } from "../components/kit";
import { useCart } from "../lib/cart";
import { useCheckoutTables, usePlaceOrder } from "../queries/public";
import { saveTableReceipt } from "../lib/table-receipt";
import { errorMessage } from "../lib/format";

function Checkout() {
  const restaurantId = useStorefrontId();
  const current = useCart();
  const [, navigate] = useLocation();
  const tables = useCheckoutTables();
  const place = usePlaceOrder();
  const [orderType, setOrderType] = useState<"dine_in" | "takeaway">("dine_in");
  const [tableId, setTableId] = useState<number | "">("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const next: Record<string, string> = {};
    if (!customerName.trim()) next.customerName = "Please enter your name";
    if (current.lines.length === 0) next.items = "Your cart is empty";
    if (orderType === "dine_in" && !tableId) next.tableId = "Choose a table";
    if (orderType === "dine_in" && tables.data?.some((t) => t.id === tableId && !t.selectable)) next.tableId = "Choose an open table or ask restaurant staff";
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      const result = await place.mutateAsync({
        restaurantId,
        orderType,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        notes: notes.trim(),
        tableId: orderType === "dine_in" ? Number(tableId) : null,
        items: current.lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, specialInstructions: "" })),
      });
      if (result.receipt) saveTableReceipt(restaurantId, { orderId: result.orderId, receipt: result.receipt, tableNumber: result.tableNumber, subtotalCents: result.subtotalCents });
      current.clear();
      navigate(`${storefrontOrder(result.orderId, restaurantId)}?table=${result.tableNumber ?? ""}&total=${result.subtotalCents}`);
    } catch (e) {
      setErrors({ form: errorMessage(e) });
      tables.refetch();
    }
  };

  return (
    <PublicLayout>
      <p className="hk-kicker mb-2">Order online</p>
      <h1 className="font-display text-4xl sm:text-5xl">Checkout</h1>
      {current.lines.length === 0 ? (
        <Card className="mt-6">
          <p>Your cart is empty.</p>
          <Link href={storefrontMenu(restaurantId)} className="mt-2 inline-block text-sm font-semibold text-[var(--hk-blue)]">Browse the menu</Link>
        </Card>
      ) : (
        <div className="mt-6 grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:mt-8">
          <Card>
            <h2 className="font-display text-xl">Your order</h2>
            <ul className="mt-3 divide-y divide-[var(--hk-line)] text-sm">
              {current.lines.map((l) => (
                <li key={l.menuItemId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
                  <span className="min-w-0 flex-1 basis-28 font-medium [overflow-wrap:anywhere]">{l.name}</span>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-2">
                    <Btn size="sm" variant="secondary" aria-label={`Decrease ${l.name}`} onClick={() => current.setQuantity(l.menuItemId, l.quantity - 1)}>−</Btn>
                    <span className="w-5 text-center tabular-nums">{l.quantity}</span>
                    <Btn size="sm" variant="secondary" aria-label={`Increase ${l.name}`} onClick={() => current.setQuantity(l.menuItemId, l.quantity + 1)}>+</Btn>
                    <span className="min-w-16 text-right font-semibold tabular-nums">{money(l.quantity * l.priceCents)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-[var(--hk-line)] pt-3 font-semibold">
              <span>Subtotal</span>
              <span className="tabular-nums">{money(current.subtotalCents)}</span>
            </div>
            <p className="mt-2 text-xs text-[var(--hk-muted)]">Tax and service charge, if any, are added on the bill.</p>
          </Card>

          <Card>
            <div className="flex flex-col gap-5">
              <h2 className="font-display text-xl">Order details</h2>
              <fieldset className="hk-inset flex gap-2 rounded-xl p-1.5" aria-label="Order type">
                {(["dine_in", "takeaway"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    aria-pressed={orderType === t}
                    className="hk-choice flex-1 rounded-lg px-3 py-2 text-sm font-semibold"
                  >
                    {t === "dine_in" ? "Dine in" : "Takeaway"}
                  </button>
                ))}
              </fieldset>

              {orderType === "dine_in" && (
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium">Table</span>
                  {tables.isLoading && <Loading label="Loading tables…" />}
                  {tables.isError && <ErrorBox message="Could not load tables." onRetry={() => tables.refetch()} />}
                  {tables.data && (
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-5" aria-label="Choose a table">
                      {tables.data.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={tableId === t.id}
                          disabled={!t.selectable}
                          onClick={() => setTableId(t.id)}
                          className="hk-choice min-w-0 rounded-lg px-1 py-2 text-sm font-semibold tabular-nums [overflow-wrap:anywhere] disabled:cursor-not-allowed disabled:opacity-60"
                          title={t.finalized ? "This table bill is finalized" : t.selectable ? undefined : "This table is reserved"}
                        >
                          {t.tableNumber}
                          {!t.selectable && <span className="block text-[10px] font-normal">{t.finalized ? "Finalized" : "Reserved"}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                  {errors.tableId && <span className="text-xs text-[var(--hk-chili)]">{errors.tableId}</span>}
                  {tableId && tables.data && (
                    <span className="text-xs text-[var(--hk-muted)]">
                      Table {tables.data.find((t) => t.id === tableId)?.tableNumber}:{" "}
                      <TableStatusPill status={tables.data.find((t) => t.id === tableId)?.status ?? "available"} />
                    </span>
                  )}
                </div>
              )}

              <Field label="Name" error={errors.customerName}>
                <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={80} autoComplete="name" />
              </Field>
              <Field label="Phone (optional)">
                <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} maxLength={30} autoComplete="tel" />
              </Field>
              <Field label="Notes (optional)">
                <textarea aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} className="hk-control w-full rounded-lg border px-3 py-2 text-sm" />
              </Field>

              {errors.form && <ErrorBox message={errors.form} />}
              <Btn onClick={submit} disabled={place.isPending} className="h-11">
                {place.isPending ? "Placing order…" : `Place order · ${money(current.subtotalCents)}`}
              </Btn>
            </div>
          </Card>
        </div>
      )}
    </PublicLayout>
  );
}

export default Checkout;
