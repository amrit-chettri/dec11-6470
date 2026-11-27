import { AdminLayout } from "../../components/admin-layout";
import { Card, ErrorBox, Loading, money } from "../../components/kit";
import { useOverview } from "../../queries/admin-reports";
import { Link } from "wouter";

function Overview() {
  const q = useOverview();
  const d = q.data;
  return (
    <AdminLayout>
      <h1 className="font-display text-3xl font-bold">Today</h1>
      {q.isLoading && <Loading />}
      {q.isError && <div className="mt-4"><ErrorBox message="Could not load today's numbers." onRetry={() => q.refetch()} /></div>}
      {d && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Gross item sales" value={money(d.grossSalesTodayCents, d.currency)} />
          <Stat label="Orders today" value={String(d.ordersToday)} sub={`${d.dineInToday} dine-in · ${d.takeawayToday} takeaway`} />
          <Stat label="Tables occupied" value={`${d.occupiedTables} / ${d.totalTables}`} />
          <Stat label="Open orders" value={String(d.openOrders)} sub="pending or preparing" />
        </div>
      )}
      <div className="mt-8 flex gap-3">
        <Link href="/admin/tables" className="rounded-lg bg-[var(--hk-saffron)] px-4 py-2 text-sm font-semibold text-white">Tables & Bills</Link>
        <Link href="/admin/orders" className="rounded-lg border border-[var(--hk-line)] bg-white px-4 py-2 text-sm font-semibold">Orders</Link>
      </div>
    </AdminLayout>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <p className="text-sm text-[var(--hk-muted)]">{label}</p>
      <p className="font-display mt-2 text-3xl font-bold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-[var(--hk-muted)]">{sub}</p>}
    </Card>
  );
}

export default Overview;
