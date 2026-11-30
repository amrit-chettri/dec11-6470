import { useState } from "react";
import { Link, useParams } from "wouter";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, ErrorBox, Input, Loading, Modal, money, StatusBadge, TableStatusPill, type TableStatusKey } from "../../components/kit";
import { useAdminTable, useCloseSession, useSetDiscount, useSetTableStatus, useUpdateOrderStatus } from "../../queries/admin-tables";
import { dateTime, errorMessage, timeOnly } from "../../lib/format";

type OrderStatus = "pending" | "preparing" | "served" | "completed" | "cancelled";
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ["preparing", "cancelled"],
  preparing: ["served", "cancelled"],
  served: ["completed"],
  completed: [],
  cancelled: [],
};

function TableDetail() {
  const { id } = useParams<{ id: string }>();
  const tableId = Number(id);
  const q = useAdminTable(tableId);
  const closeSession = useCloseSession();
  const setDiscount = useSetDiscount();
  const setStatus = useSetTableStatus();
  const updateOrder = useUpdateOrderStatus();
  const [confirmClose, setConfirmClose] = useState(false);
  const [discountInput, setDiscountInput] = useState("");

  if (q.isLoading) return <AdminLayout><Loading /></AdminLayout>;
  if (q.isError || !q.data) {
    return (
      <AdminLayout>
        <ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        <Link href="/admin/tables" className="mt-4 inline-block text-sm font-semibold">Back to tables</Link>
      </AdminLayout>
    );
  }

  const { table, sessions, current } = q.data;
  const status: TableStatusKey = current ? "occupied" : (table.status as TableStatusKey);
  const pastSessions = sessions.filter((x) => x.sessionStatus === "closed");
  const mutationError = [closeSession, setDiscount, setStatus, updateOrder].find((m) => m.isError);

  return (
    <AdminLayout>
      <Link href="/admin/tables" className="text-sm font-semibold text-[var(--hk-muted)] hover:text-[var(--hk-ink)]">← All tables</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <h1 className="font-display text-4xl font-bold tabular-nums">Table {table.tableNumber}</h1>
          {table.archivedAt ? <StatusBadge>Removed</StatusBadge> : <TableStatusPill status={status} />}
        </div>
        {current && (
          <div className="flex gap-2">
            <Link href={`/admin/bills/${current.session.id}`} className="hk-secondary inline-flex h-10 items-center rounded-lg px-4 text-sm font-semibold">View bill</Link>
            <Btn variant="danger" onClick={() => setConfirmClose(true)}>Close session</Btn>
          </div>
        )}
        {!table.archivedAt && !current && (table.status === "available" || table.status === "reserved") && (
          <Btn variant="secondary" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: table.id, status: table.status === "reserved" ? "available" : "reserved" })}>
            Mark as {table.status === "reserved" ? "available" : "reserved"}
          </Btn>
        )}
      </div>

      {mutationError && <div className="mt-4"><ErrorBox message={errorMessage(mutationError.error)} /></div>}

      {!current && (
        <Card className="mt-6">
          <p className="font-display text-xl">No active session</p>
          <p className="mt-1 text-sm text-[var(--hk-muted)]">
            The next dine-in order for this table opens session #{(sessions[0]?.sessionNumber ?? 0) + 1}.
          </p>
        </Card>
      )}

      {current && (
        <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            <Card>
              <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <Info label="Session" value={`#${current.session.sessionNumber}`} />
                <Info label="Opened" value={dateTime(current.session.startedAt)} />
                <Info label="Orders" value={String(current.bill.orderCount)} />
                <Info label="Items" value={String(current.bill.itemCount)} />
              </div>
            </Card>

            <section aria-label="Orders">
              <h2 className="font-display mb-3 text-xl">Orders</h2>
              {current.orders.length === 0 && <p className="text-sm text-[var(--hk-muted)]">No orders yet.</p>}
              <div className="space-y-3">
                {current.orders.map((o) => {
                  const s = o.status as OrderStatus;
                  return (
                    <Card key={o.id} className={s === "cancelled" ? "opacity-60" : ""}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold tabular-nums">
                          Order #{o.id} <span className="font-normal text-[var(--hk-muted)]">· {timeOnly(o.createdAt)} · {o.customerName}</span>
                        </p>
                        <StatusBadge tone={s === "cancelled" ? "bad" : s === "completed" ? "good" : "warn"}>{s}</StatusBadge>
                      </div>
                      <ul className="mt-3 divide-y divide-[var(--hk-line)] text-sm">
                        {o.items.map((i) => (
                          <li key={i.id} className="flex justify-between py-1.5">
                            <span>{i.quantity} × {i.itemNameSnapshot}</span>
                            <span className="tabular-nums">{money(i.lineTotalCents, current.currency)}</span>
                          </li>
                        ))}
                      </ul>
                      {NEXT[s].length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {NEXT[s].filter((n) => !current.finalized || n !== "cancelled").map((n) => (
                            <Btn key={n} size="sm" variant={n === "cancelled" ? "danger" : "secondary"} disabled={updateOrder.isPending} onClick={() => updateOrder.mutate({ orderId: o.id, status: n })}>
                              Mark {n}
                            </Btn>
                          ))}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <Card>
              <h2 className="font-display text-xl">Combined bill</h2>
              {current.finalized && <div className="mt-3 space-y-1">
                <StatusBadge tone="warn">Finalized by customer</StatusBadge>
                <p className="text-sm text-[var(--hk-muted)]">Verify payment before closing the session.</p>
              </div>}
              <dl className="mt-3 space-y-2 text-sm">
                <Row label="Subtotal" value={money(current.bill.subtotalCents, current.currency)} />
                <Row label="Discount" value={`− ${money(current.bill.discountCents, current.currency)}`} />
                <Row label={`Tax (${(current.bill.taxRateBps / 100).toFixed(current.bill.taxRateBps % 100 ? 2 : 0)}%)`} value={money(current.bill.taxCents, current.currency)} />
                <div className="flex justify-between border-t border-[var(--hk-line)] pt-3 text-base font-bold">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{money(current.bill.totalCents, current.currency)}</dd>
                </div>
              </dl>
              {!current.finalized && <form
                className="mt-5 border-t border-[var(--hk-line)] pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const value = Math.round(Number(discountInput) * 100);
                  if (!Number.isFinite(value) || value < 0) return;
                  setDiscount.mutate({ id: current.session.id, discountCents: value }, { onSuccess: () => setDiscountInput("") });
                }}
              >
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">Flat discount ({current.currency})</span>
                  <div className="flex gap-2">
                    <Input inputMode="decimal" placeholder={String(current.bill.discountCents / 100)} value={discountInput} onChange={(e) => setDiscountInput(e.target.value)} />
                    <Btn type="submit" variant="secondary" disabled={setDiscount.isPending || discountInput === ""}>Apply</Btn>
                  </div>
                </label>
              </form>}
            </Card>
          </aside>
        </div>
      )}

      <section className="mt-10" aria-label="Session history">
        <h2 className="font-display mb-3 text-xl">Past sessions</h2>
        {pastSessions.length === 0 ? (
          <p className="text-sm text-[var(--hk-muted)]">No closed sessions for this table yet.</p>
        ) : (
          <ul className="hk-raised divide-y divide-[var(--hk-line)] rounded-xl">
            {pastSessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <span>Session #{s.sessionNumber} · {dateTime(s.startedAt)} → {dateTime(s.closedAt)} · {s.orderCount} orders</span>
                <span className="flex items-center gap-4">
                  <span className="font-semibold tabular-nums">{money(s.totalCents ?? 0)}</span>
                  <Link href={`/admin/bills/${s.id}`} className="font-semibold text-[var(--hk-blue)]">Bill</Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal open={confirmClose} title="Close this session?" onClose={() => { if (!closeSession.isPending) setConfirmClose(false); }}>
        <p className="text-sm text-[var(--hk-muted)]">
          {current?.finalized ? "Confirm you’ve verified payment before closing. " : ""}
          Closing records the final bill ({money(current?.bill.totalCents ?? 0, current?.currency)}) and makes table {table.tableNumber} available.
          Orders stay on record. This cannot be undone.
        </p>
        {closeSession.isError && <div className="mt-3"><ErrorBox message={errorMessage(closeSession.error)} /></div>}
        <div className="mt-6 flex justify-end gap-2">
          <Btn variant="secondary" disabled={closeSession.isPending} onClick={() => setConfirmClose(false)}>Cancel</Btn>
          <Btn
            variant="danger"
            disabled={closeSession.isPending || !current}
            onClick={() =>
              current &&
              closeSession.mutate({ id: current.session.id }, { onSuccess: () => setConfirmClose(false) })
            }
          >
            {closeSession.isPending ? "Closing…" : "Close session"}
          </Btn>
        </div>
      </Modal>
    </AdminLayout>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-[var(--hk-muted)]">{label}</dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-[var(--hk-muted)]">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export default TableDetail;
