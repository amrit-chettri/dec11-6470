import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { authClient } from "../lib/auth";
import { Btn } from "./kit";
import { useCurrentRestaurant } from "../queries/restaurants";
import { cn } from "../lib/utils";

const NAV = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/tables", label: "Tables & Bills" },
  { href: "/admin/menu", label: "Menu" },
  { href: "/admin/reports", label: "Sales reports" },
  { href: "/admin/admins", label: "Admins" },
  { href: "/admin/settings", label: "Settings" },
];

/** Guards every /admin page. The server enforces the role too; this only avoids a flash of content. */
export function AdminLayout({ children }: { children: ReactNode }) {
  const { data } = authClient.useSession();
  const { data: restaurant } = useCurrentRestaurant();
  const [location] = useLocation();

  return (
    <div className="min-h-screen md:flex">
      <aside className="no-print border-b border-[var(--hk-line)] bg-white md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-5 py-4 md:block md:py-6">
          <Link href="/admin" className="font-display text-lg font-bold">{restaurant?.name ?? "Staff dashboard"}</Link>
          <Link href="/admin/restaurants" className="text-xs font-semibold text-[var(--hk-chili)] underline underline-offset-4 md:mt-1 md:block">Switch restaurant</Link>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
          {NAV.map((n) => {
            const active = n.exact ? location === n.href : location.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium",
                  active ? "bg-[#f8ebd9] text-[var(--hk-ink)]" : "text-[var(--hk-muted)] hover:bg-[#f5efe4]",
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 md:mt-auto md:block md:py-4">
          <p className="truncate text-xs text-[var(--hk-muted)]">{data?.user.name}</p>
          <Link href="/admin/account" className="text-xs font-semibold text-[var(--hk-chili)] underline underline-offset-4 md:mt-2 md:block">My account</Link>
          {restaurant?.role === "owner" && <Link href="/admin/billing" className="text-xs font-semibold text-[var(--hk-chili)] underline underline-offset-4 md:mt-2 md:block">Billing</Link>}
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
      <main className="min-w-0 flex-1 p-5 md:p-8">{children}</main>
    </div>
  );
}
