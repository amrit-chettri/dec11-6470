import { useState } from "react";
import { Link } from "wouter";
import { QrCode } from "lucide-react";
import { useCurrentRestaurant } from "../../queries/restaurants";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, ErrorBox, Loading, money, Select } from "../../components/kit";
import { useSales } from "../../queries/admin-reports";
import { errorMessage } from "../../lib/format";

function Reports() {
  const [days, setDays] = useState(1);
  const q = useSales(days);
  const { data: restaurant } = useCurrentRestaurant();
  const d = q.data;
  const maxDay = Math.max(1, ...(d?.days.map((x) => x.grossCents) ?? [1]));

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Sales reports</h1>
          <p className="text-sm text-[var(--hk-muted)]">Nepal time · Gross item sales before discounts and tax, not payments received. Cancelled orders excluded.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-48">
            <option value={1}>Today’s collection</option>
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </Select>
          <Btn variant="secondary" onClick={() => q.refetch()} disabled={q.isFetching}>Refresh</Btn>
        </div>
      </div>
      {q.isLoading && <Loading />}
      {q.isError && <div className="mt-6"><ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} /></div>}
      {d && (
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <Card>
            <p className="text-sm text-[var(--hk-muted)]">Total gross · {d.totalOrders} orders</p>
            <p className="font-display mt-1 text-3xl font-bold tabular-nums">{money(d.totalGrossCents, d.currency)}</p>
            <ul className="mt-6 space-y-2">
              {d.days.map((x) => (
                <li key={x.date} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <span className="tabular-nums text-[var(--hk-muted)]">{x.date}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-[var(--hk-selected)]">
                    <span className="block h-full rounded-full bg-[var(--hk-blue)]" style={{ width: `${(x.grossCents / maxDay) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums">{money(x.grossCents, d.currency)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="font-display text-xl">Top items</h2>
            {d.topItems.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--hk-muted)]">No sales in this period.</p>
            ) : (
              <ol className="mt-3 divide-y divide-[var(--hk-line)] text-sm">
                {d.topItems.map((t, i) => (
                  <li key={t.name} className="flex items-center justify-between py-2">
                    <span><span className="mr-2 text-[var(--hk-muted)] tabular-nums">{i + 1}.</span>{t.name}</span>
                    <span className="tabular-nums">{t.quantity} sold · {money(t.grossCents, d.currency)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}
      {restaurant?.role === "owner" && (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl">Dine-in payments</h2>
            <p className="mt-1 text-sm text-[var(--hk-muted)]">Show your restaurant’s payment QR after a guest finalizes their table bill.</p>
          </div>
          <Link href="/admin/payment-qr" className="hk-secondary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"><QrCode size={16} aria-hidden="true" /> Add payment QR</Link>
        </Card>
      )}
    </AdminLayout>
  );
}

export default Reports;
