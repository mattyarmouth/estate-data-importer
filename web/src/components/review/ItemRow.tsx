import { FormEvent, useId, useState } from "react";
import { Context, Option, ValueItem, ValuesPage } from "../../api/client";
import { Button } from "../ui";
import { useReview } from "./ReviewContext";

const ROLES = [["tenant", "Tenant"], ["landlord", "Landlord"], ["applicant", "Applicant"], ["buyer", "Buyer"],
  ["vendor", "Vendor"], ["guarantor", "Guarantor"], ["contractor", "Contractor"]];

const ukDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : null);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isEdit = (a: string | null | undefined) => a === "edit" || a === "edit_value";
const FIELD_LABEL: Record<string, string> = {
  name: "Name in the file", date: "Date in the file", email: "Email in the file", phone: "Phone in the file",
  postcode: "Postcode in the file", role: "Contact type in the file",
};

type Person = Context | Omit<Context, "other">;
type Field = { label: string; value: string | null; wide?: boolean };

function fields(c: Person): Field[] {
  return [
    { label: "Phone", value: c.phones.join(", ") || null },
    { label: "Email", value: c.emails.join(", ") || null },
    { label: "Address", value: c.address || null, wide: true },
    { label: "Type", value: c.role ? cap(c.role) : null },
    { label: "Added", value: ukDate(c.created) },
  ];
}

const Missing = () => <span className="italic text-slate-500">None</span>;

/** Who the contact is, as labelled fields: everything a reviewer needs to recognise them. */
export function ContactDetails({ c, showName = true }: { c: Person; showName?: boolean }) {
  return (
    <div className="min-w-0 text-sm">
      {showName && <p className="text-base font-semibold text-slate-900 break-words">{c.name || <span className="italic text-slate-500">No name</span>}</p>}
      {c.read_as && c.read_as !== c.name && <p className="text-slate-700">We'd import it as <span className="font-semibold">{c.read_as}</span></p>}
      {showName && <p className="text-xs text-slate-600">Ref {c.reference ?? "–"} · row {c.row.toLocaleString("en-GB")}</p>}
      <dl className={`${showName || (c.read_as && c.read_as !== c.name) ? "mt-3" : ""} grid gap-x-6 gap-y-1.5 sm:grid-cols-2`}>
        {fields(c).map((f) => (
          <div key={f.label} className={`flex gap-3 ${f.wide ? "sm:col-span-2" : ""}`}>
            <dt className="w-16 shrink-0 text-slate-500">{f.label}</dt>
            <dd className="min-w-0 break-words text-slate-900">{f.value ?? <Missing />}</dd>
          </div>
        ))}
        {c.notes && (
          <div className="flex gap-3 sm:col-span-2">
            <dt className="w-16 shrink-0 text-slate-500">Notes</dt>
            <dd className="min-w-0 line-clamp-2 break-words text-slate-700">{c.notes}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** A possible duplicate: the two contacts side by side, with what they share marked. */
function Comparison({ a, b }: { a: Person; b: Person }) {
  const rows: Field[] = [{ label: "Name", value: a.name || null }, { label: "Ref", value: a.reference }, ...fields(a)];
  const other: (string | null)[] = [b.name || null, b.reference, ...fields(b).map((f) => f.value)];
  return (
    <div className="overflow-hidden rounded-lg ring-1 ring-slate-200">
      <table className="w-full table-fixed text-left text-sm">
        <caption className="sr-only">This contact compared with the one it matches</caption>
        <thead className="bg-slate-50 text-xs text-slate-600">
          <tr>
            <th scope="col" className="w-20 px-3 py-2 font-medium sm:w-24"><span className="sr-only">Field</span></th>
            <th scope="col" className="px-3 py-2 font-semibold">This contact <span className="font-normal">· row {a.row.toLocaleString("en-GB")}</span></th>
            <th scope="col" className="px-3 py-2 font-semibold">Matches this contact <span className="font-normal">· row {b.row.toLocaleString("en-GB")}</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => {
            const same = !!r.value && !!other[i] && r.value.toLowerCase() === other[i]!.toLowerCase();
            return (
              <tr key={r.label} className={same ? "bg-emerald-50/70" : undefined}>
                <th scope="row" className="px-3 py-1.5 align-top font-normal text-slate-500">
                  {r.label}{same && <span className="block text-xs font-semibold text-emerald-800">✓ Same</span>}
                </th>
                <td className="break-words px-3 py-1.5 align-top text-slate-900">{r.value ?? <Missing />}</td>
                <td className="break-words px-3 py-1.5 align-top text-slate-900">{other[i] ?? <Missing />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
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

/** One contact to review: the value in question, who the contact is, one clear suggestion (ours, the AI's, or
 *  both when they agree) and every choice with a preview of what it does. */
export function ItemRow({ item, options, code, kind, selectable, selected, onSelect }: {
  item: ValueItem; options: Option[]; code: string; kind: ValuesPage["field_kind"];
  selectable?: boolean; selected?: boolean; onSelect?: (v: boolean) => void;
}) {
  const { decide, bringBack } = useReview();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const show = (v: string | null) => (kind === "date" ? ukDate(v) : v);
  // A value standing for several contacts can't be given a typed name (it would go to all of them).
  const editOpt = item.shared ? undefined : options.find((o) => isEdit(o.id));
  const choices = options.filter((o) => !isEdit(o.id));
  const labelOf = (id: string) => options.find((o) => o.id === id)?.label ?? id;
  const act = async (action: string, value?: string) => {
    setBusy(true);
    setError(null);
    const r = await decide({ code, action, fingerprints: [item.fingerprint], value });
    setBusy(false);
    if (!r.ok) { setError(r.error); return r.error; }
    setEditing(false);
    return null;
  };

  const d = item.decision;
  const rec = d ? null : item.recommendation;
  const recIsEdit = !!rec && isEdit(rec.action);
  const recValue = recIsEdit ? rec!.value : null;
  const ai = d ? null : item.ai_note;
  const aiActs = !!ai?.action && (!isEdit(ai.action) || (!!ai.value && !item.shared));
  const agree = !!rec && aiActs && ai!.action === rec.action && (ai!.value ?? null) === (recValue ?? null);
  const aiOwn = aiActs && !agree;          // the AI suggests something other than our rules
  const primary = rec ? rec.action : aiActs ? ai!.action : null;
  const aiCaveat = ai?.why_not ? ai.why_not.replace(/\.$/, "") : null;
  const header = kind ? FIELD_LABEL[kind] : item.context?.other ? "Shared with another contact" : "In the file";
  const nameIsValue = kind === "name";
  const ctx = item.context;
  const editFirst = recIsEdit && !recValue;   // we recommend typing the value in, and have nothing to suggest
  const editButton = editOpt && (
    <Button variant={editFirst ? "primary" : "ghost"} className={editFirst ? "max-sm:w-full" : ""}
      aria-expanded={editing} onClick={() => setEditing(!editing)}>{editOpt.label}</Button>
  );

  return (
    <li className={`rounded-lg border bg-white p-3 shadow-sm sm:p-4 ${d ? "border-emerald-200" : "border-slate-200"}`}>
      <div className="flex gap-3">
        {selectable && (
          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 sm:h-4 sm:w-4" checked={!!selected} onChange={(e) => onSelect?.(e.target.checked)}
            aria-label={`Select ${item.value || "this item"}`} />
        )}
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{header}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="break-all rounded-md bg-amber-50 px-2 py-1 font-mono text-sm font-semibold text-slate-900 ring-1 ring-amber-300">{item.value === "" ? "(blank)" : item.value}</span>
                {item.records > 1 && <span className="text-xs text-slate-600">same value on {item.records} contacts</span>}
              </div>
              {nameIsValue && ctx && !ctx.other && <p className="mt-1 text-xs text-slate-600">Ref {ctx.reference ?? "–"} · row {ctx.row.toLocaleString("en-GB")}</p>}
            </div>
            {d && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                ✓ {d.source === "ai" ? "Decided by AI" : d.source === "rule" ? "Decided by our rules" : "Decided"}: {d.label}{d.value ? `: ${show(d.value)}` : ""}
              </span>
            )}
          </div>

          {ctx && (ctx.other ? (
            <div className="space-y-2">
              {ctx.read_as && ctx.read_as !== ctx.name && <p className="text-sm text-slate-700">We'd import it as <span className="font-semibold">{ctx.read_as}</span></p>}
              <Comparison a={ctx} b={ctx.other} />
            </div>
          ) : (
            <div className="border-t border-slate-100 pt-3"><ContactDetails c={ctx} showName={!nameIsValue} /></div>
          ))}

          {item.shared && !d && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 ring-1 ring-amber-200">
              This value is on {item.records} contacts, so a name can't be typed here – it would be given to all of them.
              Process the file again (button at the top of the review) to decide each contact separately.
            </p>
          )}

          {d?.reason && d.source !== "person" && (
            <p className={`rounded-lg px-3 py-2 text-sm ring-1 ${d.source === "ai" ? "bg-violet-50 text-violet-950 ring-violet-200" : "bg-emerald-50 text-emerald-950 ring-emerald-200"}`}>
              <span className="font-semibold">{d.source === "ai" ? "Why the AI chose this:" : "Why:"}</span> {d.reason}
            </p>
          )}

          {!d && (rec || ai) && (
            <div className="space-y-2 rounded-lg bg-sky-50 px-3 py-2.5 text-sm ring-1 ring-sky-200">
              {rec && (
                <p className="text-sky-950">
                  <span className="font-semibold">Suggested: {rec.label}{recValue ? ` → ${show(recValue)}` : ""}.</span>{" "}
                  <span className="text-slate-700">{rec.reason}</span>
                  {agree && (
                    <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900">
                      <span aria-hidden>✦</span> AI agrees
                    </span>
                  )}
                </p>
              )}
              {ai && (!rec || !agree) && (
                <p className="text-violet-950">
                  <span aria-hidden className="mr-1">✦</span>
                  <span className="font-semibold">
                    {aiActs ? `AI suggests${rec ? " instead" : ""}: ${labelOf(ai.action!)}${isEdit(ai.action) && ai.value ? ` → ${show(ai.value)}` : ""}.` : "The AI left this for you."}
                  </span>{" "}
                  <span className="text-slate-700">{ai.reason}</span>
                  {aiCaveat && <span className="block text-xs text-violet-800">{aiCaveat}.</span>}
                </p>
              )}
              {agree && ai!.reason && ai!.reason !== rec!.reason && (
                <p className="text-xs text-violet-900"><span aria-hidden>✦ </span>The AI's reason: {ai!.reason}{aiCaveat ? ` ${aiCaveat}.` : ""}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {d ? (
              <Button variant="secondary" className="max-sm:w-full" disabled={busy}
                onClick={async () => { setBusy(true); const r = await bringBack(code, [item.fingerprint]); setBusy(false); if (!r.ok) setError(r.error); }}>
                Change this decision
              </Button>
            ) : (
              <>
                {editOpt && editFirst && editButton}
                {recIsEdit && recValue && (
                  <Button disabled={busy} className="max-sm:w-full" onClick={() => act(rec!.action, recValue)}>Use “{show(recValue)}”</Button>
                )}
                {(aiOwn || (!rec && aiActs)) && isEdit(ai!.action) && ai!.value && (
                  <Button variant={rec ? "secondary" : "primary"} disabled={busy} className="flex-col !items-start !gap-0 text-left max-sm:w-full"
                    onClick={() => act(ai!.action!, ai!.value!)}>
                    <span>Use “{show(ai!.value)}”</span>
                    <span className={`text-xs font-normal ${rec ? "text-violet-800" : "text-white/85"}`}>✦ AI's suggestion</span>
                  </Button>
                )}
                {[...choices].sort((a, b) => Number(b.id === primary) - Number(a.id === primary)).map((o) => {
                  const preview = item.previews[o.id];
                  const isPrimary = primary === o.id;
                  const aiPick = aiOwn && ai!.action === o.id && !isPrimary;
                  return (
                    <Button key={o.id} variant={isPrimary ? "primary" : "secondary"} disabled={busy} onClick={() => act(o.id)}
                      className="flex-col !items-start !gap-0 text-left max-sm:w-full">
                      <span>{o.label}</span>
                      {preview && <span className={`text-xs font-normal ${isPrimary ? "text-white/85" : "text-slate-600"}`}>→ {preview}</span>}
                      {aiPick && <span className="text-xs font-normal text-violet-800">✦ AI's suggestion</span>}
                    </Button>
                  );
                })}
                {editOpt && !editFirst && editButton}
              </>
            )}
          </div>
          {editing && editOpt && (
            <ValueEditor kind={kind} label={editOpt.label}
              initial={recValue ?? (aiActs && isEdit(ai!.action) ? ai!.value ?? "" : kind === "name" || kind === "date" || kind === "role" ? "" : item.value)}
              onSave={(v) => act(editOpt.id, v)} onCancel={() => setEditing(false)} />
          )}
          {error && !editing && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </li>
  );
}
