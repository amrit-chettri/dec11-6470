import { useMemo, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Empty, ErrorBox, Field, Input, Loading, Modal, money, Select, TableStatusPill, type TableStatusKey } from "../../components/kit";
import { useAdminTables, useArchivedTables, useCreateTable, useRemoveTable } from "../../queries/admin-tables";
import { timeOnly, errorMessage } from "../../lib/format";

type Filter = "all" | TableStatusKey;

function Tables() {
  const q = useAdminTables();
  const add = useCreateTable();
  const remove = useRemoveTable();
  const [tableNumber, setTableNumber] = useState("");
  const [removing, setRemoving] = useState<{ id: number; tableNumber: number } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const archived = useArchivedTables(showArchived);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const tables = useMemo(() => {
    const term = search.trim();
    return (q.data ?? []).filter((t) => {
      const status = t.activeSession ? "occupied" : t.status;
      if (filter !== "all" && status !== filter) return false;
      if (term && !String(t.tableNumber).includes(term)) return false;
      return true;
    });
  }, [q.data, search, filter]);

  const counts = useMemo(() => {
    const c = { available: 0, occupied: 0, reserved: 0 };
    for (const t of q.data ?? []) c[t.activeSession ? "occupied" : (t.status as TableStatusKey)]++;
    return c;
  }, [q.data]);

  function addTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    add.mutate({ tableNumber: Number(tableNumber) }, {
      onSuccess: (table) => {
        setTableNumber("");
        setSearch("");
        setFilter("all");
        setNotice(`Table ${table.tableNumber} added.`);
      },
    });
  }

  function confirmRemove() {
    if (!removing) return;
    setNotice("");
    remove.mutate({ id: removing.id }, {
      onSuccess: () => {
        setNotice(`Table ${removing.tableNumber} removed.`);
        setRemoving(null);
      },
    });
  }

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Tables & Bills</h1>
          <p className="text-sm text-[var(--hk-muted)]">
            {q.isFetching && !q.isLoading ? "Updating…" : "Live. Refreshes every 5 seconds."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Search table number"
            placeholder="Search table no."
            inputMode="numeric"
            value={search}
            onChange={(e) => setSearch(e.target.value.replace(/\D/g, ""))}
            className="w-40"
          />
          <Select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="w-44">
            <option value="all">All ({q.data?.length ?? 0})</option>
            <option value="available">Available ({counts.available})</option>
            <option value="occupied">Occupied ({counts.occupied})</option>
            <option value="reserved">Reserved ({counts.reserved})</option>
          </Select>
          <Btn variant="secondary" onClick={() => q.refetch()} disabled={q.isFetching}>Refresh</Btn>
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-[var(--hk-line)] bg-white p-4">
        <form className="flex flex-wrap items-end gap-3" onSubmit={addTable}>
          <Field label="New table number">
            <Input type="number" min={1} max={999} step={1} required value={tableNumber} onChange={(e) => setTableNumber(e.target.value)} className="w-36" />
          </Field>
          <Btn type="submit" disabled={add.isPending}>{add.isPending ? "Adding…" : "Add table"}</Btn>
        </form>
        {add.isError && <div className="mt-3"><ErrorBox message={errorMessage(add.error)} /></div>}
        {notice && <output className="mt-3 block text-sm text-[var(--hk-muted)]">{notice}</output>}
      </div>

      {q.isLoading && <Loading label="Loading tables…" />}
      {q.isError && <div className="mt-6"><ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} /></div>}
      {q.data && q.data.length === 0 && (
        <div className="mt-6"><Empty title="No tables yet" hint="Add your first table using the form above." /></div>
      )}
      {q.data && q.data.length > 0 && tables.length === 0 && (
        <div className="mt-6"><Empty title="No tables match" hint="Clear the search or filter." /></div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {tables.map((t) => {
          const status: TableStatusKey = t.activeSession ? "occupied" : (t.status as TableStatusKey);
          const s = t.activeSession;
          return (
            <article
              key={t.id}
              className="flex flex-col rounded-xl border border-[var(--hk-line)] bg-white transition hover:shadow-md"
              style={{ borderTop: `4px solid ${status === "available" ? "#2F855A" : status === "occupied" ? "#C53030" : "#DD6B20"}` }}
            >
              <Link href={`/admin/tables/${t.id}`} aria-label={`View table ${t.tableNumber}`} className="block flex-1 rounded-xl p-5 focus-visible:outline-2 focus-visible:outline-[var(--hk-saffron)]">
                <div className="flex items-start justify-between">
                  <p className="font-display text-4xl font-bold tabular-nums">{t.tableNumber}</p>
                  <TableStatusPill status={status} />
                </div>
                {s ? (
                  <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <dt className="text-[var(--hk-muted)]">Session</dt>
                    <dd className="text-right tabular-nums">#{s.sessionNumber}</dd>
                    <dt className="text-[var(--hk-muted)]">Started</dt>
                    <dd className="text-right tabular-nums">{timeOnly(s.startedAt)}</dd>
                    <dt className="text-[var(--hk-muted)]">Orders</dt>
                    <dd className="text-right tabular-nums">{s.orderCount} ({s.itemCount} items)</dd>
                    <dt className="text-[var(--hk-muted)]">Running total</dt>
                    <dd className="text-right font-semibold tabular-nums">{money(s.totalCents)}</dd>
                  </dl>
                ) : (
                  <p className="mt-4 text-sm text-[var(--hk-muted)]">
                    {status === "reserved" ? "Held for a reservation." : "Ready for guests."}
                  </p>
                )}
              </Link>
              {status !== "occupied" && (
                <div className="px-5 pb-4">
                  <button type="button" aria-label={`Remove table ${t.tableNumber}`} className="text-sm font-semibold text-[var(--hk-chili)] hover:underline" onClick={() => { remove.reset(); setRemoving(t); }}>
                    Remove table
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <section className="mt-6">
        <Btn variant="secondary" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Hide removed tables" : "Show removed tables"}</Btn>
        {showArchived && (
          <div className="mt-3">
            {archived.isLoading && <Loading label="Loading removed tables…" />}
            {archived.isError && <ErrorBox message={errorMessage(archived.error)} onRetry={() => archived.refetch()} />}
            {archived.data?.length === 0 && <p className="text-sm text-[var(--hk-muted)]">No removed tables.</p>}
            {archived.data && archived.data.length > 0 && (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {archived.data.map((t) => <li key={t.id}><Link className="block rounded-lg border border-[var(--hk-line)] bg-white p-3 text-sm font-semibold hover:underline" href={`/admin/tables/${t.id}`}>Table {t.tableNumber} · View history</Link></li>)}
              </ul>
            )}
          </div>
        )}
      </section>
      <Modal open={removing !== null} title={`Remove table ${removing?.tableNumber}?`} onClose={() => { if (!remove.isPending) setRemoving(null); }}>
        <p className="text-sm text-[var(--hk-muted)]">This table will no longer be available at checkout. Past bills are kept, and you can add this number again later.</p>
        {remove.isError && <div className="mt-3"><ErrorBox message={errorMessage(remove.error)} /></div>}
        <div className="mt-5 flex justify-end gap-2">
          <Btn variant="secondary" disabled={remove.isPending} onClick={() => setRemoving(null)}>Cancel</Btn>
          <Btn variant="danger" disabled={remove.isPending} onClick={confirmRemove}>{remove.isPending ? "Removing…" : "Remove table"}</Btn>
        </div>
      </Modal>
    </AdminLayout>
  );
}

export default Tables;
