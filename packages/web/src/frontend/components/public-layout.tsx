import { storefrontCheckout, storefrontMenu, useStorefrontId } from "../lib/storefront";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Mountain, ShoppingBag } from "lucide-react";
import { useMenu, useRestaurant } from "../queries/public";
import { useCart } from "../lib/cart";
import { ErrorBox, Loading, money } from "./kit";

export function PublicLayout({ children }: { children: ReactNode }) {
  const restaurantId = useStorefrontId();
  const restaurant = useRestaurant();
  const cart = useCart();
  const menu = useMenu();
  const [location] = useLocation();
  const menuPath = storefrontMenu(restaurantId);
  const checkoutPath = storefrontCheckout(restaurantId);
  // Keep the cart priced at the live menu, so the total always matches what the server charges.
  const sync = cart.sync;
  useEffect(() => {
    if (menu.data && !menu.isError) sync(menu.data);
  }, [menu.data, menu.isError, sync]);
  if (restaurantId !== undefined && restaurantId !== 0 && restaurant.isPending) return <Loading label="Loading restaurant…" />;
  if (restaurantId === 0 || (restaurantId !== undefined && restaurant.isError)) return <main className="mx-auto max-w-xl px-5 py-12"><ErrorBox message="This restaurant’s customer site is unavailable." onRetry={() => restaurant.refetch()} /></main>;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-[var(--hk-line)] bg-white/90 shadow-[0_4px_18px_#365c8c0b] backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link href={restaurantId === undefined ? "/" : menuPath} className="flex min-w-0 items-center gap-2.5 rounded-lg sm:gap-3">
            <span className="hk-inset grid size-9 shrink-0 place-items-center rounded-xl text-[var(--hk-blue)] sm:size-10"><Mountain size={20} aria-hidden="true" /></span>
            <span className="font-display line-clamp-2 text-sm leading-tight [overflow-wrap:anywhere] sm:text-lg">{restaurant.data?.name ?? "Restaurant"}</span>
          </Link>
          <nav aria-label="Storefront" className="flex shrink-0 items-center gap-2 text-sm font-semibold sm:gap-3">
            <Link href={menuPath} aria-current={location === menuPath ? "page" : undefined} className="hk-nav-link rounded-lg px-3 py-2.5">Menu</Link>
            <Link href={checkoutPath} aria-current={location === checkoutPath ? "page" : undefined} className="hk-secondary hk-cart-link inline-flex items-center gap-1.5 rounded-lg px-3 py-2 sm:px-4">
              <ShoppingBag size={15} aria-hidden="true" /> Cart{cart.count > 0 ? ` · ${cart.count}` : ""}
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-8 sm:py-10">{children}</main>
      <footer className={`mx-auto flex w-full max-w-6xl flex-wrap items-end justify-between gap-4 border-t border-[var(--hk-line)] px-4 pt-5 text-sm text-[var(--hk-muted)] sm:px-8 ${cart.count > 0 && location === menuPath ? "pb-28" : "pb-7"}`}>
        <div>
          {restaurant.data?.address && <p>{restaurant.data.address}</p>}
          {restaurant.data?.phone && <p>{restaurant.data.phone}</p>}
          {cart.count > 0 && (
            <p className="mt-2 text-[var(--hk-ink)]">Cart total {money(cart.subtotalCents)}</p>
          )}
        </div>
        <Link href="/admin/login" className="rounded-sm text-sm font-semibold text-[var(--hk-blue)] hover:underline">Staff sign in</Link>
      </footer>
    </div>
  );
}
