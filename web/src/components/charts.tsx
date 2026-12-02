/**
 * Small, dependency-free charts built to the data-viz method:
 * - stat tiles for headline numbers, a tall segmented bar for one whole split into parts,
 *   ranked horizontal bars for comparing parts, meters for a ratio against a whole
 * - thin marks (<=24px bars), 4px rounded data-ends, square at the baseline, 2px surface gaps
 * - text always in text ink (never the series colour); colour never carries meaning alone
 * - every mark has a hover AND keyboard-focus tooltip, and every value is also printed as text
 */
import { ReactNode, useRef, useState } from "react";

export const COLORS = {
  // validated single hue (sequential blue, step 450) and its light track step (100)
  series: "#257de0",
  track: "#cce3fd",
  // fixed status palette - always shown with an icon + label
  good: "#0aac23",
  warning: "#fbb315",
  info: "#257de0",
  neutral: "#a3a3a3",
  serious: "#f18a59",
  ink: "#191919",
  inkSecondary: "#666666",
  fillInk: "#0b0b0b", // label ink inside fills (meets WCAG AA on every fill used here)
};

const fmt = (n: number) => n.toLocaleString("en-GB");
const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);

// ---------------------------------------------------------------- tooltip
type Tip = { x: number; y: number; value: string; label: string } | null;

function useTooltip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  const show = (el: HTMLElement, value: string, label: string) => {
    const host = ref.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!host) return;
    setTip({ x: r.left - host.left + r.width / 2, y: r.top - host.top, value, label });
  };
  const handlers = (value: string, label: string) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => show(e.currentTarget, value, label),
    onFocus: (e: React.FocusEvent<HTMLElement>) => show(e.currentTarget, value, label),
    onMouseLeave: () => setTip(null),
    onBlur: () => setTip(null),
    // Touch screens have no hover: a tap shows the tooltip and a second tap hides it.
    onClick: (e: React.MouseEvent<HTMLElement>) => { if (tip?.label === label) setTip(null); else show(e.currentTarget, value, label); },
  });
  const node = tip && (
    <div role="presentation" className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-black/10 bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left: tip.x, top: tip.y - 8 }}>
      <div className="text-sm font-semibold text-[#191919]">{tip.value}</div>
      <div className="text-[#666666]">{tip.label}</div>
    </div>
  );
  return { ref, handlers, node };
}

// ---------------------------------------------------------------- stat tile
export function StatTile({ label, value, sub, icon, tone }: {
  label: string; value: number | string; sub?: ReactNode; icon?: ReactNode; tone?: "good" | "warning" | "neutral";
}) {
  const ring = tone === "warning" ? "border-amber-300" : tone === "good" ? "border-emerald-200" : "border-slate-200";
  return (
    <div className={`relative rounded-xl border bg-white p-3 shadow-sm sm:p-4 ${ring}`}>
      {icon && <span aria-hidden className="absolute right-3 top-3 text-slate-400 sm:right-4 sm:top-4">{icon}</span>}
      <p className="pr-6 text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">{typeof value === "number" ? fmt(value) : value}</p>
      {sub && <div className="mt-1 text-xs text-slate-600 sm:text-sm">{sub}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- tall segmented bar (one whole, <=6 parts)
export type Part = { key: string; label: string; value: number; color: string; icon: ReactNode };

export function SegmentedBar({ parts, total, title }: { parts: Part[]; total?: number; title: string }) {
  const sum = total ?? parts.reduce((a, p) => a + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  const { ref, handlers, node } = useTooltip();
  return (
    <figure className="m-0">
      <div ref={ref} className="relative">
        <ul className="flex h-7 w-full gap-[2px] overflow-visible" aria-label={title}>
          {shown.map((p) => {
            const share = pct(p.value, sum);
            const wide = share >= 9;
            return (
              <li key={p.key} tabIndex={0} aria-label={`${p.label}: ${fmt(p.value)} (${share}%)`}
                {...handlers(`${fmt(p.value)} · ${share}%`, p.label)}
                className="flex min-w-[4px] items-center rounded px-2 text-xs font-semibold outline-offset-2 transition-[filter] hover:brightness-110 focus:brightness-110"
                style={{ flexGrow: p.value, flexBasis: 0, background: p.color, color: COLORS.fillInk }}>
                {wide ? `${share}%` : ""}
              </li>
            );
          })}
        </ul>
        {node}
      </div>
      <figcaption className="mt-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2">
              <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: p.color }} />
              <span aria-hidden className="text-slate-500">{p.icon}</span>
              <span>{p.label}</span>
              <span className="font-semibold text-slate-900">{fmt(p.value)}</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- ranked horizontal bars (one hue)
export function RankedBars({ items, title, unit = "" }: { items: { label: string; value: number }[]; title: string; unit?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const { ref, handlers, node } = useTooltip();
  return (
    <div ref={ref} className="relative">
      <ul className="space-y-3" aria-label={title}>
        {items.map((i) => (
          <li key={i.label} className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:gap-4">
            <span className="text-sm text-slate-700">{i.label}</span>
            <span className="flex items-center gap-2">
              <span role="img" tabIndex={0} aria-label={`${i.label}: ${fmt(i.value)}${unit}`} {...handlers(`${fmt(i.value)}${unit}`, i.label)}
                className="block h-3 rounded-r transition-[filter] hover:brightness-110 focus:brightness-110"
                style={{ width: `${Math.max(1.5, (i.value / max) * 85)}%`, background: COLORS.series }} />
              <span className="text-sm font-semibold tabular-nums text-slate-900">{fmt(i.value)}{unit}</span>
            </span>
          </li>
        ))}
      </ul>
      {node}
    </div>
  );
}

// ---------------------------------------------------------------- meter (one ratio against a whole)
export function Meter({ value, total, label, done }: { value: number; total: number; label: string; done?: boolean }) {
  const share = total > 0 ? Math.min(100, (value / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm text-slate-700">
        <span>{label}</span>
        <span className="font-semibold text-slate-900">{fmt(value)} of {fmt(total)}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: COLORS.track }}
        role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
        <div className="h-full rounded-full transition-all" style={{ width: `${share}%`, background: done ? COLORS.good : COLORS.series }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- meter list (a ratio per named row)
export function MeterList({ rows, title }: { rows: { label: string; sub?: string; value: number; total: number }[]; title: string }) {
  const { ref, handlers, node } = useTooltip();
  return (
    <div ref={ref} className="relative">
      <ul className="space-y-3" aria-label={title}>
        {rows.map((r) => {
          const share = pct(r.value, r.total);
          return (
            <li key={r.label + (r.sub ?? "")} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.5rem] items-center gap-3">
              <span className="min-w-0 text-sm">
                <span className="block truncate text-slate-800">{r.label}</span>
                {r.sub && <span className="block truncate text-xs text-slate-500">{r.sub}</span>}
              </span>
              <span role="img" tabIndex={0} aria-label={`${r.label}: ${share}% filled in (${fmt(r.value)} of ${fmt(r.total)})`}
                {...handlers(`${share}% filled in`, `${fmt(r.value)} of ${fmt(r.total)} rows`)}
                className="block h-2 overflow-hidden rounded-full" style={{ background: COLORS.track }}>
                <span className="block h-full rounded-full" style={{ width: `${share}%`, background: COLORS.series }} />
              </span>
              <span className="text-right text-sm font-semibold tabular-nums text-slate-900">{Math.round(share)}%</span>
            </li>
          );
        })}
      </ul>
      {node}
    </div>
  );
}

// ---------------------------------------------------------------- thin segmented bar (inside list rows; no text)
export function ThinBar({ parts, label }: { parts: { value: number; color: string; name: string }[]; label: string }) {
  const sum = parts.reduce((a, p) => a + p.value, 0);
  if (!sum) return null;
  return (
    <div className="flex h-2 w-full gap-[2px]" role="img" aria-label={label}>
      {parts.filter((p) => p.value > 0).map((p) => (
        <span key={p.name} className="block h-full rounded-full" style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- icons (inline, decorative)
export const Icon = {
  check: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M3 8.5l3.2 3L13 4.5" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  note: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="2" width="10" height="12" rx="1.5" /><path d="M5.5 6h5M5.5 9h5M5.5 12h3" strokeLinecap="round" /></svg>,
  wait: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" strokeLinecap="round" /></svg>,
  out: <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="8" cy="8" r="6" /><path d="M5 8h6" strokeLinecap="round" /></svg>,
  people: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="7" cy="7" r="3" /><path d="M2 17c0-3 2.2-5 5-5s5 2 5 5" /><circle cx="14" cy="6" r="2.3" /><path d="M13 11.5c2.6 0 5 1.6 5 4.5" /></svg>,
  sparkle: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 2v4M10 14v4M2 10h4M14 10h4M4.5 4.5l2.5 2.5M13 13l2.5 2.5M15.5 4.5L13 7M7 13l-2.5 2.5" strokeLinecap="round" /></svg>,
  folder: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2.5 5.5a1.5 1.5 0 011.5-1.5h4l2 2h6a1.5 1.5 0 011.5 1.5v7a1.5 1.5 0 01-1.5 1.5H4a1.5 1.5 0 01-1.5-1.5z" /></svg>,
  file: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 2.5h6l4 4V17a.5.5 0 01-.5.5h-9A.5.5 0 015 17z" /><path d="M11 2.5V7h4" /></svg>,
};

export function healthParts(h: { ready: number; with_note: number; waiting: number; left_out: number }): Part[] {
  return [
    { key: "ready", label: "Ready", value: h.ready, color: COLORS.good, icon: Icon.check },
    { key: "note", label: "Ready, with a note", value: h.with_note, color: COLORS.info, icon: Icon.note },
    { key: "waiting", label: "Waiting for you", value: h.waiting, color: COLORS.warning, icon: Icon.wait },
    { key: "out", label: "Left out", value: h.left_out, color: COLORS.neutral, icon: Icon.out },
  ];
}
