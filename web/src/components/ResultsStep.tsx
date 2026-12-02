import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, Results } from "../api/client";
import { Alert, Button, Card, Spinner } from "./ui";

const KIND_TEXT: Record<string, { title: string; text: string }> = {
  import: { title: "Import file", text: "Load this into our software. Don't open and save it in Excel first." },
  not_imported: { title: "Not imported", text: "Every contact that was left out, and why." },
  summary: { title: "Customer summary", text: "A short report you can send to the customer." },
};

export default function ResultsStep({ runId, projectId, onBackToReview }: { runId: number; projectId: number; onBackToReview: () => void }) {
  const res = useQuery({ queryKey: ["results", runId], queryFn: () => api<Results>(`/runs/${runId}/results`) });
  if (res.isLoading) return <Spinner />;
  const e = res.data?.export;
  if (!e || e.status !== "done" || !e.counts) return <Alert kind="error">{e?.error || "The import files aren't ready."}</Alert>;
  const c = e.counts;
  const balanced = c.rows_in === c.imported + c.not_imported;
  return (
    <div className="space-y-6">
      <Alert kind="success" title="Your import files are ready">Batch {e.batch_id}</Alert>
      <Card>
        <h2 className="mb-4 text-lg font-semibold">The numbers</h2>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div><dt className="text-sm text-slate-600">Contacts in the file</dt><dd className="text-2xl font-bold tabular-nums">{c.rows_in.toLocaleString("en-GB")}</dd></div>
          <div><dt className="text-sm text-slate-600">Imported</dt><dd className="text-2xl font-bold tabular-nums text-emerald-700">{c.imported.toLocaleString("en-GB")}</dd></div>
          <div><dt className="text-sm text-slate-600">Not imported</dt><dd className="text-2xl font-bold tabular-nums">{c.not_imported.toLocaleString("en-GB")}</dd></div>
        </dl>
        <p className={`mt-4 text-sm ${balanced ? "text-emerald-800" : "text-red-700"}`}>
          {balanced ? "✓ The numbers add up: every contact is either imported or listed as not imported." : "The numbers don't add up – please report this."}
        </p>
        {c.not_imported > 0 && (
          <ul className="mt-4 space-y-1 text-sm text-slate-700">
            {c.waiting_for_review > 0 && <li>{c.waiting_for_review.toLocaleString("en-GB")} still waiting for your decision</li>}
            {c.left_out_by_choice > 0 && <li>{c.left_out_by_choice.toLocaleString("en-GB")} left out by choice</li>}
            {c.failed_preflight > 0 && <li>{c.failed_preflight.toLocaleString("en-GB")} didn't pass the import checks</li>}
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="mb-4 text-lg font-semibold">Download</h2>
        <ul className="space-y-3">
          {e.files.map((f) => (
            <li key={f.name} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4">
              <div>
                <p className="font-semibold">{KIND_TEXT[f.kind]?.title}</p>
                <p className="text-sm text-slate-600">{KIND_TEXT[f.kind]?.text}{f.rows != null ? ` ${f.rows.toLocaleString("en-GB")} rows.` : ""}</p>
              </div>
              <a href={`/api/exports/${e.id}/download/${encodeURIComponent(f.name)}`} download={f.name}
                className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Download<span className="sr-only"> {KIND_TEXT[f.kind]?.title}</span></a>
            </li>
          ))}
        </ul>
      </Card>
      {e.changes.length > 0 && (
        <Card>
          <h2 className="mb-3 text-lg font-semibold">What we tidied up</h2>
          <ul className="space-y-2">{e.changes.map((ch) => (
            <li key={ch.text} className="flex justify-between gap-4"><span>{ch.text}</span><span className="font-semibold tabular-nums">{ch.count.toLocaleString("en-GB")}</span></li>
          ))}</ul>
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onBackToReview}>Change decisions and create again</Button>
        <Link to={`/projects/${projectId}/explain`} className="rounded-lg px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">Find a record</Link>
      </div>
    </div>
  );
}
