import { FormEvent, useId, useState } from "react";
import { Context, Option, ValueItem, ValuesPage } from "../../api/client";
import { Button } from "../ui";
import { useReview } from "./ReviewContext";

const ROLES = [["tenant", "Tenant"], ["landlord", "Landlord"], ["applicant", "Applicant"], ["buyer", "Buyer"],
  ["vendor", "Vendor"], ["guarantor", "Guarantor"], ["contractor", "Contractor"]];

const ukDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : null);

/** Who the contact is: everything a reviewer needs to recognise them. */
export function ContactDetails({ c, compact = false }: { c: Context | Omit<Context, "other">; compact?: boolean }) {
  const bits = [
    c.phones.length ? `☎ ${c.phones.join(", ")}` : null,
    c.emails.length ? `✉ ${c.emails.join(", ")}` : null,
    c.address ? `⌂ ${c.address}` : null,
    c.role ? `Type: ${c.role}` : null,
    c.created ? `Added ${ukDate(c.created)}` : null,
  ].filter(Boolean) as string[];
  return (
    <div className="min-w-0 text-sm">
      <p className="text-slate-900">
        <span className="font-semibold">{c.name || c.read_as || "(no name)"}</span>
        <span className="text-slate-600"> · Ref {c.reference ?? "–"} · row {c.row.toLocaleString("en-GB")}</span>
      </p>
      {bits.length > 0 && <p className="mt-0.5 break-words text-slate-600">{bits.join("   ·   ")}</p>}
      {!compact && c.notes && <p className="mt-0.5 line-clamp-2 break-words text-xs text-slate-500">Notes: {c.notes}</p>}
    </div>
  );
}

function ValueEditor({ kind, initial, onSave, onCancel, label }: {
  kind: ValuesPage["field_kind"]; initial: string; onSave: (v: string) => Promise<string | null>; onCancel: () => void; label: string;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(await onSave(value));
    setBusy(false);
  };
  const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2";
  return (
    <form onSubmit={submit} className="mt-3 rounded-lg bg-slate-50 p-3">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{kind === "name" ? "Correct name" : label}</label>
      <div className="flex flex-wrap items-start gap-2">
        <div className="w-full min-w-0 sm:w-auto sm:min-w-[14rem] sm:grow">
          {kind === "role" ? (
            <select id={id} value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} bg-white`}>
              <option value="">Choose…</option>
              {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          ) : (
            <input id={id} type={kind === "date" ? "date" : kind === "email" ? "email" : "text"} value={value}
              onChange={(e) => setValue(e.target.value)} className={inputCls} autoFocus
              placeholder={kind === "name" ? "e.g. Mr John Smith or Mr & Mrs Smith" : kind === "phone" ? "e.g. 07700 900123" : kind === "postcode" ? "e.g. SW1A 1AA" : ""} />
          )}
          {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
        </div>
        <Button type="submit" disabled={!value.trim() || busy}>Save</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** One value to review: the contact, our recommendation with its reason, and every choice with a preview. */
export function ItemRow({ item, options, code, kind, selectable, selected, onSelect }: {
  item: ValueItem; options: Option[]; code: string; kind: ValuesPage["field_kind"];
  selectable?: boolean; selected?: boolean; onSelect?: (v: boolean) => void;
}) {
  const { decide, bringBack } = useReview();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = item.recommendation;
  const editOpt = options.find((o) => o.id === "edit" || o.id === "edit_value");
  const choices = options.filter((o) => o.id !== "edit" && o.id !== "edit_value");
  const act = async (action: string, value?: string) => {
    setBusy(true);
    setError(null);
    const r = await decide({ code, action, fingerprints: [item.fingerprint], value });
    setBusy(false);
    if (!r.ok) { setError(r.error); return r.error; }
    setEditing(false);
    return null;
  };
  const decidedLabel = item.decision ? `${item.decision.label}${item.decision.value ? `: ${kind === "date" ? ukDate(item.decision.value) : item.decision.value}` : ""}` : null;
  const recIsEdit = rec && (rec.action === "edit" || rec.action === "edit_value");
  return (
    <li className={`py-4 ${item.decision ? "opacity-90" : ""}`}>
      <div className="flex gap-3">
        {selectable && (
          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 sm:h-4 sm:w-4" checked={!!selected} onChange={(e) => onSelect?.(e.target.checked)}
            aria-label={`Select ${item.value || "this item"}`} />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-amber-50 px-2 py-1 font-mono text-sm text-slate-900 ring-1 ring-amber-200">{item.value === "" ? "(blank)" : item.value}</span>
            {item.records > 1 && <span className="text-xs text-slate-600">same value on {item.records} contacts</span>}
            {decidedLabel && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                ✓ {item.decision!.source === "ai" ? "Decided by AI" : item.decision!.source === "rule" ? "Decided by our rules" : "Decided"}: {decidedLabel}
              </span>
            )}
          </div>
          {item.context && <ContactDetails c={item.context} />}
          {item.context?.other && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Matches this contact</p>
              <ContactDetails c={item.context.other} compact />
            </div>
          )}
          {item.decision?.reason && item.decision.source !== "person" && (
            <p className={`rounded-lg px-3 py-2 text-sm ring-1 ${item.decision.source === "ai" ? "bg-violet-50 text-violet-950 ring-violet-200" : "bg-emerald-50 text-emerald-950 ring-emerald-200"}`}>
              <span className="font-semibold">{item.decision.source === "ai" ? "Why the AI chose this:" : "Why:"}</span> {item.decision.reason}
            </p>
          )}
          {item.ai_note && !item.decision && (
            <div className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-950 ring-1 ring-violet-200">
              <p>
                <span className="font-semibold">{item.ai_note.suggestion ? `AI suggestion: ${item.ai_note.suggestion}.` : "The AI left this for you."}</span>{" "}
                {item.ai_note.reason}{item.ai_note.why_not ? <span className="text-violet-800"> ({item.ai_note.why_not.replace(/\.$/, "")})</span> : null}
              </p>
              {item.ai_note.action && (item.ai_note.action !== "edit" && item.ai_note.action !== "edit_value" || item.ai_note.value) && (
                <Button variant="secondary" className="mt-2 max-sm:w-full" disabled={busy}
                  onClick={() => act(item.ai_note!.action!, item.ai_note!.value ?? undefined)}>Use the AI's suggestion</Button>
              )}
            </div>
          )}
          {rec && !item.decision && (
            <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-950 ring-1 ring-sky-200">
              <span className="font-semibold">Recommended: {rec.label}{rec.value && recIsEdit ? ` → ${kind === "date" ? ukDate(rec.value) : rec.value}` : ""}.</span> {rec.reason}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {item.decision ? (
              <>
                <Button variant="secondary" className="max-sm:w-full" disabled={busy} onClick={async () => { setBusy(true); const r = await bringBack(code, [item.fingerprint]); setBusy(false); if (!r.ok) setError(r.error); }}>
                  Change this decision
                </Button>
              </>
            ) : (
              <>
                {rec && recIsEdit && rec.value && (
                  <Button disabled={busy} className="max-sm:w-full" onClick={() => act(rec.action, rec.value!)}>Use “{kind === "date" ? ukDate(rec.value) : rec.value}”</Button>
                )}
                {choices.map((o) => {
                  const preview = item.previews[o.id];
                  const isRec = rec?.action === o.id;
                  return (
                    <Button key={o.id} variant={isRec ? "primary" : "secondary"} disabled={busy} onClick={() => act(o.id)}
                      className="flex-col !items-start !gap-0 text-left max-sm:w-full">
                      <span>{o.label}</span>
                      {preview && <span className={`text-xs font-normal ${isRec ? "text-white/85" : "text-slate-600"}`}>→ {preview}</span>}
                    </Button>
                  );
                })}
                {editOpt && <Button variant="ghost" onClick={() => setEditing(!editing)}>{editOpt.label}</Button>}
              </>
            )}
          </div>
          {editing && editOpt && (
            <ValueEditor kind={kind} label={editOpt.label}
              initial={rec?.value && recIsEdit ? rec.value : kind === "name" || kind === "date" || kind === "role" ? "" : item.value}
              onSave={(v) => act(editOpt.id, v)} onCancel={() => setEditing(false)} />
          )}
          {error && !editing && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </li>
  );
}
