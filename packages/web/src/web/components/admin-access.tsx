import { useLayoutEffect, useState, type ReactNode } from "react";
import { Link, Redirect } from "wouter";
import { pinDashboardRestaurant } from "../lib/api";
import { authClient, isAdmin } from "../lib/auth";
import { errorMessage } from "../lib/format";
import { useCurrentRestaurant } from "../queries/restaurants";
import { Card, ErrorBox, Loading } from "./kit";

export const accountLink = "font-semibold text-[var(--hk-chili)] underline underline-offset-4";

export function AccountCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--hk-paper)] p-5 sm:p-8">
      <div className="w-full max-w-lg">
        <Link href="/" className="mb-4 inline-block text-sm font-medium text-[var(--hk-muted)]">← Back to menu site</Link>
        <Card className="sm:p-8">
          <h1 className="font-display text-3xl font-bold">{title}</h1>
          <p className="mt-2 text-sm text-[var(--hk-muted)]">{subtitle}</p>
          {children}
        </Card>
      </div>
    </div>
  );
}

function SelectedRestaurant({ children, allowLocked }: { children: ReactNode; allowLocked: boolean }) {
  const current = useCurrentRestaurant();
  const id = current.data?.id;
  const [readyId, setReadyId] = useState<number>();
  useLayoutEffect(() => {
    if (id !== undefined && pinDashboardRestaurant(id)) setReadyId(id);
  }, [id]);
  if (current.isPending) return <Loading label="Loading restaurant…" />;
  if (current.isError) {
    if (current.error.code === "UNAUTHORIZED") return <Redirect to="/admin/login" />;
    return <ErrorBox message={errorMessage(current.error)} onRetry={() => current.refetch()} />;
  }
  if (!current.data) return <Redirect to="/admin/restaurants" />;
  if (readyId !== id) {
    return (
      <AccountCard title="Restaurant changed" subtitle="Your restaurant was switched in another tab. Choose which restaurant to open here.">
        <Link href="/admin/restaurants" className={`mt-5 inline-block text-sm ${accountLink}`}>Choose a restaurant</Link>
      </AccountCard>
    );
  }
  if (!allowLocked && current.data.access !== "active" && current.data.access !== "grandfathered") return <Redirect to="/admin/billing" />;
  return children;
}

export function AdminAccess({ children, requireRestaurant = false, allowLocked = false }: { children: ReactNode; requireRestaurant?: boolean; allowLocked?: boolean }) {
  const { data, isPending } = authClient.useSession();
  if (isPending) return <Loading label="Checking access…" />;
  if (!isAdmin(data?.user)) return <Redirect to="/admin/login" />;
  return requireRestaurant ? <SelectedRestaurant allowLocked={allowLocked}>{children}</SelectedRestaurant> : children;
}
