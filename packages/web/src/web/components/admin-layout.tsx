import { storefrontMenu } from "../lib/storefront";
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { authClient } from "../lib/auth";
import { Btn } from "./kit";
import { MenuQr } from "./menu-qr";
import { useCurrentRestaurant } from "../queries/restaurants";
import { ChartNoAxesColumn, ClipboardList, LayoutDashboard, Mountain, QrCode, Settings, Table2, Users, UtensilsCrossed } from "lucide-react";

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/orders", label: "Orders", icon: ClipboardList },
  { href: "/admin/tables", label: "Tables & Bills", icon: Table2 },
  { href: "/admin/menu", label: "Menu", icon: UtensilsCrossed },
  { href: "/admin/reports", label: "Sales reports", icon: ChartNoAxesColumn },
  { href: "/admin/payment-qr", label: "Add payment QR", icon: QrCode, ownerOnly: true },
  { href: "/admin/admins", label: "Admins", icon: Users },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

/** Guards every /admin page. The server enforces the role too; this only avoids a flash of content. */
export function AdminLayout({ children }: { children: ReactNode }) {
  const { data } = authClient.useSession();
  const { data: restaurant } = useCurrentRestaurant();
  const [location] = useLocation();

  return (
    <div className="min-h-screen md:flex md:items-start md:gap-6 md:p-4 xl:gap-8 xl:p-6 print:block print:p-0">
      <aside className="hk-raised no-print md:sticky md:top-4 md:flex md:max-h-[calc(100dvh-2rem)] md:min-h-[min(36rem,calc(100dvh-2rem))] md:w-56 md:shrink-0 md:flex-col md:overflow-auto md:rounded-2xl xl:top-6 xl:max-h-[calc(100dvh-3rem)] xl:w-60">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 md:block md:px-4 md:pt-5">
          <Link href="/admin" className="flex min-w-0 items-center gap-2.5 rounded-lg">
            <span className="hk-inset grid size-9 shrink-0 place-items-center rounded-xl text-[var(--hk-blue)]"><Mountain size={18} aria-hidden="true" /></span>
            <span className="min-w-0"><span className="hk-kicker block">Staff</span><span className="font-display block truncate leading-tight">{restaurant?.name ?? "Staff dashboard"}</span></span>
          </Link>
          <Link href="/admin/restaurants" className="text-xs font-semibold text-[var(--hk-blue)] hover:underline md:mt-3 md:inline-block">Switch restaurant</Link>
        </div>
        <nav aria-label="Staff workspace" className="mx-3 flex shrink-0 gap-1 overflow-x-auto rounded-xl px-1 py-1.5 md:flex-col">
          {NAV.filter((n) => !n.ownerOnly || restaurant?.role === "owner").map((n) => {
            const active = n.exact ? location === n.href : location.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className="hk-nav-link inline-flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium"
              >
                <n.icon size={17} aria-hidden="true" />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mx-4 mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hk-line)] py-2 md:mt-auto md:block md:py-4">
          <p className="truncate text-xs text-[var(--hk-muted)]">{data?.user.name}</p>
          {restaurant && <Link href={storefrontMenu(restaurant.id)} className="text-xs font-semibold text-[var(--hk-blue)] hover:underline md:mt-2 md:block">Customer menu</Link>}
          {restaurant?.role === "owner" && <MenuQr key={restaurant.id} restaurantId={restaurant.id} restaurantName={restaurant.name} />}
          <Link href="/admin/account" className="text-xs font-semibold text-[var(--hk-blue)] hover:underline md:mt-2 md:block">My account</Link>
          {restaurant?.role === "owner" && <Link href="/admin/billing" className="text-xs font-semibold text-[var(--hk-blue)] hover:underline md:mt-2 md:block">Billing</Link>}
          <Btn
            variant="ghost"
            size="sm"
            className="px-0 md:mt-2"
            onClick={async () => {
              await authClient.signOut();
              window.location.assign("/admin/login");
            }}
          >
            Sign out
          </Btn>
        </div>
      </aside>
      <main className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 p-4 sm:p-6 md:px-0 md:pt-4 md:pr-2 xl:pr-4 print:p-0">{children}</main>
    </div>
  );
}
