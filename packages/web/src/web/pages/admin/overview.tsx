import { ArrowRight, ClipboardList, DollarSign, ListTodo, Table2, type LucideIcon } from "lucide-react";
import { AdminLayout } from "../../components/admin-layout";
import { Card, ErrorBox, Loading, money } from "../../components/kit";
import { useOverview } from "../../queries/admin-reports";
import { Link } from "wouter";

function Overview() {
  const q = useOverview();
  const d = q.data;
  return (
    <AdminLayout>
      <p className="hk-kicker mb-2">Staff dashboard</p>
      <h1 className="font-display text-4xl sm:text-5xl">Today</h1>
      {q.isLoading && <Loading />}
      {q.isError && <div className="mt-4"><ErrorBox message="Could not load today's numbers." onRetry={() => q.refetch()} /></div>}
      {d && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat icon={DollarSign} label="Gross item sales" value={money(d.grossSalesTodayCents, d.currency)} />
          <Stat icon={ClipboardList} label="Orders today" value={String(d.ordersToday)} sub={`${d.dineInToday} dine-in · ${d.takeawayToday} takeaway`} />
          <Stat icon={Table2} label="Tables occupied" value={`${d.occupiedTables} / ${d.totalTables}`} />
          <Stat icon={ListTodo} label="Open orders" value={String(d.openOrders)} sub="pending or preparing" />
        </div>
      )}
      <div className="mt-7 flex flex-wrap gap-3">
        <Link href="/admin/tables" className="hk-action inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold">Tables & Bills <ArrowRight size={15} aria-hidden="true" /></Link>
        <Link href="/admin/orders" className="hk-secondary rounded-lg px-4 py-2.5 text-sm font-semibold">Orders</Link>
      </div>
    </AdminLayout>
  );
}

function Stat({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon: LucideIcon }) {
  return (
    <Card>
      <span className="hk-inset grid size-9 place-items-center rounded-lg text-[var(--hk-blue)]"><Icon size={17} aria-hidden="true" /></span>
      <p className="mt-3 text-sm font-medium text-[var(--hk-muted)]">{label}</p>
      <p className="font-display mt-1 text-3xl font-bold tabular-nums [overflow-wrap:anywhere]">{value}</p>
      {sub && <p className="mt-1 text-xs text-[var(--hk-muted)]">{sub}</p>}
    </Card>
  );
}

export default Overview;
