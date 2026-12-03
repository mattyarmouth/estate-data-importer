import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, IssueGroup, ValuesPage } from "../../api/client";
import { Button, Spinner } from "../ui";
import { ItemRow } from "./ItemRow";
import { ReviewDialog } from "./ReviewDialog";
import { useReview } from "./ReviewContext";

const INLINE = 3;

/** One kind of problem: what it is, what happens if you do nothing, our recommendation, the first few
 *  contacts in full, quick actions for all of them, and a way to review every one. */
export function IssueCard({ group, info = false }: { group: IssueGroup; info?: boolean }) {
  const { runId, decide, applyRecommendations } = useReview();
  const [open, setOpen] = useState<null | "undecided" | "decided" | "all">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = group.undecided_records;
  const preview = useQuery({
    queryKey: ["values", runId, group.code, "inline", waiting],
    enabled: waiting > 0,
    queryFn: () => api<ValuesPage>(`/runs/${runId}/issues/${group.code}?status=undecided&page=1&page_size=${INLINE}`),
  });
  const rec = group.recommendation;
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true); setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) setError((r as { error: string }).error);
  };
  const bulkOptions = group.options.filter((o) => o.id !== "edit" && o.id !== "edit_value");
  const decidedText = Object.entries(group.decided).map(([k, n]) => `${k} (${n.toLocaleString("en-GB")})`).join(", ");
  const done = waiting === 0;
  const border = done ? "border-emerald-200" : info ? "border-slate-200" : "border-amber-300";
  const more = (preview.data?.total ?? 0) - INLINE;
  if (done) {
    // Finished: one quiet line, so the cards still waiting stand out.
    return (
      <article className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 sm:px-5" aria-label={group.title}>
        <div className="min-w-0">
          <h3 className="font-medium text-slate-900"><span aria-hidden className="mr-1.5 text-emerald-600">✓</span>{group.title}</h3>
          {decidedText && <p className="text-sm text-emerald-800">Decided: {decidedText}</p>}
        </div>
        <Button variant="ghost" className="max-sm:-ml-4" onClick={() => setOpen("decided")}>See decisions ({group.records.toLocaleString("en-GB")})</Button>
        <ReviewDialog open={!!open} onClose={() => setOpen(null)} code={group.code} title={group.title} startTab="decided" />
      </article>
    );
  }
  return (
    <article className={`scroll-mt-4 rounded-xl border bg-white shadow-sm ${border}`} aria-label={group.title} data-waiting={!info && waiting > 0 ? "true" : undefined}>
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="font-semibold">{done && <span aria-hidden className="mr-1 text-emerald-600">✓</span>}{group.title}</h3>
          {waiting > 0 ? (
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${info ? "bg-slate-100 text-slate-700" : "bg-amber-100 text-amber-900"}`}>
              {waiting.toLocaleString("en-GB")} {info ? "to check" : "waiting"}
            </span>
          ) : <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Done</span>}
        </div>
        <p className="mt-1 text-sm text-slate-600">{group.description}</p>
        {waiting > 0 && <p className="mt-1 text-sm text-slate-700">{group.consequence}</p>}
        {decidedText && <p className="mt-2 text-sm text-emerald-800">Decided: {decidedText}</p>}

        {waiting > 0 && rec && rec.applicable_records > 0 && group.distinct_values > 1 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-sky-50 px-4 py-3 ring-1 ring-sky-200">
            <p className="text-sm text-sky-950">
              <span className="font-semibold">
                Our recommendation{rec.applicable_records < waiting ? ` for ${rec.applicable_records.toLocaleString("en-GB")} of ${waiting.toLocaleString("en-GB")}` : ""}:{" "}
                {rec.single ? rec.label : rec.breakdown.map((b) => `${b.label} (${b.records})`).join(", ")}.
              </span>{" "}
              {rec.single && rec.reason}
            </p>
            <Button disabled={busy} className="max-sm:w-full" onClick={() => run(() => applyRecommendations({ code: group.code }))}>
              Apply recommendation{rec.applicable_records > 1 ? ` (${rec.applicable_records.toLocaleString("en-GB")})` : ""}
            </Button>
          </div>
        )}
      </div>

      {waiting > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/80 p-2 sm:p-4">
          {preview.isLoading && <div className="py-4"><Spinner /></div>}
          {preview.data && preview.data.total > INLINE && (
            <p className="mb-2 px-1 text-xs text-slate-600">Showing {INLINE} of {preview.data.total.toLocaleString("en-GB")} waiting</p>
          )}
          {preview.data && (
            <ul className="space-y-3">
              {preview.data.items.map((it) => (
                <ItemRow key={it.fingerprint} item={it} options={preview.data!.options} code={group.code} kind={preview.data!.field_kind} />
              ))}
            </ul>
          )}
        </div>
      )}

      {((waiting > 0 && group.distinct_values > 1 && bulkOptions.length > 0) || (waiting > 0 && more > 0) || group.records - waiting > 0) && (
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
        {waiting > 0 && group.distinct_values > 1 && bulkOptions.length > 0 && (
          <>
            <span className="text-sm text-slate-600 max-sm:w-full">All {waiting.toLocaleString("en-GB")} waiting:</span>
            {bulkOptions.map((o) => (
              <Button key={o.id} variant="secondary" className="max-sm:w-full" disabled={busy} onClick={() => run(() => decide({ code: group.code, action: o.id, all_undecided: true }))}>
                {o.label} – all
              </Button>
            ))}
          </>
        )}
        <span className="grow max-sm:hidden" />
        {waiting > 0 && more > 0 && (
          <Button variant="ghost" onClick={() => setOpen("undecided")}>Review all {waiting.toLocaleString("en-GB")}</Button>
        )}
        {group.records - waiting > 0 && (
          <Button variant="ghost" onClick={() => setOpen("decided")}>See decisions ({(group.records - waiting).toLocaleString("en-GB")})</Button>
        )}
      </div>
      )}
      {error && <p role="alert" className="px-4 pb-3 sm:px-5 text-sm text-red-700">{error}</p>}
      <ReviewDialog open={!!open} onClose={() => setOpen(null)} code={group.code} title={group.title} startTab={open ?? "undecided"} />
    </article>
  );
}
