import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { cn } from "../lib/utils";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
};

export function Btn({ variant = "primary", size = "md", className, ...props }: BtnProps) {
  return (
    <button
      {...props}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-blue)] disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-sm",
        variant === "primary" && "hk-action",
        variant === "secondary" && "hk-secondary",
        variant === "danger" && "bg-[var(--hk-chili)] text-white hover:bg-[#7e2222]",
        variant === "ghost" && "text-[var(--hk-ink)] hover:bg-[var(--hk-selected)]",
        className,
      )}
    />
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("hk-raised rounded-2xl p-5", className)}>
      {children}
    </div>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium text-[var(--hk-ink)]">{label}</span>
      {children}
      {error && <span className="text-xs text-[var(--hk-chili)]">{error}</span>}
    </label>
  );
}

const inputCls =
  "hk-control h-11 w-full rounded-xl border px-3 text-sm focus:border-[var(--hk-blue)] focus:ring-2 focus:ring-[var(--hk-focus-ring)]";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, props.className)} />;
}

type SecretFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: string;
  subject?: string;
};

export function SecretField({ label, subject = "password", id, className, ...props }: SecretFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={inputId} className="font-medium text-[var(--hk-ink)]">{label}</label>
      <div className="relative">
        <Input {...props} id={inputId} type={visible ? "text" : "password"} className={cn("pr-12 [&::-ms-reveal]:hidden", className)} />
        <button
          type="button"
          aria-controls={inputId}
          aria-label={`${visible ? "Hide" : "Show"} ${subject}`}
          disabled={props.disabled}
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-[var(--hk-muted)] hover:text-[var(--hk-ink)] focus-visible:outline-2 focus-visible:outline-[var(--hk-blue)]"
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(inputCls, props.className)} />;
}

export type TableStatusKey = "available" | "occupied" | "reserved";
const STATUS: Record<TableStatusKey, { label: string; text: string; bg: string; dot: string }> = {
  available: { label: "Available", text: "#226344", bg: "#E6F4EC", dot: "#2F855A" },
  occupied: { label: "Occupied", text: "#9b2c2c", bg: "#FDECEC", dot: "#C53030" },
  reserved: { label: "Reserved", text: "#92400e", bg: "#FDF0E4", dot: "#DD6B20" },
};

export function TableStatusPill({ status }: { status: TableStatusKey }) {
  const s = STATUS[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ color: s.text, background: s.bg }}
    >
      <span className="size-1.5 rounded-full" style={{ background: s.dot }} />
      {s.label}
    </span>
  );
}

export function StatusBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad" }) {
  const tones = {
    neutral: "bg-[var(--hk-selected)] text-[var(--hk-muted)]",
    good: "bg-[#E6F4EC] text-[#226344]",
    warn: "bg-[#FDF0E4] text-[#92400e]",
    bad: "bg-[#FDECEC] text-[#9b2c2c]",
  };
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold capitalize", tones[tone])}>{children}</span>;
}

export function Spinner() {
  return <output className="block size-5 animate-spin rounded-full border-2 border-[var(--hk-line)] border-t-[var(--hk-blue)]" aria-label="Loading" />;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-16 justify-center text-sm text-[var(--hk-muted)]">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-[#f3c4c4] bg-[#fdf0f0] p-4 text-sm text-[var(--hk-chili)]" role="alert">
      <span>{message}</span>
      {onRetry && <Btn variant="secondary" size="sm" onClick={onRetry}>Retry</Btn>}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="hk-inset rounded-2xl px-4 py-14 text-center">
      <p className="font-display text-lg">{title}</p>
      {hint && <p className="mt-1 text-sm text-[var(--hk-muted)]">{hint}</p>}
    </div>
  );
}

export function Modal({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = dialog.current;
    if (!node || !open) return;
    if (!node.open) node.showModal();
    return () => { if (node.open) node.close(); };
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="hk-raised no-print m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl p-6 text-[var(--hk-ink)] backdrop:bg-[var(--hk-ink)]/40"
    >
      <h2 id={titleId} className="font-display text-xl">{title}</h2>
      <div className="mt-3">{children}</div>
    </dialog>
  );
}

export { formatMoney as money } from "../../shared/format-money";
