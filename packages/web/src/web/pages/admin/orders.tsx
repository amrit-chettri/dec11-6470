import { useState } from "react";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, Empty, ErrorBox, Loading, money, Select, StatusBadge } from "../../components/kit";
import { useAdminOrders, useOrderSummary } from "../../queries/admin-orders";
import { useUpdateOrderStatus } from "../../queries/admin-tables";
import { dateTime, errorMessage } from "../../lib/format";

type Status = "pending" | "preparing" | "served" | "completed" | "cancelled";
const NEXT: Record<Status, Status[]> = {
  pending: ["preparing", "cancelled"],
  preparing: ["served", "cancelled"],
  served: ["completed"],
  completed: [],
  cancelled: [],
};

const ACTION_LABEL: Record<Status, string> = {
  pending: "Pending",
  preparing: "Start preparing",
  served: "Mark served",
  completed: "Complete",
  cancelled: "Cancel",
};

function NextActions({ options, disabled, onMove }: { options: Status[]; disabled: boolean; onMove: (s: Status) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((n) => (
        <Btn key={n} size="sm" variant={n === "cancelled" ? "danger" : "secondary"} disabled={disabled} onClick={() => onMove(n)}>
          {ACTION_LABEL[n]}
        </Btn>
      ))}
    </div>
  );
}

function Orders() {
  const [status, setStatus] = useState<Status | "">("");
  const [orderType, setOrderType] = useState<"dine_in" | "takeaway" | "">("");
  const [period, setPeriod] = useState<number | "">(1);
  const filter = {
    status: status || undefined,
    orderType: orderType || undefined,
  };
  const q = useAdminOrders(filter);
  const totals = useOrderSummary({ ...filter, sinceDays: period || undefined });
  const update = useUpdateOrderStatus();

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Orders</h1>
          <p className="text-sm text-[var(--hk-muted)]">Refreshes every 5 seconds.</p>
        </div>
        <div className="flex gap-3">
          <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as Status | "")} className="w-40">
            <option value="">All statuses</option>
            {(Object.keys(NEXT) as Status[]).map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
          <Select aria-label="Filter by type" value={orderType} onChange={(e) => setOrderType(e.target.value as "dine_in" | "takeaway" | "")} className="w-40">
            <option value="">All types</option>
            <option value="dine_in">Dine in</option>
            <option value="takeaway">Takeaway</option>
          </Select>
        </div>
      </div>

      <section className="mt-6" aria-labelledby="totals-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="totals-heading" className="font-display text-xl font-bold">Cash totals</h2>
          <Select aria-label="Totals period" value={period} onChange={(e) => setPeriod(e.target.value ? Number(e.target.value) : "")} className="w-44">
            <option value={1}>Today</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value="">All time</option>
          </Select>
        </div>
        {totals.isError && <div className="mt-3"><ErrorBox message="Could not load totals." onRetry={() => totals.refetch()} /></div>}
        {totals.data && (
          <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_1.6fr]">
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
              <Card>
                <p className="text-sm text-[var(--hk-muted)]">Grand total</p>
                <p className="font-display mt-1 text-3xl font-bold tabular-nums">{money(totals.data.grandTotalCents, totals.data.currency)}</p>
                <p className="mt-1 text-xs text-[var(--hk-muted)]">Item sales before discounts and tax. Cancelled excluded.</p>
              </Card>
              <Card>
                <p className="text-sm text-[var(--hk-muted)]">Orders</p>
                <p className="font-display mt-1 text-3xl font-bold tabular-nums">{totals.data.orderCount}</p>
              </Card>
              <Card>
                <p className="text-sm text-[var(--hk-muted)]">Items sold</p>
                <p className="font-display mt-1 text-3xl font-bold tabular-nums">{totals.data.itemCount}</p>
              </Card>
            </div>
            <Card className="overflow-x-auto p-0">
              {totals.data.items.length === 0 ? (
                <p className="p-5 text-sm text-[var(--hk-muted)]">No item sales in this period.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-[#faf5ec] text-left text-xs uppercase tracking-wide text-[var(--hk-muted)]">
                    <tr>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3 text-right">Qty</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hk-line)]">
                    {totals.data.items.map((i) => (
                      <tr key={i.name}>
                        <td className="px-4 py-2.5">{i.name}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{i.quantity}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{money(i.totalCents, totals.data.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        )}
      </section>

      {update.isError && <div className="mt-4"><ErrorBox message={errorMessage(update.error)} /></div>}
      {q.isLoading && <Loading />}
      {q.isError && <div className="mt-4"><ErrorBox message="Could not load orders." onRetry={() => q.refetch()} /></div>}
      {q.data && q.data.orders.length === 0 && <div className="mt-6"><Empty title="No orders match" /></div>}
      <h2 className="font-display mt-10 text-xl font-bold">All orders</h2>

      {q.data && q.data.orders.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-[var(--hk-line)] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#faf5ec] text-left text-xs uppercase tracking-wide text-[var(--hk-muted)]">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3 text-right">Subtotal</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hk-line)]">
              {q.data.orders.map((o) => {
                const s = o.status as Status;
                return (
                  <tr key={o.id} className="align-top">
                    <td className="px-4 py-3 font-semibold tabular-nums">#{o.id}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{dateTime(o.createdAt)}</td>
                    <td className="px-4 py-3">{o.orderType === "dine_in" ? `Table ${o.tableNumber ?? "?"}` : "Takeaway"}</td>
                    <td className="px-4 py-3">{o.customerName}</td>
                    <td className="px-4 py-3">
                      <ul>{o.items.map((i) => <li key={i.id}>{i.quantity} × {i.itemNameSnapshot}</li>)}</ul>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(o.subtotalCents, q.data.currency)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-2">
                        <StatusBadge tone={s === "cancelled" ? "bad" : s === "completed" ? "good" : "warn"}>{s}</StatusBadge>
                        <NextActions
                          options={NEXT[s]}
                          disabled={update.isPending}
                          onMove={(n) => update.mutate({ orderId: o.id, status: n })}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminLayout>
  );
}

export default Orders;
