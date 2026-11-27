import { PublicLayout } from "../components/public-layout";
import { Btn, Empty, ErrorBox, Loading, money } from "../components/kit";
import { cart, useCart } from "../lib/cart";
import { useMenu } from "../queries/public";
import { Link } from "wouter";

function Menu() {
  const menu = useMenu();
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
      <h1 className="font-display text-4xl font-bold">Menu</h1>
      {menu.isLoading && <Loading />}
      {menu.isError && <ErrorBox message="Could not load the menu." onRetry={() => menu.refetch()} />}
      {menu.data && menu.data.length === 0 && <Empty title="The menu is empty" />}
      <div className="mt-8 space-y-10">
        {[...groups.entries()].map(([category, items]) => (
          <section key={category}>
            <h2 className="font-display border-b border-[var(--hk-line)] pb-2 text-2xl">{category}</h2>
            <ul className="mt-2 divide-y divide-[var(--hk-line)]">
              {items.map((item) => {
                const qty = qtyOf(item.id);
                return (
                  <li key={item.id} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <p className="font-semibold">{item.name}</p>
                      {item.description && <p className="text-sm text-[var(--hk-muted)]">{item.description}</p>}
                      {!item.isAvailable && <p className="text-xs font-semibold text-[var(--hk-chili)]">Sold out</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-4">
                      <span className="tabular-nums font-semibold">{money(item.priceCents)}</span>
                      {item.isAvailable && (qty === 0 ? (
                        <Btn size="sm" variant="secondary" onClick={() => cart.add({ menuItemId: item.id, name: item.name, priceCents: item.priceCents })}>
                          Add
                        </Btn>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Btn size="sm" variant="secondary" aria-label={`Remove one ${item.name}`} onClick={() => cart.setQuantity(item.id, qty - 1)}>−</Btn>
                          <span className="w-6 text-center tabular-nums">{qty}</span>
                          <Btn size="sm" variant="secondary" aria-label={`Add one ${item.name}`} onClick={() => cart.setQuantity(item.id, qty + 1)}>+</Btn>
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
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--hk-line)] bg-white/95 p-4 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between">
            <p className="text-sm">{current.count} item{current.count > 1 ? "s" : ""} · <span className="tabular-nums font-semibold">{money(current.subtotalCents)}</span></p>
            <Link href="/checkout" className="rounded-full bg-[var(--hk-saffron)] px-5 py-2.5 text-sm font-semibold text-white">Checkout</Link>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}

export default Menu;
