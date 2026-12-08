import { ArrowRight, ReceiptText, Utensils } from "lucide-react";
import { useStorefrontId, storefrontCheckout, storefrontOrder } from "../lib/storefront";
import { PublicLayout } from "../components/public-layout";
import { Btn, Empty, ErrorBox, Loading, money } from "../components/kit";
import { readTableReceipt } from "../lib/table-receipt";
import { useCart } from "../lib/cart";
import { useMenu } from "../queries/public";
import { Link } from "wouter";

function Menu() {
  const restaurantId = useStorefrontId();
  const menu = useMenu();
  const receipt = readTableReceipt(restaurantId);
  const current = useCart();
  const qtyOf = (id: number) => current.lines.find((l) => l.menuItemId === id)?.quantity ?? 0;

  const groups = new Map<string, NonNullable<typeof menu.data>>();
  for (const item of menu.data ?? []) {
    const list = groups.get(item.category) ?? [];
    list.push(item);
    groups.set(item.category, list);
  }

  return (
    <PublicLayout>
      <p className="hk-kicker mb-2">Order online</p>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-4xl sm:text-5xl">Menu</h1>
        {receipt && <Link href={storefrontOrder(receipt.orderId, restaurantId)} className="hk-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
          <ReceiptText size={17} aria-hidden="true" /> Return to table bill
        </Link>}
      </div>
      {menu.isLoading && <Loading />}
      {menu.isError && <ErrorBox message="Could not load the menu." onRetry={() => menu.refetch()} />}
      {menu.data && menu.data.length === 0 && <Empty title="The menu is empty" />}
      <div className="mt-6 space-y-5 sm:mt-8">
        {[...groups.entries()].map(([category, items]) => (
          <section key={category} className="hk-raised overflow-hidden rounded-2xl">
            <h2 className="font-display flex items-center gap-3 border-b border-[var(--hk-line)] bg-[var(--hk-tint)]/75 px-4 py-3 text-xl sm:px-6 sm:text-2xl"><span className="hk-inset grid size-8 shrink-0 place-items-center rounded-lg text-[var(--hk-blue)]"><Utensils size={15} aria-hidden="true" /></span>{category}</h2>
            <ul className="divide-y divide-[var(--hk-line)] px-4 sm:px-6">
              {items.map((item) => {
                const qty = qtyOf(item.id);
                return (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
                    <div className="min-w-0 flex-1 basis-32 [overflow-wrap:anywhere]">
                      <p className="font-semibold">{item.name}</p>
                      {item.description && <p className="mt-1 text-sm leading-relaxed text-[var(--hk-muted)]">{item.description}</p>}
                      {!item.isAvailable && <p className="text-xs font-semibold text-[var(--hk-chili)]">Sold out</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-4">
                      <span className="tabular-nums font-semibold">{money(item.priceCents)}</span>
                      {item.isAvailable && (qty === 0 ? (
                        <Btn size="sm" variant="secondary" onClick={() => current.add({ menuItemId: item.id, name: item.name, priceCents: item.priceCents })}>
                          Add
                        </Btn>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Btn size="sm" variant="secondary" aria-label={`Remove one ${item.name}`} onClick={() => current.setQuantity(item.id, qty - 1)}>−</Btn>
                          <span className="w-6 text-center tabular-nums">{qty}</span>
                          <Btn size="sm" variant="secondary" aria-label={`Add one ${item.name}`} onClick={() => current.setQuantity(item.id, qty + 1)}>+</Btn>
                        </div>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {current.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--hk-line)] bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_#365c8c16] backdrop-blur sm:px-8">
          <div className="mx-auto flex max-w-[68rem] flex-wrap items-center justify-between gap-2">
            <p className="text-sm">{current.count} item{current.count > 1 ? "s" : ""} · <span className="tabular-nums font-semibold">{money(current.subtotalCents)}</span></p>
            <Link href={storefrontCheckout(restaurantId)} className="hk-action inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold">Checkout <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}

export default Menu;
