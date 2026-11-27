import { useEffect, type ReactNode } from "react";
import { Link } from "wouter";
import { useMenu, useRestaurant } from "../queries/public";
import { cart as cart_, useCart } from "../lib/cart";
import { money } from "./kit";

export function PublicLayout({ children }: { children: ReactNode }) {
  const restaurant = useRestaurant();
  const cart = useCart();
  const menu = useMenu();
  // Keep the cart priced at the live menu, so the total always matches what the server charges.
  useEffect(() => {
    if (menu.data) cart_.sync(menu.data);
  }, [menu.data]);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-[var(--hk-line)] bg-[var(--hk-paper)]/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link href="/" className="font-display text-xl font-bold">
            {restaurant.data?.name ?? "Restaurant"}
          </Link>
          <nav className="flex items-center gap-5 text-sm font-medium">
            <Link href="/menu" className="hover:text-[var(--hk-saffron)]">Menu</Link>
            <Link href="/checkout" className="rounded-full bg-[var(--hk-ink)] px-4 py-2 text-white hover:bg-[#44302a]">
              Cart{cart.count > 0 ? ` · ${cart.count}` : ""}
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-10">{children}</main>
      <footer className="mx-auto flex max-w-5xl flex-wrap items-end justify-between gap-4 px-5 pb-10 text-sm text-[var(--hk-muted)]">
        <div>
          {restaurant.data?.address && <p>{restaurant.data.address}</p>}
          {restaurant.data?.phone && <p>{restaurant.data.phone}</p>}
          {cart.count > 0 && (
            <p className="mt-2 text-[var(--hk-ink)]">Cart total {money(cart.subtotalCents)}</p>
          )}
        </div>
        <Link href="/admin/login" className="text-xs hover:text-[var(--hk-ink)]">Staff sign in</Link>
      </footer>
    </div>
  );
}
