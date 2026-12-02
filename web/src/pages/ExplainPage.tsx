import { FormEvent, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { Alert, Button, Card, Spinner } from "../components/ui";
import FeedbackButton from "../components/FeedbackButton";

type Hit = { row: number; reference: string; name: string; status: string; run_id: number; file: string };
type Detail = {
  file: string; row: number; line: number; reference: string; status: string; outcome: string;
  original: Record<string, string>; final: Record<string, string>;
  changes: { text: string; from: string | null; to: string | null }[];
  issues: { text: string; value: string; decision: string | null; needs_decision: boolean }[];
};

export default function ExplainPage() {
  const { projectId } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const [text, setText] = useState(q);
  const [selected, setSelected] = useState<{ run: number; row: number } | null>(null);
  const hits = useQuery({ queryKey: ["explain", projectId, q], enabled: q.length >= 2, queryFn: () => api<Hit[]>(`/projects/${projectId}/explain?q=${encodeURIComponent(q)}`) });
  const detail = useQuery({ queryKey: ["record", selected], enabled: !!selected, queryFn: () => api<Detail>(`/runs/${selected!.run}/records/${selected!.row}`) });
  const search = (e: FormEvent) => { e.preventDefault(); setSelected(null); setParams({ q: text }); };
  return (
    <div className="space-y-6">
      <div>
        <Link to={`/projects/${projectId}`} className="-my-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline sm:my-0 sm:min-h-0">← Back to the project</Link>
        <h1 className="mt-1 text-2xl font-bold">Find a record</h1>
        <p className="text-slate-600">See exactly where a contact came from and everything that happened to it.</p>
      </div>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <div className="grow">
          <label htmlFor="q" className="mb-1 block text-sm font-medium">Name, reference, email or postcode</label>
          <input id="q" type="search" enterKeyHint="search" autoCapitalize="none" value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. C-000204 or Smith" />
        </div>
        <Button type="submit" disabled={text.trim().length < 2}>Search</Button>
      </form>
      {hits.isLoading && <Spinner />}
      {hits.data && hits.data.length === 0 && <p className="text-slate-600">No records found.</p>}
      {hits.data && hits.data.length > 0 && !selected && (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {hits.data.map((h) => (
            <li key={`${h.run_id}-${h.row}`}>
              <button onClick={() => setSelected({ run: h.run_id, row: h.row })} className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-slate-50">
                <span><span className="font-semibold">{h.name || "(no name)"}</span> <span className="text-sm text-slate-600">· {h.reference} · {h.file}</span></span>
                <span className="text-sm text-brand-700">View</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && detail.isLoading && <Spinner />}
      {selected && detail.data && <RecordDetail d={detail.data} onBack={() => setSelected(null)} />}
      {selected && detail.isError && <Alert kind="error">We couldn't load that record.</Alert>}
    </div>
  );
}

function RecordDetail({ d, onBack }: { d: Detail; onBack: () => void }) {
  const finalEntries = Object.entries(d.final).filter(([, v]) => v);
  return (
    <div className="space-y-4">
      <Button variant="ghost" onClick={onBack}>← Back to results</Button>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Reference {d.reference}</h2>
            <p className="text-sm text-slate-600">From {d.file}, row {d.row.toLocaleString("en-GB")} (line {d.line.toLocaleString("en-GB")} of the file)</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${d.status === "imported" ? "bg-emerald-100 text-emerald-800" : d.status === "waiting" ? "bg-amber-100 text-amber-900" : "bg-slate-200 text-slate-800"}`}>{d.outcome}</span>
        </div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h3 className="mb-3 font-semibold">In the old system</h3>
          <dl className="space-y-2 text-sm">{Object.entries(d.original).map(([k, v]) => (
            <div key={k}><dt className="text-slate-600">{k}</dt><dd className="whitespace-pre-wrap break-words font-mono">{v}</dd></div>
          ))}</dl>
        </Card>
        <Card>
          <h3 className="mb-3 font-semibold">{d.status === "imported" ? "In the import file" : "What it would look like"}</h3>
          {finalEntries.length === 0 ? <p className="text-sm text-slate-600">Nothing to show yet.</p> : (
            <dl className="space-y-2 text-sm">{finalEntries.map(([k, v]) => (
              <div key={k}><dt className="text-slate-600">{k}</dt><dd className="whitespace-pre-wrap break-words font-mono">{v}</dd></div>
            ))}</dl>
          )}
        </Card>
      </div>
      {(d.changes.length > 0 || d.issues.length > 0) && (
        <Card>
          <h3 className="mb-3 font-semibold">What happened</h3>
          <ul className="space-y-2 text-sm">
            {d.changes.map((c, i) => <li key={`c${i}`}>✓ {c.text}</li>)}
            {d.issues.map((i, n) => (
              <li key={`i${n}`}>{i.needs_decision ? "⏳" : "•"} {i.text}{i.decision ? ` – you chose: ${i.decision}` : i.needs_decision ? " – waiting for a decision" : ""}</li>
            ))}
          </ul>
        </Card>
      )}
      <FeedbackButton recordRef={d.reference} label="Something looks wrong with this record" />
    </div>
  );
}
