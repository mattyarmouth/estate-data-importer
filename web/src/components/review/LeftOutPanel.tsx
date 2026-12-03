import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, LeftOut } from "../../api/client";
import { Button, Card } from "../ui";
import { useReview } from "./ReviewContext";

const SHOW = 25;

/** Everyone who won't be imported as things stand - and a one-click way to bring them back. */
export function LeftOutPanel() {
  const { runId, bringBack } = useReview();
  const data = useQuery({ queryKey: ["leftout", runId], queryFn: () => api<LeftOut>(`/runs/${runId}/left-out`) });
  const [tab, setTab] = useState<"left_out" | "waiting">("left_out");
  const [busy, setBusy] = useState<string | null>(null);
  const d = data.data;
  if (!d || (d.counts.left_out === 0 && d.counts.waiting === 0)) return null;
  const rows = tab === "left_out" ? d.left_out : d.waiting;
  const total = tab === "left_out" ? d.counts.left_out : d.counts.waiting;
  return (
    <section aria-labelledby="leftout">
      <h2 id="leftout" className="mb-1 text-lg font-semibold">Not being imported</h2>
      <p className="mb-3 text-sm text-slate-600">As things stand, these contacts won't be in the import file. Bring any of them back if you change your mind.</p>
      <Card className="!p-0">
        <div role="tablist" aria-label="Not being imported" className="flex gap-1 border-b border-slate-200 px-4 pt-3">
          {([["left_out", `Left out (${d.counts.left_out})`], ["waiting", `Waiting for a decision (${d.counts.waiting})`]] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`-mb-px min-h-11 border-b-2 px-3 py-2 text-sm font-semibold sm:min-h-0 ${tab === id ? "border-brand-600 text-brand-800" : "border-transparent text-slate-600 hover:text-slate-900"}`}>{label}</button>
          ))}
        </div>
        {rows.length === 0 ? <p className="p-4 text-sm text-slate-600">Nobody here.</p> : (
          <ul className="divide-y divide-slate-100">
            {rows.slice(0, SHOW).map((r) => (
              <li key={r.row} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{r.name || "(no name)"} <span className="font-normal text-slate-600">· Ref {r.reference ?? "–"} · row {r.row.toLocaleString("en-GB")}</span></p>
                  <p className="text-slate-600">{r.reason}</p>
                </div>
                {tab === "left_out" && (
                  <Button variant="secondary" disabled={busy === r.fingerprint}
                    onClick={async () => { setBusy(r.fingerprint); await bringBack(r.code, [r.fingerprint]); setBusy(null); }}>Bring back</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {total > SHOW && <p className="border-t border-slate-100 p-3 text-sm text-slate-600">…and {(total - SHOW).toLocaleString("en-GB")} more. The full list is in the "Not imported" download.</p>}
      </Card>
    </section>
  );
}
