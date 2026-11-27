import { useState } from "react";
import { Link } from "wouter";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, ErrorBox, Loading, StatusBadge } from "../../components/kit";
import { authClient } from "../../lib/auth";
import { errorMessage } from "../../lib/format";
import { useRestaurants, useSelectRestaurant } from "../../queries/restaurants";

export default function RestaurantPicker() {
  const restaurants = useRestaurants();
  const select = useSelectRestaurant();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open(action: () => Promise<unknown>, destination = "/admin") {
    setBusy(true);
    setError("");
    try {
      await action();
      // Reload so no previous restaurant's queries or drafts can be reused.
      window.location.replace(destination);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <AccountCard title="Choose a restaurant" subtitle="Switch between restaurants you belong to.">
      <section className="mt-6">
        <h2 className="font-display text-xl">Use existing restaurant</h2>
        {restaurants.isPending && <Loading label="Loading restaurants…" />}
        {restaurants.isError && <ErrorBox message={errorMessage(restaurants.error)} onRetry={() => restaurants.refetch()} />}
        {restaurants.data?.items.length === 0 && <p className="mt-2 text-sm text-[var(--hk-muted)]">You don't belong to any restaurants yet.</p>}
        <ul className="mt-2 grid gap-2">
          {restaurants.data?.items.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--hk-line)] p-3">
              <div className="min-w-0"><p className="break-words font-semibold">{r.name}</p><StatusBadge>{r.role}</StatusBadge></div>
              <Btn variant="secondary" size="sm" disabled={busy} aria-label={`Open ${r.name}`} onClick={() => open(() => select.mutateAsync({ id: r.id }))}>Open</Btn>
            </li>
          ))}
        </ul>
      </section>
      <div className="mt-6 border-t border-[var(--hk-line)] pt-5 text-sm">
        <Link href="/admin/signup" className={accountLink}>Sign up a new restaurant</Link>
        <p className="mt-1 text-[var(--hk-muted)]">A new restaurant requires a separate owner account.</p>
      </div>
      {error && <div className="mt-4"><ErrorBox message={error} /></div>}
      <div className="mt-5 flex justify-between gap-3 text-sm">
        <Link href="/admin/account" className={accountLink}>My account</Link>
        <button type="button" disabled={busy} className={accountLink} onClick={() => open(async () => {
          const result = await authClient.signOut();
          if (result.error) throw new Error("Could not sign out. Try again.");
        }, "/admin/login")}>Sign out</button>
      </div>
    </AccountCard>
  );
}
