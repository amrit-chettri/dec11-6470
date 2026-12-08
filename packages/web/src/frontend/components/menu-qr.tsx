import { Download, QrCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { storefrontMenu } from "../lib/storefront";
import { Btn, ErrorBox, Loading, Modal } from "./kit";

export function MenuQr({ restaurantId, restaurantName }: { restaurantId: number; restaurantName: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const url = new URL(storefrontMenu(restaurantId), window.location.origin).href;

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  function close() {
    restoreFocus.current = true;
    setOpen(false);
  }

  return <>
    <button ref={trigger} type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-sm text-xs font-semibold text-[var(--hk-blue)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 md:mt-2">
      <QrCode size={15} aria-hidden="true" /> Generate menu QR
    </button>
    <Modal open={open} title="Customer menu QR" onClose={close}>
      {open && <QrPreview url={url} restaurantId={restaurantId} restaurantName={restaurantName} onClose={close} />}
    </Modal>
  </>;
}

function QrPreview({ url, restaurantId, restaurantName, onClose }: { url: string; restaurantId: number; restaurantName: string; onClose: () => void }) {
  const [png, setPng] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void import("qrcode").then(({ default: QRCode }) => QRCode.toDataURL(url, {
      errorCorrectionLevel: "M",
      margin: 4,
      scale: 24,
      color: { dark: "#000000", light: "#ffffff" },
    })).then((image) => {
      if (!cancelled) setPng(image);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [url]);

  return <div className="grid gap-4">
    <p className="text-sm text-[var(--hk-muted)]">Customers can scan this code to open the menu for <strong className="text-[var(--hk-ink)]">{restaurantName}</strong>. Download it to print or share.</p>
    {png ? <img src={png} alt={`QR code for the ${restaurantName} menu`} width={240} height={240} className="mx-auto h-auto w-56 max-w-full bg-white [image-rendering:pixelated]" />
      : failed ? <ErrorBox message="Could not generate the QR code. Close this window and try again." />
      : <Loading label="Generating QR code…" />}
    <a href={url} target="_blank" rel="noreferrer" className="break-all text-sm text-[var(--hk-blue)] underline underline-offset-4">{url}</a>
    <div className="flex flex-wrap justify-end gap-2">
      <Btn type="button" variant="secondary" onClick={onClose}>Close</Btn>
      {png && <a href={png} download={`restaurant-${restaurantId}-menu-qr.png`} className="hk-action inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
        <Download size={16} aria-hidden="true" /> Download PNG
      </a>}
    </div>
  </div>;
}