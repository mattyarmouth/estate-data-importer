import { ReactNode, useEffect, useId, useRef } from "react";

export function Button({ children, variant = "primary", className = "", ...props }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300 disabled:text-slate-600",
    secondary: "bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400",
    ghost: "text-brand-700 hover:bg-brand-50 disabled:text-slate-400",
    danger: "bg-red-700 text-white hover:bg-red-800",
  }[variant];
  return (
    <button className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm sm:min-h-0 font-semibold motion-safe:transition-colors disabled:cursor-not-allowed ${styles} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 ${className}`}>{children}</section>;
}

export function Alert({ kind = "info", children, title }: { kind?: "info" | "warning" | "error" | "success"; children: ReactNode; title?: string }) {
  const s = {
    info: "border-sky-200 bg-sky-50 text-sky-900",
    warning: "border-amber-300 bg-amber-50 text-amber-900",
    error: "border-red-300 bg-red-50 text-red-900",
    success: "border-emerald-300 bg-emerald-50 text-emerald-900",
  }[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`rounded-lg border p-4 text-sm ${s}`}>
      {title && <p className="mb-1 font-semibold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function ProgressBar({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div>
      <div className="mb-2 flex justify-between text-sm text-slate-700">
        <span>{label}</span>
        <span>{total > 0 ? `${done.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} rows (${pct}%)` : `${done.toLocaleString("en-GB")} rows read`}</span>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${total > 0 ? pct : 15}%` }} />
      </div>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-slate-600" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function Dialog({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-slate-900/40 sm:p-4 sm:pt-16" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {/* On a phone the dialog fills the screen like a native sheet; on bigger screens it floats. */}
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id}
        className={`flex min-h-full w-full flex-col bg-white px-4 pb-safe shadow-xl outline-none sm:min-h-0 sm:rounded-xl sm:p-6 ${wide ? "sm:max-w-4xl" : "sm:max-w-lg"}`}>
        <div className="sticky top-0 z-20 -mx-4 mb-4 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-2 sm:static sm:mx-0 sm:items-start sm:border-0 sm:p-0">
          <h2 id={id} className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 sm:h-8 sm:w-8" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const STEPS = ["Upload", "Match columns", "Confirm", "Process", "Review", "Download"];
export function stepIndex(status: string): number {
  return ({ checking: 0, mapping: 1, questions: 2, processing: 3, review: 4, exporting: 5, done: 5 } as Record<string, number>)[status] ?? 0;
}
export function Steps({ current }: { current: number }) {
  return (
    <nav aria-label="Progress" className="mb-6">
      {/* Phones: one line and a thin bar instead of six pills over two rows. */}
      <div className="sm:hidden" aria-hidden>
        <p className="text-sm text-slate-600">Step {current + 1} of {STEPS.length}: <span className="font-semibold text-slate-900">{STEPS[current]}</span>
          {current < STEPS.length - 1 && <span> · next: {STEPS[current + 1]}</span>}</p>
        <div className="mt-2 flex gap-1">
          {STEPS.map((s, i) => <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= current ? "bg-brand-600" : "bg-slate-200"}`} />)}
        </div>
      </div>
      <ol className="flex flex-wrap gap-2 text-sm max-sm:sr-only">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === current ? "step" : undefined}
            className={`flex items-center gap-2 rounded-full px-3 py-1 ${i < current ? "bg-brand-100 text-brand-800" : i === current ? "bg-brand-600 font-semibold text-white" : "bg-slate-100 text-slate-600"}`}>
            <span aria-hidden>{i < current ? "✓" : i + 1}</span> {s}
            {i < current && <span className="sr-only">(done)</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
}
