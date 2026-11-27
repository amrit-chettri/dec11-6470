import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Select, StatusBadge, money } from "../../components/kit";
import { authClient } from "../../lib/auth";
import { errorMessage } from "../../lib/format";
import { useReviewActions, useReviewerSession, useReviewPlan, useReviewQueue, useReviewSubscriptions, type QueueCursor } from "../../queries/review";

const nepalTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kathmandu" });
const value = (fields: FormData, key: string) => String(fields.get(key) ?? "").trim();
const paisa = (value: string) => /^\d{1,7}(?:\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : 0;

function SignOut() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signOut() {
    setBusy(true);
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message ?? "Sign-out failed.");
      window.location.replace("/platform/review");
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  }
  return <div><button type="button" className={accountLink} onClick={signOut} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>{error && <ErrorBox message={error} />}</div>;
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const { error } = await authClient.signIn.email({ email: value(fields, "email"), password: String(fields.get("password") ?? "") });
      if (error) throw new Error(error.message ?? "Sign-in failed.");
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <AccountCard title="Platform review" subtitle="Sign in with your dedicated reviewer account.">
    <form onSubmit={submit} className="mt-5 grid gap-4">
      <Field label="Reviewer email"><Input required name="email" type="email" autoComplete="username" /></Field>
      <Field label="Password"><Input required name="password" type="password" autoComplete="current-password" /></Field>
      {error && <ErrorBox message={error} />}
      <Btn disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</Btn>
    </form>
    <Link href="/admin/login" className={`${accountLink} mt-5 inline-block text-sm`}>Restaurant sign-in</Link>
  </AccountCard>;
}

export default function ReviewPage() {
  const auth = authClient.useSession();
  if (auth.isPending) return <Loading label="Checking your session…" />;
  if (!auth.data) return <SignIn />;
  if (auth.data.user.role !== "platform_reviewer") return <AccountCard title="Platform review" subtitle="Sign out of this account to use a dedicated reviewer account."><div className="mt-5"><SignOut /></div></AccountCard>;
  return <ReviewerGate key={auth.data.session.id} />;
}

function ReviewerGate() {
  const session = useReviewerSession();
  const { verify } = useReviewActions();
  const expiresAt = session.data?.grant?.expiresAt;
  const [expiredGrant, setExpiredGrant] = useState<number>();
  useEffect(() => {
    if (!expiresAt) return;
    const expiration = expiresAt.getTime();
    const timer = window.setTimeout(() => setExpiredGrant(expiration), Math.max(0, expiration - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  if (session.isLoading) return <Loading label="Checking reviewer access…" />;
  if (session.isError) return <AccountCard title="Reviewer access unavailable" subtitle="Use an enrolled platform reviewer account."><div className="mt-5 grid gap-4"><ErrorBox message={errorMessage(session.error)} onRetry={() => session.refetch()} /><SignOut /></div></AccountCard>;
  if (expiresAt && expiresAt.getTime() > Date.now() && expiresAt.getTime() !== expiredGrant) return <Workspace expiresAt={expiresAt} />;
  return <AccountCard title="Verify reviewer access" subtitle="Enter the six-digit code from your authenticator app. Access lasts ten minutes.">
    <form className="my-5 grid gap-4" onSubmit={(event) => {
      event.preventDefault();
      if (verify.isPending) return;
      const form = event.currentTarget;
      verify.mutate({ code: value(new FormData(form), "code") }, { onSettled: () => form.reset() });
    }}>
      <Field label="Authenticator code"><Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></Field>
      {verify.error && <ErrorBox message={errorMessage(verify.error)} />}
      <Btn type="submit" disabled={verify.isPending}>{verify.isPending ? "Verifying…" : "Verify code"}</Btn>
    </form>
    <SignOut />
  </AccountCard>;
}

function Workspace({ expiresAt }: { expiresAt: Date }) {
  const [tab, setTab] = useState<"payments" | "subscriptions" | "plan">("payments");
  return <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-8">
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-[.2em] text-[var(--hk-saffron)]">Himalayan Kitchen · Platform operations</p>
        <h1 className="mt-2 font-display text-4xl">Subscription review</h1>
        <p className="mt-2 text-sm text-[var(--hk-muted)]">Authenticator verified until {nepalTime.format(expiresAt)} (Nepal time).</p>
      </div><SignOut />
    </header>
    <nav aria-label="Review sections" className="mb-6 flex flex-wrap gap-2 border-b border-[var(--hk-line)] pb-4">
      {([['payments', 'Pending payments'], ['subscriptions', 'Subscriptions'], ['plan', 'Bank QR & pricing']] as const).map(([key, label]) => <Btn key={key} variant={tab === key ? "primary" : "secondary"} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</Btn>)}
    </nav>
    {tab === "payments" ? <PaymentQueue /> : tab === "subscriptions" ? <Subscriptions /> : <Plan />}
  </main>;
}

function PaymentQueue() {
  const [pages, setPages] = useState<QueueCursor[]>([]);
  const [selected, setSelected] = useState<{ id: string; name: string; action: "approve" | "reject" }>();
  const [notice, setNotice] = useState("");
  const query = useReviewQueue(pages.at(-1));
  const { decide } = useReviewActions();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || decide.isPending) return;
    const fields = new FormData(event.currentTarget);
    const decision = selected.action === "approve" ? { action: "approve" as const, bankReference: value(fields, "reference"), receivedCents: paisa(value(fields, "amount")) }
      : { action: "reject" as const, note: value(fields, "note") };
    decide.mutate({ id: selected.id, decision }, { onSuccess: () => { setNotice(`${selected.name}: payment ${selected.action === "approve" ? "approved" : "rejected"}.`); setSelected(undefined); } });
  }
  const next = query.data?.next;
  return <section className="grid gap-4">
    <p className="text-sm text-[var(--hk-muted)]">Confirm the credit in the receiving bank account. A receipt or a submitted ID alone is not proof of payment.</p>
    {notice && <output className="text-sm font-medium">{notice}</output>}
    {query.isLoading ? <Loading /> : query.isError ? <ErrorBox message={errorMessage(query.error)} onRetry={() => query.refetch()} /> : !query.data?.items.length ? <Empty title="No pending requests on this page" /> : query.data.items.map((row) => <Card key={row.id}>
      <div className="flex flex-wrap justify-between gap-3"><div className="min-w-0"><h2 className="font-display text-xl">{row.restaurantName}</h2>
        <p className="text-sm text-[var(--hk-muted)]">{row.ownerName} · {nepalTime.format(row.createdAt)} (Nepal time)</p>
        <p className="mt-2 text-sm"><strong>{money(row.amountCents)}</strong> · Submitted ID: <span className="break-all font-mono">{row.reference}</span></p>
      </div><div className="flex flex-wrap items-start gap-2">
        <Btn size="sm" onClick={() => { decide.reset(); setSelected({ id: row.id, name: row.restaurantName, action: "approve" }); }}>Review and approve</Btn>
        <Btn size="sm" variant="secondary" onClick={() => { decide.reset(); setSelected({ id: row.id, name: row.restaurantName, action: "reject" }); }}>Reject</Btn>
      </div></div>
    </Card>)}
    <Pager previous={pages.length > 0} next={!!next} onPrevious={() => setPages(pages.slice(0, -1))} onNext={() => next && setPages([...pages, next])} />
    <Modal open={!!selected} title={`${selected?.action === "approve" ? "Confirm bank credit" : "Reject payment"} · ${selected?.name ?? ""}`} onClose={() => !decide.isPending && setSelected(undefined)}>
      <form className="grid gap-4" onSubmit={submit} key={selected?.id + String(selected?.action)}>
        {selected?.action === "approve" ? <>
          <p className="text-sm">Enter the transaction ID and amount shown in the receiving bank account.</p>
          <Field label="Bank-confirmed transaction ID"><Input name="reference" autoComplete="off" required minLength={5} maxLength={80} /></Field>
          <Field label="Amount received (NPR)"><Input name="amount" type="number" step="0.01" min="1" max="1000000" required /></Field>
        </> : <Field label="Reason (visible to the owner)"><Input name="note" required minLength={3} maxLength={300} /></Field>}
        {decide.error && <ErrorBox message={errorMessage(decide.error)} />}
        <div className="flex flex-wrap gap-2"><Btn type="submit" disabled={decide.isPending} variant={selected?.action === "reject" ? "danger" : "primary"}>{decide.isPending ? "Saving…" : selected?.action === "approve" ? "Approve payment" : "Reject payment"}</Btn><Btn type="button" variant="secondary" disabled={decide.isPending} onClick={() => setSelected(undefined)}>Cancel</Btn></div>
      </form>
    </Modal>
  </section>;
}

function Subscriptions() {
  const [pages, setPages] = useState<number[]>([0]);
  const [selected, setSelected] = useState<{ restaurantId: number; name: string }>();
  const [notice, setNotice] = useState("");
  const query = useReviewSubscriptions(pages.at(-1) ?? 0);
  const { terminate } = useReviewActions();
  const next = query.data?.next;
  return <section className="grid gap-4">
    <p className="text-sm text-[var(--hk-muted)]">Existing restaurants with grandfathered access are not part of paid subscriptions. Ending access keeps restaurant data intact.</p>
    {notice && <output className="text-sm font-medium">{notice}</output>}
    {query.isLoading ? <Loading /> : query.isError ? <ErrorBox message={errorMessage(query.error)} onRetry={() => query.refetch()} /> : !query.data?.items.length ? <Empty title="No subscriptions on this page" /> : query.data.items.map((row) => <Card key={row.restaurantId}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-display text-xl">{row.name}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm"><StatusBadge tone={row.state === "active" ? "good" : "warn"}>{row.state}</StatusBadge>
          {row.paidUntil && <span>Paid through {nepalTime.format(row.paidUntil)} (Nepal time)</span>}</div>
      </div>{row.state !== "terminated" && <Btn variant="danger" size="sm" onClick={() => { terminate.reset(); setSelected(row); }}>Terminate access</Btn>}</div>
    </Card>)}
    <Pager previous={pages.length > 1} next={!!next} onPrevious={() => setPages(pages.slice(0, -1))} onNext={() => next && setPages([...pages, next])} />
    <Modal open={!!selected} title={`Terminate ${selected?.name ?? ""}?`} onClose={() => !terminate.isPending && setSelected(undefined)}>
      <form className="grid gap-4" onSubmit={(event) => {
        event.preventDefault();
        if (!selected || terminate.isPending) return;
        terminate.mutate({ restaurantId: selected.restaurantId, note: value(new FormData(event.currentTarget), "note") }, { onSuccess: () => { setNotice(`${selected.name}: access terminated.`); setSelected(undefined); } });
      }}>
        <p className="text-sm">Access ends immediately, including any time remaining. Any pending payment request will be closed. This does not delete data or issue a refund.</p>
        <Field label="Reason"><Input name="note" required minLength={3} maxLength={300} /></Field>
        {terminate.error && <ErrorBox message={errorMessage(terminate.error)} />}
        <div className="flex flex-wrap gap-2"><Btn type="submit" variant="danger" disabled={terminate.isPending}>{terminate.isPending ? "Terminating…" : "Confirm termination"}</Btn><Btn type="button" variant="secondary" disabled={terminate.isPending} onClick={() => setSelected(undefined)}>Cancel</Btn></div>
      </form>
    </Modal>
  </section>;
}

function Pager({ previous, next, onPrevious, onNext }: { previous: boolean; next: boolean; onPrevious: () => void; onNext: () => void }) {
  if (!previous && !next) return null;
  return <div className="flex gap-2"><Btn variant="secondary" size="sm" disabled={!previous} onClick={onPrevious}>Previous</Btn><Btn variant="secondary" size="sm" disabled={!next} onClick={onNext}>Next</Btn></div>;
}

function Plan() {
  const query = useReviewPlan();
  const [saved, setSaved] = useState(false);
  if (query.isLoading) return <Loading />;
  if (query.isError) return <ErrorBox message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  if (!query.data) return null;
  return <Card className="max-w-xl"><h2 className="font-display text-2xl">Annual plan</h2>
    <p className="my-3 text-sm text-[var(--hk-muted)]">Changes apply to new payment requests. Requests already submitted keep their quoted price. Coordinate any price or QR change with owners who may already have paid.</p>
    {saved && <output className="mb-3 block text-sm font-semibold">Bank QR and pricing settings saved.</output>}
    <PlanForm key={query.data.version} plan={query.data} onSave={() => setSaved(true)} />
  </Card>;
}

function PlanForm({ plan, onSave }: { plan: { amountCents: number; version: number; qrPng: string | null; recipientName: string | null }; onSave: () => void }) {
  const { updatePlan } = useReviewActions();
  const [action, setAction] = useState<"keep" | "replace" | "remove">("keep");
  const [localError, setLocalError] = useState("");
  const [reading, setReading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reading || updatePlan.isPending) return;
    const fields = new FormData(event.currentTarget);
    setLocalError(""); setReading(true);
    try {
      let qr: { action: "keep" } | { action: "remove" } | { action: "replace"; image: string; recipientName: string } = action === "remove" ? { action: "remove" } : { action: "keep" };
      if (action === "replace") {
        const file = fields.get("image");
        let image = plan.qrPng;
        if (file instanceof File && file.size > 0) {
          if (file.size > 512 * 1024) throw new Error("Choose a PNG or JPEG no larger than 512 KB.");
          const bytes = new Uint8Array(await file.arrayBuffer());
          let binary = "";
          for (const byte of bytes) binary += String.fromCharCode(byte);
          image = btoa(binary);
        }
        if (!image) throw new Error("Choose a bank QR image.");
        qr = { action, image, recipientName: value(fields, "recipient") };
      }
      await updatePlan.mutateAsync({ version: plan.version, amountCents: paisa(value(fields, "price")), qr });
      onSave();
    } catch (e) { setLocalError(errorMessage(e)); }
    finally { setReading(false); }
  }
  return <form className="grid gap-4" onSubmit={submit}>
    {plan.qrPng ? <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[var(--hk-line)] p-3"><img src={`data:image/png;base64,${plan.qrPng}`} className="size-24 object-contain" alt="Current bank payment QR" /><p className="text-sm">Current recipient: <strong>{plan.recipientName}</strong></p></div> : <p className="text-sm"><StatusBadge tone="warn">QR not configured · New payments paused</StatusBadge></p>}
    <Field label="Annual price (NPR)"><Input name="price" type="number" step="0.01" min="1" max="1000000" defaultValue={(plan.amountCents / 100).toFixed(2)} required /></Field>
    <Field label="Bank QR action"><Select value={action} onChange={(event) => setAction(event.currentTarget.value as typeof action)}>
      <option value="keep">{plan.qrPng ? "Keep current bank details" : "Leave payment instructions hidden"}</option><option value="replace">{plan.qrPng ? "Edit recipient or replace QR" : "Upload bank QR"}</option>{plan.qrPng && <option value="remove">Remove QR and pause new submissions</option>}
    </Select></Field>
    {action === "replace" && <>
      <Field label="Bank recipient name"><Input name="recipient" defaultValue={plan.recipientName ?? ""} minLength={2} maxLength={100} required /></Field>
      <Field label={plan.qrPng ? "Replacement QR image (optional)" : "Bank QR image"}><Input name="image" type="file" accept="image/png,image/jpeg" required={!plan.qrPng} className="py-2" /></Field>
      <p className="text-sm text-[var(--hk-muted)]">Use a clear, cropped PNG or JPEG at least 128 × 128 and at most 512 KB. Scan the saved image to check that it opens the right bank recipient.</p>
    </>}
    {action === "remove" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" required aria-label="Hide the QR and pause new submissions" /> Hide the QR and pause new submissions.</label>}
    {localError && <ErrorBox message={localError} />}
    <Btn type="submit" disabled={reading || updatePlan.isPending}>{reading || updatePlan.isPending ? "Saving…" : "Save settings"}</Btn>
  </form>;
}
