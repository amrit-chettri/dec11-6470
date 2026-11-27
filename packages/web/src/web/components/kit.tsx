import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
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
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-saffron)] disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-sm",
        variant === "primary" && "bg-[var(--hk-saffron)] text-white hover:bg-[#b05f20]",
        variant === "secondary" && "border border-[var(--hk-line)] bg-white text-[var(--hk-ink)] hover:bg-[#f5efe4]",
        variant === "danger" && "bg-[var(--hk-chili)] text-white hover:bg-[#7e2222]",
        variant === "ghost" && "text-[var(--hk-ink)] hover:bg-[#f1e9db]",
        className,
      )}
    />
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("rounded-xl border border-[var(--hk-line)] bg-white p-5 shadow-[0_1px_0_rgba(43,29,20,0.04)]", className)}>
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
  "h-10 w-full rounded-lg border border-[var(--hk-line)] bg-white px-3 text-sm outline-none focus:border-[var(--hk-saffron)] focus:ring-2 focus:ring-[#c8702a33]";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(inputCls, props.className)} />;
}

export type TableStatusKey = "available" | "occupied" | "reserved";
const STATUS: Record<TableStatusKey, { label: string; text: string; bg: string; dot: string }> = {
  available: { label: "Available", text: "#2F855A", bg: "#E6F4EC", dot: "#2F855A" },
  occupied: { label: "Occupied", text: "#C53030", bg: "#FDECEC", dot: "#C53030" },
  reserved: { label: "Reserved", text: "#DD6B20", bg: "#FDF0E4", dot: "#DD6B20" },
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
    neutral: "bg-[#f1e9db] text-[var(--hk-muted)]",
    good: "bg-[#E6F4EC] text-[#2F855A]",
    warn: "bg-[#FDF0E4] text-[#B45309]",
    bad: "bg-[#FDECEC] text-[#C53030]",
  };
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold capitalize", tones[tone])}>{children}</span>;
}

export function Spinner() {
  return <output className="block size-5 animate-spin rounded-full border-2 border-[var(--hk-line)] border-t-[var(--hk-saffron)]" aria-label="Loading" />;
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
    <div className="rounded-xl border border-dashed border-[var(--hk-line)] py-14 text-center">
      <p className="font-display text-lg">{title}</p>
      {hint && <p className="mt-1 text-sm text-[var(--hk-muted)]">{hint}</p>}
    </div>
  );
}

export function Modal({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#2b1d14]/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <h2 className="font-display text-xl">{title}</h2>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

export { formatMoney as money } from "../../api/services/money";
