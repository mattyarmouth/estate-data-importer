import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, IssueGroup, Option, Review, ValueItem } from "../api/client";
import { Alert, Button, Card, Dialog, Spinner, plural } from "./ui";

type Decide = (body: Record<string, unknown>) => Promise<boolean>;

function useDecide(runId: number) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<null | { message: string; body: Record<string, unknown>; resolve: (ok: boolean) => void }>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async (body: Record<string, unknown>): Promise<boolean> => {
    setError(null);
    try {
      await api(`/runs/${runId}/decisions`, { method: "POST", body });
      await qc.invalidateQueries({ queryKey: ["review", runId] });
      await qc.invalidateQueries({ queryKey: ["values", runId] });
      await qc.invalidateQueries({ queryKey: ["groups", runId] });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.detail?.needs_confirmation) {
        return new Promise((resolve) => setConfirm({ message: e.detail.message, body, resolve }));
      }
      setError(e instanceof ApiError ? e.message : "That didn't work.");
      return false;
    }
  };
  const dialog = (
    <Dialog open={!!confirm} title="Please confirm" onClose={() => { confirm?.resolve(false); setConfirm(null); }}>
      <p className="mb-6">{confirm?.message}</p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => { confirm?.resolve(false); setConfirm(null); }}>Cancel</Button>
        <Button onClick={async () => { const c = confirm!; setConfirm(null); c.resolve(await send({ ...c.body, confirm: true })); }}>Yes, apply it</Button>
      </div>
    </Dialog>
  );
  return { decide: send, dialog, error };
}

export default function ReviewStep({ runId, onExportStarted }: { runId: number; onExportStarted: () => void }) {
  const review = useQuery({ queryKey: ["review", runId], queryFn: () => api<Review>(`/runs/${runId}/issues`) });
  const groups = useQuery({ queryKey: ["groups", runId], queryFn: () => api<{ group_id: string; title: string; choice: string; records: number }[]>(`/runs/${runId}/decision-groups`) });
  const { decide, dialog, error } = useDecide(runId);
  const qc = useQueryClient();
  const [exportConfirm, setExportConfirm] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  if (review.isLoading) return <Spinner />;
  if (review.isError || !review.data) return <Alert kind="error">We couldn't load the review.</Alert>;
  const r = review.data;
  const undo = async (gid: string) => {
    await api(`/decision-groups/${gid}/undo`, { method: "POST" }).catch(() => {});
    qc.invalidateQueries({ queryKey: ["review", runId] });
    qc.invalidateQueries({ queryKey: ["values", runId] });
    qc.invalidateQueries({ queryKey: ["groups", runId] });
  };
  const startExport = async () => {
    setExportError(null);
    try {
      await api(`/runs/${runId}/exports`, { method: "POST" });
      onExportStarted();
    } catch (e) {
      setExportError(e instanceof ApiError ? e.message : "That didn't work.");
    }
  };
  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Contacts in the file" value={r.summary.total} />
        <Stat label="Ready to import" value={r.summary.total - r.waiting_records} tone="good" />
        <Stat label="Need your decision" value={r.waiting_records} tone={r.waiting_records ? "warn" : "good"} />
      </div>
      {error && <Alert kind="error">{error}</Alert>}

      <section aria-labelledby="needs">
        <h2 id="needs" className="mb-3 text-lg font-semibold">Needs your decision</h2>
        {r.needs_decision.filter((g) => g.undecided_records > 0).length === 0 && (
          <Alert kind="success">Nothing is waiting for you. You can create the import files.</Alert>
        )}
        <div className="space-y-4">
          {r.needs_decision.map((g) => <IssueCard key={g.code} group={g} runId={runId} decide={decide} />)}
        </div>
      </section>

      {r.for_information.length > 0 && (
        <section aria-labelledby="fyi">
          <h2 id="fyi" className="mb-1 text-lg font-semibold">For your information</h2>
          <p className="mb-3 text-sm text-slate-600">These contacts will be imported. Nothing has been lost – anything we couldn't use is kept in the contact's notes.</p>
          <div className="space-y-3">{r.for_information.map((g) => <IssueCard key={g.code} group={g} runId={runId} decide={decide} info />)}</div>
        </section>
      )}

      {r.changes.length > 0 && (
        <section aria-labelledby="changes">
          <h2 id="changes" className="mb-3 text-lg font-semibold">What we tidied up automatically</h2>
          <Card><ul className="space-y-2">{r.changes.map((c) => (
            <li key={c.text} className="flex justify-between gap-4"><span>{c.text}</span><span className="font-semibold tabular-nums">{c.count.toLocaleString("en-GB")}</span></li>
          ))}</ul></Card>
        </section>
      )}

      {groups.data && groups.data.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent" className="mb-3 text-lg font-semibold">Your recent decisions</h2>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {groups.data.slice(0, 8).map((g) => (
              <li key={g.group_id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                <span><strong>{g.choice}</strong> – {g.title.toLowerCase()} ({plural(g.records, "record", "records")})</span>
                <Button variant="ghost" onClick={() => undo(g.group_id)}>Undo</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-4 bg-brand-50">
        <div>
          <h2 className="text-lg font-semibold">Create the import files</h2>
          <p className="text-sm text-slate-700">{r.waiting_records ? `${plural(r.waiting_records, "contact still needs", "contacts still need")} a decision and won't be included yet.` : "Everything has been checked."}</p>
        </div>
        <Button onClick={() => (r.waiting_records ? setExportConfirm(true) : startExport())}>Create import files</Button>
        {exportError && <div className="w-full"><Alert kind="error">{exportError}</Alert></div>}
      </Card>
      <Dialog open={exportConfirm} title="Some contacts still need a decision" onClose={() => setExportConfirm(false)}>
        <p className="mb-6">{plural(r.waiting_records, "contact", "contacts")} won't be in the import file yet. They'll be listed in the "not imported" file. You can come back, decide, and create the files again at any time.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setExportConfirm(false)}>Go back</Button>
          <Button onClick={() => { setExportConfirm(false); startExport(); }}>Create files anyway</Button>
        </div>
      </Dialog>
      {dialog}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "warn" }) {
  return (
    <div className={`rounded-xl border p-4 ${tone === "warn" ? "border-amber-300 bg-amber-50" : tone === "good" ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"}`}>
      <p className="text-sm text-slate-700">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value.toLocaleString("en-GB")}</p>
    </div>
  );
}

function IssueCard({ group, runId, decide, info = false }: { group: IssueGroup; runId: number; decide: Decide; info?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const bulkOptions = group.options.filter((o) => o.id !== "edit" && !(info && o.id === "ok"));
  const decidedText = Object.entries(group.decided).map(([k, n]) => `${k} (${n.toLocaleString("en-GB")})`).join(", ");
  const done = !group.needs_decision && !info;
  return (
    <article className={`rounded-xl border bg-white p-5 shadow-sm ${done ? "border-emerald-200" : info ? "border-slate-200" : "border-amber-300"}`} aria-label={group.title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">{done && <span aria-hidden className="mr-1 text-emerald-600">✓</span>}{group.title}</h3>
        {!info && group.undecided_records > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{group.undecided_records.toLocaleString("en-GB")} waiting</span>}
      </div>
      <p className="mt-1 text-sm text-slate-600">{group.description}</p>
      {group.examples.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Examples">
          {group.examples.map((e, i) => (
            <li key={i} className="max-w-full truncate rounded-md bg-slate-100 px-2 py-1 font-mono text-sm">{e.value === "" ? "(blank)" : e.value}{e.count > 1 ? ` ×${e.count}` : ""}</li>
          ))}
        </ul>
      )}
      {decidedText && <p className="mt-3 text-sm text-emerald-800">Decided: {decidedText}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {group.undecided_records > 0 && bulkOptions.map((o: Option) => (
          <Button key={o.id} variant={o.recommended ? "primary" : "secondary"} disabled={busy}
            onClick={async () => { setBusy(true); await decide({ code: group.code, action: o.id, all_undecided: true }); setBusy(false); }}>
            {o.label}{group.distinct_values > 1 || group.records > 1 ? " – all" : ""}
          </Button>
        ))}
        <Button variant="ghost" onClick={() => setOpen(true)}>{group.records > 1 ? `Look at each one (${group.distinct_values.toLocaleString("en-GB")})` : "Look at it"}</Button>
      </div>
      <ValuesDialog open={open} onClose={() => setOpen(false)} runId={runId} code={group.code} title={group.title} decide={decide} />
    </article>
  );
}

function ValuesDialog({ open, onClose, runId, code, title, decide }: { open: boolean; onClose: () => void; runId: number; code: string; title: string; decide: Decide }) {
  const [page, setPage] = useState(1);
  const data = useQuery({
    queryKey: ["values", runId, code, page], enabled: open,
    queryFn: () => api<{ items: ValueItem[]; total: number; page_size: number; options: Option[] }>(`/runs/${runId}/issues/${code}?page=${page}&page_size=20`),
  });
  return (
    <Dialog open={open} onClose={onClose} title={title} wide>
      {data.isLoading && <Spinner />}
      {data.data && (
        <>
          <ul className="divide-y divide-slate-200">
            {data.data.items.map((it) => <ValueRow key={it.fingerprint} item={it} options={data.data!.options} code={code} decide={decide} />)}
          </ul>
          {data.data.total > data.data.page_size && (
            <div className="mt-4 flex items-center justify-between text-sm">
              <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page} of {Math.ceil(data.data.total / data.data.page_size)}</span>
              <Button variant="secondary" disabled={page * data.data.page_size >= data.data.total} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

function ValueRow({ item, options, code, decide }: { item: ValueItem; options: Option[]; code: string; decide: Decide }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (action: string, v?: string) => {
    setBusy(true);
    const ok = await decide({ code, action, fingerprints: [item.fingerprint], value: v });
    setBusy(false);
    if (ok) setEditing(false);
  };
  const inputId = `edit-${item.fingerprint}`;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="break-all font-mono">{item.value === "" ? "(blank)" : item.value}</p>
          <p className="text-xs text-slate-600">{item.records > 1 ? `${item.records} records` : `Reference ${item.reference ?? "–"}`}
            {item.decision && <> · <span className="font-semibold text-emerald-800">{item.decision.label}{item.decision.value ? `: ${item.decision.value}` : ""}</span></>}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {options.filter((o) => o.id !== "edit" && o.id !== "ok").map((o) => (
            <Button key={o.id} variant={item.decision?.action === o.id ? "primary" : "secondary"} disabled={busy} onClick={() => act(o.id)} aria-pressed={item.decision?.action === o.id}>{o.label}</Button>
          ))}
          {options.some((o) => o.id === "edit") && <Button variant="ghost" onClick={() => setEditing(!editing)}>Type the correct name</Button>}
        </div>
      </div>
      {editing && (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act("edit", value); }}>
          <div className="grow">
            <label htmlFor={inputId} className="mb-1 block text-sm">Correct name</label>
            <input id={inputId} value={value} onChange={(e) => setValue(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. Mr John Smith or Mr & Mrs Smith" autoFocus />
          </div>
          <Button type="submit" disabled={!value.trim() || busy}>Save</Button>
        </form>
      )}
    </li>
  );
}
