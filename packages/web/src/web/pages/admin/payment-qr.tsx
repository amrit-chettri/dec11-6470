import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AdminLayout } from "../../components/admin-layout";
import { Btn, Card, ErrorBox, Field, Input, Loading, Modal, StatusBadge } from "../../components/kit";
import { errorMessage } from "../../lib/format";
import { paymentQrQuery, usePaymentQr, useRemovePaymentQr, useSavePaymentQr } from "../../queries/admin-payment-qr";
import { useCurrentRestaurant } from "../../queries/restaurants";

export default function PaymentQr() {
  const restaurant = useCurrentRestaurant();
  return (
    <AdminLayout>
      <p className="hk-kicker mb-2">Dine-in payments</p>
      <h1 className="font-display text-3xl font-bold">Add payment QR</h1>
      <p className="mt-2 max-w-2xl text-sm text-[var(--hk-muted)]">Customers only see this QR after finalizing their combined table bill. This is separate from your platform subscription payment.</p>
      <div className="mt-6">
        {restaurant.isLoading ? <Loading /> : restaurant.data?.role === "owner" ? <PaymentQrSettings key={restaurant.data.id} /> : <ErrorBox message="Only restaurant owners can manage the payment QR." />}
      </div>
    </AdminLayout>
  );
}

function PaymentQrSettings() {
  const qr = usePaymentQr();
  if (qr.isLoading) return <Loading />;
  if (qr.isError) return <ErrorBox message={errorMessage(qr.error)} onRetry={() => qr.refetch()} />;
  return <PaymentQrForm saved={qr.data ?? null} />;
}

function PaymentQrForm({ saved }: { saved: { recipientName: string; qrPng: string } | null }) {
  const save = useSavePaymentQr();
  const remove = useRemovePaymentQr();
  const cache = useQueryClient();
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(saved?.recipientName ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  return (
    <div className="grid max-w-4xl items-start gap-5 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <Card>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          if (!file || busy || remove.isPending) return;
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const image = new Uint8Array(await file.arrayBuffer()).reduce((text, byte) => text + String.fromCharCode(byte), "");
            const details = await save.mutateAsync({ recipientName: name.trim(), image: btoa(image) });
            cache.setQueryData(paymentQrQuery().queryKey, details);
            setName(details.recipientName);
            setFile(null);
            if (picker.current) picker.current.value = "";
            setNotice("Payment QR saved.");
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}>
          <h2 className="font-display text-xl">{saved ? "Replace payment QR" : "Upload payment QR"}</h2>
          <Field label="Payment recipient name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name shown in your payment app" minLength={2} maxLength={100} required />
          </Field>
          <label className="block text-sm font-medium">
            Bank or wallet QR image
            <input ref={picker} aria-label="Bank or wallet QR image" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" aria-describedby="qr-upload-help" className="mt-2 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-[var(--hk-tint)] file:px-3 file:py-2 file:font-semibold" onChange={(e) => {
              const next = e.target.files?.[0] ?? null;
              setNotice("");
              if (next && (!next.size || next.size > 512 * 1024)) {
                setError("Choose a PNG or JPEG no larger than 512 KB.");
                e.currentTarget.value = "";
                setFile(null);
              } else {
                setFile(next);
                setError("");
              }
            }} />
          </label>
          <p id="qr-upload-help" className="text-sm text-[var(--hk-muted)]">PNG or JPEG · at least 128 × 128 pixels · up to 512 KB. Use a clear image of your QR.</p>
          {error && <ErrorBox message={error} />}
          {notice && <output className="block text-sm font-semibold">{notice}</output>}
          <div className="flex flex-wrap gap-2">
            <Btn type="submit" disabled={!file || name.trim().length < 2 || busy || remove.isPending}>{busy ? "Saving…" : "Save payment QR"}</Btn>
            {saved && <Btn type="button" variant="secondary" disabled={busy || remove.isPending} onClick={() => { remove.reset(); setConfirmRemove(true); }}>Remove QR</Btn>}
          </div>
        </form>
      </Card>
      <Card>
        <h2 className="font-display mb-3 text-xl">Current QR</h2>
        {saved ? <>
          <StatusBadge tone="good">Active</StatusBadge>
          <img src={`data:image/png;base64,${saved.qrPng}`} alt="Current restaurant payment QR" className="mt-3 w-full rounded-lg bg-white p-2" />
          <p className="mt-2 break-words text-sm font-semibold">{saved.recipientName}</p>
        </> : <p className="text-sm text-[var(--hk-muted)]">No QR set. Guests will be directed to pay at the counter.</p>}
        <p className="mt-3 text-sm text-[var(--hk-muted)]">Changes apply to future finalized bills. Already finalized bills keep their original payment details until closed.</p>
      </Card>
      <Modal open={confirmRemove} title="Remove payment QR?" onClose={() => { if (!remove.isPending) setConfirmRemove(false); }}>
        <p className="text-sm text-[var(--hk-muted)]">Future finalized bills will direct guests to pay at the counter.</p>
        {remove.isError && <div className="mt-3"><ErrorBox message={errorMessage(remove.error)} /></div>}
        <div className="mt-5 flex justify-end gap-2">
          <Btn variant="secondary" disabled={remove.isPending} onClick={() => setConfirmRemove(false)}>Cancel</Btn>
          <Btn variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: () => {
            cache.setQueryData(paymentQrQuery().queryKey, null);
            setConfirmRemove(false);
            setError("");
            setNotice("Payment QR removed.");
          } })}>{remove.isPending ? "Removing…" : "Remove QR"}</Btn>
        </div>
      </Modal>
    </div>
  );
}
