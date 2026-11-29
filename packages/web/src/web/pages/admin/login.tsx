import { useState, type FormEvent } from "react";
import { Link, Redirect } from "wouter";
import { authClient, isAdmin } from "../../lib/auth";
import { normalizePhone, isValidPhone } from "../../../api/services/phone";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, ErrorBox, Field, Input, Loading, SecretField } from "../../components/kit";

export default function AdminLogin() {
  const session = authClient.useSession();
  const [byEmail, setByEmail] = useState(false);
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (session.isPending) return <Loading label="Checking access…" />;
  if (HK_WEB_SURFACE === "combined" && session.data?.user.role === "platform_reviewer") return <Redirect to="/platform/restaurants" />;
  if (isAdmin(session.data?.user)) return <Redirect to="/admin" />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const phoneNumber = normalizePhone(identity);
    if (!byEmail && !isValidPhone(phoneNumber)) return setError("Enter a valid phone number (7 to 15 digits).");
    setBusy(true);
    try {
      const result = byEmail
        ? await authClient.signIn.email({ email: identity.trim().toLowerCase(), password })
        : await authClient.signIn.phoneNumber({ phoneNumber, password });
      if (result.error) {
        setError(result.error.status === 429 ? "Too many attempts. Try again shortly." : `${byEmail ? "Email" : "Phone number"} or password is incorrect.`);
        return;
      }
      const user = result.data?.user as { role?: string } | undefined;
      if (HK_WEB_SURFACE === "combined" && user?.role === "platform_reviewer") {
        window.location.replace("/platform/restaurants");
        return;
      }
      if (!isAdmin(user)) {
        await authClient.signOut();
        setError("This account does not have administrator access.");
        return;
      }
      window.location.assign("/admin");
    } catch {
      setError("Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccountCard title="Staff sign in" subtitle="Sign in to manage your restaurant, orders and bills.">
      <form onSubmit={submit} className="mt-6 grid gap-4">
        <Field label={byEmail ? "Email" : "Phone number"}>
          <Input type={byEmail ? "email" : "tel"} required autoComplete="username" value={identity} onChange={(e) => setIdentity(e.target.value)} />
        </Field>
        <SecretField label="Password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <ErrorBox message={error} />}
        <Btn type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Btn>
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-3 text-sm">
        <button type="button" className={accountLink} onClick={() => { setByEmail(!byEmail); setIdentity(""); setError(""); }}>{byEmail ? "Use phone instead" : "Use email instead"}</button>
        <Link href="/admin/recover" className={accountLink}>Forgot password?</Link>
      </div>
      <p className="mt-6 border-t border-[var(--hk-line)] pt-4 text-sm">New here? <Link href="/admin/signup" className={accountLink}>Register your restaurant</Link></p>
      {HK_WEB_SURFACE === "combined" && <Link href="/platform/restaurants" className="mt-5 inline-block text-xs text-[var(--hk-muted)] underline underline-offset-4">Platform owner sign-in</Link>}
    </AccountCard>
  );
}
