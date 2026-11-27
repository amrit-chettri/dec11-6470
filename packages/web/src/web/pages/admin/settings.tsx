import { useEffect, useState } from "react";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, ErrorBox, Field, Input, Loading } from "../../components/kit";
import { useAdminSettings, useSaveSettings } from "../../queries/admin-settings";
import { errorMessage } from "../../lib/format";

function Settings() {
  const q = useAdminSettings();
  const save = useSaveSettings();
  const [form, setForm] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (q.data) {
      setForm({
        name: q.data.name,
        tagline: q.data.tagline,
        address: q.data.address,
        phone: q.data.phone,
        currency: q.data.currency,
        taxPercent: (q.data.taxRateBps / 100).toString(),
      });
    }
  }, [q.data]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const taxBps = Math.round(Number(form.taxPercent || 0) * 100);
    save.mutate(
      {
        name: form.name ?? "",
        tagline: form.tagline ?? "",
        address: form.address ?? "",
        phone: form.phone ?? "",
        currency: form.currency || "NPR",
        taxRateBps: taxBps,
      },
      { onSuccess: () => setSaved(true) },
    );
  };

  return (
    <AdminLayout>
      <h1 className="font-display text-3xl font-bold">Settings</h1>
      <p className="text-sm text-[var(--hk-muted)]">Tax and service charge default to 0%. Changes apply to bills that are still open.</p>
      {q.isLoading && <Loading />}
      {q.isError && <div className="mt-6"><ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} /></div>}
      {q.data && (
        <Card className="mt-6 max-w-2xl">
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2"><Field label="Restaurant name"><Input value={form.name ?? ""} onChange={set("name")} maxLength={100} required /></Field></div>
            <div className="md:col-span-2"><Field label="Tagline"><Input value={form.tagline ?? ""} onChange={set("tagline")} maxLength={160} /></Field></div>
            <div className="md:col-span-2"><Field label="Address"><Input value={form.address ?? ""} onChange={set("address")} maxLength={300} /></Field></div>
            <Field label="Phone"><Input value={form.phone ?? ""} onChange={set("phone")} maxLength={40} /></Field>
            <Field label="Currency"><Input value={form.currency ?? ""} onChange={set("currency")} maxLength={6} /></Field>
            <Field label="Tax / service charge (%)"><Input inputMode="decimal" value={form.taxPercent ?? ""} onChange={set("taxPercent")} /></Field>
            <div className="flex items-end gap-3 md:col-span-2">
              <Btn type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</Btn>
              {saved && <span className="text-sm text-[#2F855A]">Saved</span>}
            </div>
            {save.isError && <div className="md:col-span-2"><ErrorBox message={errorMessage(save.error)} /></div>}
          </form>
        </Card>
      )}
    </AdminLayout>
  );
}

export default Settings;
