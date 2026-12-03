// GENERATED from shared/format.ts by scripts/sync-shared.mjs – edit the original, then run: node scripts/sync-shared.mjs
/** Wording and number/date formatting shared by the website and the phone app (UK English). */
export const n = (v: number) => v.toLocaleString("en-GB");
export const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`;
/** 2019-05-17 → 17/05/2019 */
export const ukDate = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : null);
export const longDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const isEdit = (a: string | null | undefined) => a === "edit" || a === "edit_value";

/** 17/05/2019 (or 17-5-2019, 17.05.19) → 2019-05-17; null if it isn't a real date. */
export function parseUkDate(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/);
  if (!m) return null;
  const d = +m[1], mo = +m[2];
  let y = +m[3];
  if (m[3].length === 2) y += y > 40 ? 1900 : 2000;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const STATUS_TEXT: Record<string, string> = {
  checking: "Checking the file", mapping: "Needs columns matching", questions: "Ready to confirm", processing: "Processing",
  review: "Ready for review", exporting: "Creating import files", done: "Import files ready", failed: "Problem with this file",
};
export const BUSY = ["checking", "processing", "exporting"];

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "12 days ago" */
export function ago(iso: string, now: number = Date.now()): string {
  const mins = Math.round((now - Date.parse(iso)) / 60_000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
