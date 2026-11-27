import { useState } from "react";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, ErrorBox, Field, Input, Loading, money, StatusBadge } from "../../components/kit";
import { useAdminMenu, useMenuMutations } from "../../queries/admin-menu";
import { errorMessage } from "../../lib/format";

type Item = NonNullable<ReturnType<typeof useAdminMenu>["data"]>[number];
type Draft = { id?: number; name: string; description: string; category: string; price: string; sortOrder: string; isAvailable: boolean };
const empty: Draft = { name: "", description: "", category: "", price: "", sortOrder: "0", isAvailable: true };

function MenuAdmin() {
  const q = useAdminMenu();
  const m = useMenuMutations();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");

  const save = async () => {
    if (!draft) return;
    setError("");
    const priceCents = Math.round(Number(draft.price) * 100);
    if (!draft.name.trim() || !draft.category.trim() || !Number.isFinite(priceCents) || priceCents < 0) {
      setError("Name, category and a price of 0 or more are required.");
      return;
    }
    const body = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      category: draft.category.trim(),
      priceCents,
      sortOrder: Number(draft.sortOrder) || 0,
      isAvailable: draft.isAvailable,
    };
    try {
      if (draft.id) await m.update.mutateAsync({ id: draft.id, ...body });
      else await m.create.mutateAsync(body);
      setDraft(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const edit = (i: Item) =>
    setDraft({
      id: i.id,
      name: i.name,
      description: i.description,
      category: i.category,
      price: String(i.priceCents / 100),
      sortOrder: String(i.sortOrder),
      isAvailable: i.isAvailable,
    });

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Menu</h1>
          <p className="text-sm text-[var(--hk-muted)]">Price changes apply to new orders only. Past bills keep their prices.</p>
        </div>
        <Btn onClick={() => setDraft({ ...empty })}>Add item</Btn>
      </div>

      {draft && (
        <Card className="mt-6">
          <h2 className="font-display text-xl">{draft.id ? "Edit item" : "New item"}</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Name"><Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={120} /></Field>
            <Field label="Category"><Input value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} maxLength={60} list="categories" /></Field>
            <Field label="Price (NPR)"><Input inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} /></Field>
            <Field label="Sort order"><Input inputMode="numeric" value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })} /></Field>
            <div className="md:col-span-2"><Field label="Description"><Input aria-label="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={500} /></Field></div>
            <label className="flex items-center gap-2 text-sm md:col-span-2">
              <input type="checkbox" aria-label="Available to order" checked={draft.isAvailable} onChange={(e) => setDraft({ ...draft, isAvailable: e.target.checked })} />
              Available to order
            </label>
          </div>
          {error && <div className="mt-4"><ErrorBox message={error} /></div>}
          <div className="mt-5 flex gap-2">
            <Btn onClick={save} disabled={m.create.isPending || m.update.isPending}>Save</Btn>
            <Btn variant="secondary" onClick={() => { setDraft(null); setError(""); }}>Cancel</Btn>
          </div>
        </Card>
      )}

      {q.isLoading && <Loading />}
      {q.isError && <div className="mt-6"><ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} /></div>}
      {q.data && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-[var(--hk-line)] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#faf5ec] text-left text-xs uppercase tracking-wide text-[var(--hk-muted)]">
              <tr><th className="px-4 py-3">Item</th><th className="px-4 py-3">Category</th><th className="px-4 py-3 text-right">Price</th><th className="px-4 py-3">Status</th><th className="px-4 py-3"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--hk-line)]">
              {q.data.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-3"><p className="font-semibold">{i.name}</p><p className="text-xs text-[var(--hk-muted)]">{i.description}</p></td>
                  <td className="px-4 py-3">{i.category}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(i.priceCents)}</td>
                  <td className="px-4 py-3"><StatusBadge tone={i.isAvailable ? "good" : "neutral"}>{i.isAvailable ? "available" : "hidden"}</StatusBadge></td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Btn size="sm" variant="secondary" aria-label={`Edit ${i.name}`} onClick={() => edit(i)}>Edit</Btn>
                      <Btn size="sm" variant="ghost" aria-label={`Delete ${i.name}`} disabled={m.remove.isPending} onClick={() => window.confirm(`Delete ${i.name}? Past bills keep its name and price.`) && m.remove.mutate({ id: i.id })}>Delete</Btn>
                    </div>
                  </td>
                </tr>
              ))}
              {q.data.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-[var(--hk-muted)]">No items yet.</td></tr>}
            </tbody>
          </table>
          <datalist id="categories">
            {[...new Set(q.data.map((i) => i.category))].map((c) => <option key={c} value={c}>{c}</option>)}
          </datalist>
        </div>
      )}
    </AdminLayout>
  );
}

export default MenuAdmin;
