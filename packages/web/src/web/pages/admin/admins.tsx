import { useState } from "react";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, ErrorBox, Field, Input, Loading } from "../../components/kit";
import { useAddAdmin, useAdminUsers } from "../../queries/admin-users";
import { dateTime, errorMessage } from "../../lib/format";
import { authClient } from "../../lib/auth";

function Admins() {
  const q = useAdminUsers();
  const add = useAddAdmin();
  const { data: session } = authClient.useSession();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [added, setAdded] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdded("");
    try {
      const row = await add.mutateAsync({ name, phone, email, password });
      setAdded(row.name);
      setName("");
      setPhone("");
      setEmail("");
      setPassword("");
    } catch {
      /* shown below from add.error */
    }
  };

  return (
    <AdminLayout>
      <h1 className="font-display text-3xl font-bold">Administrators</h1>
      <p className="text-sm text-[var(--hk-muted)]">Manage staff access to this restaurant. Share the temporary password directly with the new staff member.</p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <h2 className="font-display text-xl">Add an administrator</h2>
          <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
            <Field label="Name"><Input required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
            <Field label="Phone number"><Input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} /></Field>
            <Field label="Email (optional)"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} /></Field>
            <Field label="Temporary password (min 8 characters)">
              <Input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {add.isError && <ErrorBox message={errorMessage(add.error)} />}
            {added && <output className="block text-sm text-[var(--hk-ink)]">Added {added} as an administrator.</output>}
            <Btn type="submit" disabled={add.isPending}>{add.isPending ? "Adding…" : "Add administrator"}</Btn>
          </form>
        </Card>

        <Card className="overflow-x-auto p-0">
          {q.isLoading && <div className="p-5"><Loading /></div>}
          {q.isError && <div className="p-5"><ErrorBox message="Could not load administrators." onRetry={() => q.refetch()} /></div>}
          {q.data && (
            <table className="w-full text-sm">
              <thead className="bg-[#faf5ec] text-left text-xs uppercase tracking-wide text-[var(--hk-muted)]">
                <tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Added</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--hk-line)]">
                {q.data.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-semibold">{a.name}{a.id === session?.user.id ? <span className="ml-2 text-xs font-normal text-[var(--hk-muted)]">(you)</span> : null}</td>
                    <td className="px-4 py-3">{a.phone ?? "—"}{a.email && <span className="block text-xs text-[var(--hk-muted)]">{a.email}</span>}</td>
                    <td className="px-4 py-3 capitalize">{a.role}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{dateTime(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </AdminLayout>
  );
}

export default Admins;
