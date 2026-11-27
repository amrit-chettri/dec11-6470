import { useEffect } from "react";
import { Link, useParams, useSearch } from "wouter";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, ErrorBox, Loading, money } from "../../components/kit";
import { useSessionBill } from "../../queries/admin-tables";
import { dateTime, errorMessage } from "../../lib/format";

/**
 * Bill view. Print and Download both use the browser's print dialog; choose
 * "Save as PDF" as the destination to download. No extra dependency.
 * Nav, buttons and cancelled-order lines are hidden or marked in the printed version.
 */
function Bill() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const autoPrint = new URLSearchParams(useSearch()).get("print") === "1";
  const q = useSessionBill(Number(sessionId));

  useEffect(() => {
    if (autoPrint && q.data) {
      const t = window.setTimeout(() => window.print(), 300);
      return () => window.clearTimeout(t);
    }
  }, [autoPrint, q.data]);

  const d = q.data;
  return (
    <AdminLayout>
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href={d ? `/admin/tables/${d.table.id}` : "/admin/tables"} className="text-sm font-semibold text-[var(--hk-muted)] hover:text-[var(--hk-ink)]">← Back to table</Link>
        <div className="flex gap-2">
          <Btn variant="secondary" onClick={() => window.print()} disabled={!d}>Print</Btn>
          <Btn onClick={() => window.print()} disabled={!d}>Download PDF</Btn>
        </div>
      </div>
      <p className="no-print mb-4 text-xs text-[var(--hk-muted)]">Download opens the print dialog. Choose “Save as PDF” as the destination.</p>

      {q.isLoading && <Loading label="Loading bill…" />}
      {q.isError && <ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} />}

      {d && (
        <article className="mx-auto max-w-md rounded-xl border border-[var(--hk-line)] bg-white p-8 print:border-0 print:p-0" aria-label="Bill">
          <header className="text-center">
            <h1 className="font-display text-3xl font-bold">{d.restaurant.name}</h1>
            {d.restaurant.tagline && <p className="text-sm text-[var(--hk-muted)]">{d.restaurant.tagline}</p>}
            {d.restaurant.address && <p className="text-xs text-[var(--hk-muted)]">{d.restaurant.address}</p>}
            {d.restaurant.phone && <p className="text-xs text-[var(--hk-muted)]">{d.restaurant.phone}</p>}
          </header>

          <dl className="mt-6 grid grid-cols-2 gap-y-1 border-y border-dashed border-[var(--hk-line)] py-3 text-sm">
            <dt className="text-[var(--hk-muted)]">Table</dt><dd className="text-right font-semibold tabular-nums">{d.table.tableNumber}</dd>
            <dt className="text-[var(--hk-muted)]">Session</dt><dd className="text-right tabular-nums">#{d.session.sessionNumber}</dd>
            <dt className="text-[var(--hk-muted)]">Opened</dt><dd className="text-right">{dateTime(d.session.startedAt)}</dd>
            <dt className="text-[var(--hk-muted)]">{d.session.sessionStatus === "closed" ? "Closed" : "Status"}</dt>
            <dd className="text-right">{d.session.sessionStatus === "closed" ? dateTime(d.session.closedAt) : "Open"}</dd>
          </dl>

          <div className="mt-4 space-y-4 text-sm">
            {d.orders.map((o) => (
              <section key={o.id} className={o.status === "cancelled" ? "text-[var(--hk-muted)] line-through" : ""}>
                <p className="text-xs uppercase tracking-wide text-[var(--hk-muted)]">
                  Order #{o.id} · {dateTime(o.createdAt)}{o.status === "cancelled" ? " · cancelled (not charged)" : ""}
                </p>
                <ul className="mt-1 space-y-1">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3">
                      <span>{i.quantity} × {i.itemNameSnapshot}</span>
                      <span className="tabular-nums">{money(i.lineTotalCents, d.currency)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {d.orders.length === 0 && <p className="text-center text-[var(--hk-muted)]">No orders on this session.</p>}
          </div>

          <dl className="mt-6 space-y-1 border-t border-dashed border-[var(--hk-line)] pt-4 text-sm">
            <Line label="Subtotal" value={money(d.bill.subtotalCents, d.currency)} />
            {d.bill.discountCents > 0 && <Line label="Discount" value={`− ${money(d.bill.discountCents, d.currency)}`} />}
            {d.bill.taxCents > 0 && <Line label={`Tax (${(d.bill.taxRateBps / 100).toFixed(2)}%)`} value={money(d.bill.taxCents, d.currency)} />}
            <div className="flex justify-between pt-2 text-lg font-bold">
              <dt>Total</dt>
              <dd className="tabular-nums">{money(d.bill.totalCents, d.currency)}</dd>
            </div>
          </dl>
          <p className="mt-8 text-center text-xs text-[var(--hk-muted)]">Thank you for dining with us.</p>
        </article>
      )}
    </AdminLayout>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-[var(--hk-muted)]">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export default Bill;
