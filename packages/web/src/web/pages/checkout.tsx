import { useState } from "react";
import { useLocation, Link } from "wouter";
import { PublicLayout } from "../components/public-layout";
import { Btn, Card, ErrorBox, Field, Input, Loading, money, TableStatusPill } from "../components/kit";
import { cart, useCart } from "../lib/cart";
import { useCheckoutTables, usePlaceOrder } from "../queries/public";
import { errorMessage } from "../lib/format";

function Checkout() {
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
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      const result = await place.mutateAsync({
        orderType,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        notes: notes.trim(),
        tableId: orderType === "dine_in" ? Number(tableId) : null,
        items: current.lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, specialInstructions: "" })),
      });
      cart.clear();
      navigate(`/order/${result.orderId}?table=${result.tableNumber ?? ""}&total=${result.subtotalCents}`);
    } catch (e) {
      setErrors({ form: errorMessage(e) });
      tables.refetch();
    }
  };

  return (
    <PublicLayout>
      <h1 className="font-display text-4xl font-bold">Checkout</h1>
      {current.lines.length === 0 ? (
        <Card className="mt-6">
          <p>Your cart is empty.</p>
          <Link href="/menu" className="mt-2 inline-block text-sm font-semibold text-[var(--hk-saffron)]">Browse the menu</Link>
        </Card>
      ) : (
        <div className="mt-8 grid gap-6 md:grid-cols-[1fr_1fr]">
          <Card>
            <h2 className="font-display text-xl">Your order</h2>
            <ul className="mt-3 divide-y divide-[var(--hk-line)] text-sm">
              {current.lines.map((l) => (
                <li key={l.menuItemId} className="flex items-center justify-between py-2">
                  <span>{l.name}</span>
                  <span className="flex items-center gap-3">
                    <Btn size="sm" variant="secondary" aria-label={`Decrease ${l.name}`} onClick={() => cart.setQuantity(l.menuItemId, l.quantity - 1)}>−</Btn>
                    <span className="w-5 text-center tabular-nums">{l.quantity}</span>
                    <Btn size="sm" variant="secondary" aria-label={`Increase ${l.name}`} onClick={() => cart.setQuantity(l.menuItemId, l.quantity + 1)}>+</Btn>
                    <span className="w-24 text-right tabular-nums">{money(l.quantity * l.priceCents)}</span>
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
              <fieldset className="flex gap-2" aria-label="Order type">
                {(["dine_in", "takeaway"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    aria-pressed={orderType === t}
                    className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold ${orderType === t ? "border-[var(--hk-saffron)] bg-[#f8ebd9]" : "border-[var(--hk-line)] bg-white"}`}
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
                          className={`rounded-lg border px-2 py-2 text-sm font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-40 ${tableId === t.id ? "border-[var(--hk-saffron)] bg-[#f8ebd9]" : "border-[var(--hk-line)] bg-white"}`}
                          title={t.selectable ? undefined : "This table is reserved"}
                        >
                          {t.tableNumber}
                          {!t.selectable && <span className="block text-[10px] font-normal">Reserved</span>}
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
                <textarea aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} className="w-full rounded-lg border border-[var(--hk-line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--hk-saffron)]" />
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
