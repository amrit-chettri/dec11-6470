import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, ErrorBox, Field, Input } from "../../components/kit";
import { errorMessage } from "../../lib/format";
import { useRecoveryLookup, useRecoveryReset } from "../../queries/account";

export default function AdminRecover() {
  const lookup = useRecoveryLookup();
  const reset = useRecoveryReset();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const record = lookup.data;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      if (!record) {
        await lookup.mutateAsync({ phone });
        return;
      }
      const newPassword = String(form.get("newPassword"));
      if (newPassword !== form.get("confirm")) return setError("The passwords do not match.");
      await reset.mutateAsync({ phone: record.phone, newPassword, answers: record.questions.map((q) => ({ questionId: q.id, answer: String(form.get(q.id)) })) });
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const busy = lookup.isPending || reset.isPending;
  return (
    <AccountCard title="Reset your password" subtitle="Use your phone number and answer both security questions.">
      {done ? <output className="mt-6 block text-sm">Password reset. You can now sign in with your new password.</output> : (
        <form key={record ? "answers" : "phone"} onSubmit={submit} className="mt-6 grid gap-4">
          {!record ? <Field label="Phone number"><Input type="tel" required maxLength={30} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field> : <>
            <div className="flex justify-between gap-3 text-sm"><p>{record.phone}</p><button type="button" disabled={busy} className={accountLink} onClick={() => { lookup.reset(); reset.reset(); setError(""); }}>Use a different number</button></div>
            {record.questions.map((q) => <Field key={q.id} label={q.text}><Input name={q.id} type="password" autoComplete="off" required maxLength={100} /></Field>)}
            <Field label="New password"><Input name="newPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></Field>
            <Field label="Confirm new password"><Input name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></Field>
          </>}
          {error && <ErrorBox message={error} />}
          <Btn type="submit" disabled={busy}>{busy ? "Working…" : record ? "Reset password" : "Continue"}</Btn>
        </form>
      )}
      <p className="mt-5 text-sm"><Link href="/admin/login" className={accountLink}>Back to sign in</Link></p>
    </AccountCard>
  );
}
