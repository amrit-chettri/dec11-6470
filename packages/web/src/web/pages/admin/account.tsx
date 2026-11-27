import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, ErrorBox, Field, Input, Loading } from "../../components/kit";
import { SecurityQuestionFields, blankQuestions, configuredQuestions } from "../../components/security-question-fields";
import { errorMessage } from "../../lib/format";
import { useProfile, useUpdateRecovery } from "../../queries/account";

export default function AdminAccount() {
  const profile = useProfile();
  const update = useUpdateRecovery();
  const [questions, setQuestions] = useState(blankQuestions);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formNode = event.currentTarget;
    const form = new FormData(formNode);
    const selected = configuredQuestions(questions);
    setSaved(false);
    setError("");
    if (selected.length !== 2) return setError("Choose two security questions.");
    try {
      const result = await update.mutateAsync({ phone: String(form.get("phone")), currentPassword: String(form.get("currentPassword")), questions: selected });
      formNode.reset();
      setQuestions(blankQuestions());
      setSaved(true);
      const phone = formNode.elements.namedItem("phone");
      if (phone instanceof HTMLInputElement) phone.value = result.phone;
      await profile.refetch();
    } catch (e) { setError(errorMessage(e)); }
  }

  return (
    <AccountCard title="My account" subtitle="Set or update the phone number you sign in with and your two recovery questions.">
      {profile.isPending && <Loading />}
      {profile.isError && <ErrorBox message={errorMessage(profile.error)} onRetry={() => profile.refetch()} />}
      {profile.data && <form onSubmit={submit} className="mt-6 grid gap-4">
        <p className="text-sm font-semibold">{profile.data.name}{profile.data.email && <span className="block font-normal text-[var(--hk-muted)]">{profile.data.email}</span>}</p>
        <Field label="Sign-in phone number"><Input name="phone" type="tel" autoComplete="tel" required maxLength={30} defaultValue={profile.data.phone ?? ""} /></Field>
        <Field label="Current password"><Input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></Field>
        {profile.data.questions.length > 0 && <p className="text-sm text-[var(--hk-muted)]">Current questions: {profile.data.questions.map((q) => q.text).join(" ")} Saving replaces both questions and answers.</p>}
        <SecurityQuestionFields value={questions} onChange={setQuestions} />
        {error && <ErrorBox message={error} />}
        {saved && <output className="text-sm font-semibold text-[#2F855A]">Recovery settings saved.</output>}
        <Btn type="submit" disabled={update.isPending}>{update.isPending ? "Saving…" : "Save recovery settings"}</Btn>
      </form>}
      <Link href="/admin/restaurants" className={`mt-5 inline-block text-sm ${accountLink}`}>Back to restaurants</Link>
    </AccountCard>
  );
}
