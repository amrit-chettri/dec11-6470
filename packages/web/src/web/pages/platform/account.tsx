import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, Card, ErrorBox, Field, Input, SecretField } from "../../components/kit";
import { errorMessage } from "../../lib/format";
import { useChangeReviewerCredentials, useFinishReviewerSetup, useStartReviewerSetup } from "../../queries/review";

const value = (fields: FormData, name: string) => String(fields.get(name) ?? "");
export const platformDirectory = "/platform/restaurants";
export const platformSetup = "/platform/setup";
export const platformAccount = "/platform/account";

export function PlatformSetup() {
  const start = useStartReviewerSetup();
  const finish = useFinishReviewerSetup();
  const [invite, setInvite] = useState<{ token: string; email: string; setupKey: string }>();
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);
  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (start.isPending) return;
    setError("");
    const token = value(new FormData(event.currentTarget), "token").trim();
    try { setInvite({ token, ...await start.mutateAsync({ token }) }); }
    catch (e) { setError(errorMessage(e)); }
    finally { start.reset(); }
  }
  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invite || finish.isPending) return;
    const fields = new FormData(event.currentTarget);
    const password = value(fields, "password");
    if (value(fields, "confirm") !== password) { setError("The passwords don’t match."); return; }
    setError("");
    try {
      await finish.mutateAsync({ token: invite.token, password, code: value(fields, "code").trim() });
      setInvite(undefined);
      setCompleted(true);
    } catch (e) { setError(errorMessage(e)); }
    finally { finish.reset(); }
  }
  if (completed) return <AccountCard title="Platform account ready" subtitle="Sign in with the password you just set. Use a fresh authenticator code at sign-in; the one used during setup cannot be reused.">
    <Link href={platformDirectory} className={`${accountLink} mt-5 inline-block`}>Go to platform owner sign-in</Link>
  </AccountCard>;
  return <AccountCard title="Set up your platform account" subtitle={invite ? `Create a password and set up an authenticator for ${invite.email}.` : "Enter the private, one-time setup code you received."}>
    {!invite ? <form onSubmit={open} className="mt-5 grid gap-4">
      <SecretField label="One-time setup code" subject="setup code" name="token" required minLength={43} maxLength={60} autoComplete="off" spellCheck={false} />
      {error && <ErrorBox message={error} />}
      <Btn type="submit" disabled={start.isPending}>{start.isPending ? "Checking…" : "Continue"}</Btn>
    </form> : <form onSubmit={enroll} className="mt-5 grid gap-4">
      <div className="hk-inset rounded-xl p-4 text-sm">
        <p>Add an account manually in your authenticator app. Name it <strong>Himalayan Kitchen Platform</strong>, choose time-based, and enter this private key:</p>
        <code className="mt-2 block break-all select-all text-[var(--hk-ink)]">{invite.setupKey}</code>
      </div>
      <SecretField label="New password (at least 16 characters)" name="password" autoComplete="new-password" minLength={16} maxLength={128} required />
      <SecretField label="Confirm new password" name="confirm" autoComplete="new-password" minLength={16} maxLength={128} required />
      <Field label="Authenticator code"><Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></Field>
      {error && <ErrorBox message={error} />}
      <Btn type="submit" disabled={finish.isPending}>{finish.isPending ? "Creating account…" : "Create platform account"}</Btn>
      <button type="button" className={accountLink} onClick={() => { setInvite(undefined); setError(""); }} disabled={finish.isPending}>Use a different setup code</button>
    </form>}
    <Link href={platformDirectory} className={`${accountLink} mt-5 inline-block text-sm`}>Back to platform sign-in</Link>
  </AccountCard>;
}

export function PlatformAccount({ email }: { email: string }) {
  const change = useChangeReviewerCredentials();
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (change.isPending) return;
    const fields = new FormData(event.currentTarget);
    const newPassword = value(fields, "newPassword");
    if (newPassword !== value(fields, "confirm")) { setError("The new passwords don’t match."); return; }
    setError("");
    try {
      await change.mutateAsync({ email: value(fields, "email"), currentPassword: value(fields, "currentPassword"), newPassword: newPassword || undefined });
      window.location.replace(`${platformDirectory}?account=updated`);
    } catch (e) { setError(errorMessage(e)); }
    finally { change.reset(); }
  }
  return <Card className="max-w-xl">
    <h2 className="font-display text-2xl">Account settings</h2>
    <p className="mt-2 text-sm text-[var(--hk-muted)]">Update your sign-in email or password. Leave the new password blank to keep it. Saving signs you out on all devices; your authenticator stays the same.</p>
    <form onSubmit={save} className="mt-5 grid gap-4">
      <Field label="Sign-in email"><Input name="email" type="email" autoComplete="username" defaultValue={email} maxLength={254} required /></Field>
      <SecretField label="Current password" name="currentPassword" autoComplete="current-password" maxLength={128} required />
      <SecretField label="New password (at least 16 characters)" name="newPassword" autoComplete="new-password" minLength={16} maxLength={128} />
      <SecretField label="Confirm new password" name="confirm" autoComplete="new-password" minLength={16} maxLength={128} />
      {error && <ErrorBox message={error} />}
      <Btn type="submit" disabled={change.isPending}>{change.isPending ? "Saving…" : "Save account changes"}</Btn>
    </form>
  </Card>;
}
