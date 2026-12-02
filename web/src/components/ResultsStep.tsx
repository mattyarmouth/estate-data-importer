import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, Results } from "../api/client";
import { Alert, Button, Card, Spinner } from "./ui";
import { COLORS, Icon, RankedBars, SegmentedBar } from "./charts";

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
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className="text-lg font-semibold">The numbers</h2>
            <p className="mt-2 text-5xl font-bold text-slate-900 sm:text-6xl">{c.imported.toLocaleString("en-GB")}</p>
            <p className="text-slate-600">contacts imported, out of {c.rows_in.toLocaleString("en-GB")} in the file ({c.rows_in ? Math.round((c.imported / c.rows_in) * 1000) / 10 : 0}%)</p>
          </div>
          <dl className="grid w-full grid-cols-3 gap-3 text-sm sm:w-auto sm:gap-6">
            <div><dt className="text-slate-600">Contacts in the file</dt><dd className="text-xl font-semibold">{c.rows_in.toLocaleString("en-GB")}</dd></div>
            <div><dt className="text-slate-600">Imported</dt><dd className="text-xl font-semibold">{c.imported.toLocaleString("en-GB")}</dd></div>
            <div><dt className="text-slate-600">Not imported</dt><dd className="text-xl font-semibold">{c.not_imported.toLocaleString("en-GB")}</dd></div>
          </dl>
        </div>
        <div className="mt-6">
          <SegmentedBar title="What happened to every contact" total={c.rows_in} parts={[
            { key: "imported", label: "Imported", value: c.imported, color: COLORS.good, icon: Icon.check },
            { key: "waiting", label: "Still waiting for your decision", value: c.waiting_for_review, color: COLORS.warning, icon: Icon.wait },
            { key: "out", label: "Left out by choice", value: c.left_out_by_choice, color: COLORS.neutral, icon: Icon.out },
            { key: "failed", label: "Didn't pass the import checks", value: c.failed_preflight, color: COLORS.serious, icon: Icon.note },
          ].filter((p) => p.value > 0 || p.key === "imported")} />
        </div>
        <p className={`mt-4 text-sm ${balanced ? "text-emerald-800" : "text-red-700"}`}>
          {balanced ? "✓ The numbers add up: every contact is either imported or listed as not imported." : "The numbers don't add up – please report this."}
        </p>
        {c.not_imported > 0 && (
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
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
            <li key={f.name} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 sm:p-4">
              <div>
                <p className="font-semibold">{KIND_TEXT[f.kind]?.title}</p>
                <p className="text-sm text-slate-600">{KIND_TEXT[f.kind]?.text}{f.rows != null ? ` ${f.rows.toLocaleString("en-GB")} rows.` : ""}</p>
              </div>
              <a href={`/api/exports/${e.id}/download/${encodeURIComponent(f.name)}`} download={f.name}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 max-sm:w-full sm:min-h-0">Download<span className="sr-only"> {KIND_TEXT[f.kind]?.title}</span></a>
            </li>
          ))}
        </ul>
      </Card>
      {e.reasons.length > 0 && (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Why contacts weren't imported</h2>
          <p className="mb-4 text-sm text-slate-600">The full list, with each contact's reference, is in the "Not imported" download.</p>
          <RankedBars title="Why contacts weren't imported" items={e.reasons.map((r) => ({ label: r.text, value: r.count }))} />
        </Card>
      )}
      {e.changes.length > 0 && (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">What we tidied up</h2>
          <p className="mb-4 text-sm text-slate-600">Number of imported contacts each kind of change was made to.</p>
          <RankedBars title="What we tidied up" items={e.changes.map((ch) => ({ label: ch.text, value: ch.count }))} />
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onBackToReview}>Change decisions and create again</Button>
        <Link to={`/projects/${projectId}/explain`} className="inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 sm:min-h-0">Find a record</Link>
      </div>
    </div>
  );
}
