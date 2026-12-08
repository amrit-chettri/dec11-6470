import type { FormEvent } from "react";
import { Link } from "wouter";
import { AccountCard, accountLink } from "../../components/admin-access";
import { Btn, ErrorBox, Field, Input, Loading, money, StatusBadge } from "../../components/kit";
import { authClient } from "../../lib/auth";
import { errorMessage } from "../../lib/format";
import { useBillingStatus, useSubmitPayment } from "../../queries/billing";
import { useCurrentRestaurant } from "../../queries/restaurants";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kathmandu" });
const labels = { active: "Active", grandfathered: "Existing access", pending: "Access locked", expired: "Expired", terminated: "Access terminated" };

export default function Billing() {
  const current = useCurrentRestaurant();
  const isOwner = current.data?.role === "owner";
  const billing = useBillingStatus(isOwner);
  const submit = useSubmitPayment();
  const data = billing.data;
  const state = data?.state ?? current.data?.access;
  const unlocked = state === "active" || state === "grandfathered";
  const plan = data?.plan;
  const request = data?.request;
  function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan?.qrPng || submit.isPending) return;
    const fields = new FormData(event.currentTarget);
    submit.mutate({ planVersion: plan.version, reference: String(fields.get("reference")) });
  }
  return (
    <AccountCard title={current.data?.name ?? "Restaurant billing"} subtitle="Annual access · Manual bank QR verification">
      {state && <div className="mt-4"><StatusBadge>{state === "pending" && request?.status === "pending" ? "Payment under review" : labels[state]}</StatusBadge></div>}
      {!isOwner ? <p className="mt-4 text-sm">Contact your restaurant owner to manage payment or renew access.</p> : (
        <>
          {billing.isLoading && <div className="mt-4"><Loading label="Loading payment details…" /></div>}
          {billing.isError && <div className="mt-4"><ErrorBox message={errorMessage(billing.error)} onRetry={() => billing.refetch()} /></div>}
          {data?.paidUntil && state !== "terminated" && <p className="mt-4 text-sm">{unlocked ? "Access until" : "Access expired on"} {date.format(data.paidUntil)} (Nepal time).</p>}
          {state === "grandfathered" && <p className="mt-4 text-sm">No payment is required for this restaurant.</p>}
          {state === "terminated" && <p className="mt-4 text-sm">Contact the platform operator. Do not send another payment.</p>}
          {request?.status === "pending" && <div className="mt-4 rounded-lg border border-[var(--hk-line)] p-4 text-sm"><strong>Awaiting verification</strong><p className="mt-1">We’ll unlock or renew access after confirming {money(request.amountCents)} reached our bank. Do not pay again.</p><p className="mt-2 break-all">Transaction ID: {request.submittedReference}</p></div>}
          {request?.status === "rejected" && <div className="mt-4"><ErrorBox message={`Previous payment rejected: ${request.reviewNote ?? "Contact the platform operator."}`} /></div>}
          {plan && (
            <section className="mt-5 border-t border-[var(--hk-line)] pt-4">
              <h2 className="font-display text-xl font-semibold">{money(plan.amountCents)} per year</h2>
              {!plan.qrPng ? <p className="mt-2 text-sm text-[var(--hk-muted)]">Bank QR isn’t available yet. Do not send payment until it’s shown here.</p> : (
                <>
                  <p className="mt-2 text-sm">Scan the bank QR and confirm the recipient is <strong>{plan.recipientName}</strong>. Then submit the transaction ID from your bank receipt.</p>
                  <img src={`data:image/png;base64,${plan.qrPng}`} alt={`Bank payment QR for ${plan.recipientName}`} className="mx-auto my-4 max-h-72 w-full max-w-72 object-contain" />
                  <a download="bank-payment-qr.png" href={`data:image/png;base64,${plan.qrPng}`} className={`${accountLink} text-sm`}>Download QR</a>
                  <form onSubmit={submitPayment} className="mt-4 grid gap-3" key={plan.version}>
                    <Field label="Bank transaction ID"><Input name="reference" required minLength={5} maxLength={80} autoComplete="off" /></Field>
                    {submit.isError && <ErrorBox message={errorMessage(submit.error)} onRetry={() => { submit.reset(); void billing.refetch(); }} />}
                    <Btn type="submit" disabled={submit.isPending}>{submit.isPending ? "Submitting…" : "Submit for verification"}</Btn>
                  </form>
                </>
              )}
            </section>
          )}
        </>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
        {unlocked && <Link href="/admin" className={accountLink}>Open dashboard</Link>}
        <Link href="/admin/restaurants" className={accountLink}>Switch restaurant</Link>
        <button type="button" className={accountLink} onClick={async () => { await authClient.signOut(); window.location.assign("/admin/login"); }}>Sign out</button>
      </div>
    </AccountCard>
  );
}
