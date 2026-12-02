import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ValuesPage } from "../../api/client";
import { Button, Dialog, Spinner } from "../ui";
import { ItemRow } from "./ItemRow";
import { useReview } from "./ReviewContext";

const TABS = [["undecided", "Waiting"], ["decided", "Decided"], ["all", "All"]] as const;

/** Review every value in a problem group: filter, search, select several and act on them together. */
export function ReviewDialog({ open, onClose, code, title, startTab = "undecided" }: {
  open: boolean; onClose: () => void; code: string; title: string; startTab?: "undecided" | "decided" | "all";
}) {
  const { runId, decide, applyRecommendations } = useReview();
  const [tab, setTab] = useState<"undecided" | "decided" | "all">(startTab);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setTab(startTab); setPage(1); setSelected(new Set()); } }, [open, startTab]);
  const data = useQuery({
    queryKey: ["values", runId, code, tab, search, page], enabled: open,
    queryFn: () => api<ValuesPage>(`/runs/${runId}/issues/${code}?status=${tab}&page=${page}&page_size=20&q=${encodeURIComponent(search)}`),
  });
  const d = data.data;
  const pageFps = d?.items.map((i) => i.fingerprint) ?? [];
  const allOnPage = pageFps.length > 0 && pageFps.every((f) => selected.has(f));
  const toggle = (fp: string, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(fp); else n.delete(fp); return n; });
  const bulk = async (run: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true); setError(null);
    const r = await run();
    setBusy(false);
    if (r.ok) setSelected(new Set()); else setError((r as { error: string }).error);
  };
  const choices = d?.options.filter((o) => o.id !== "edit" && o.id !== "edit_value") ?? [];
  return (
    <Dialog open={open} onClose={onClose} title={title} wide>
      {d && <p className="-mt-2 mb-4 text-sm text-slate-600">{d.description} {d.consequence}</p>}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Show" className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setPage(1); setSelected(new Set()); }}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${tab === id ? "bg-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>{label}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setSearch(q); setPage(1); }} className="flex gap-2">
          <label htmlFor="review-search" className="sr-only">Search by value, name or reference</label>
          <input id="review-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search value, name or reference"
            className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
          <Button type="submit" variant="secondary">Search</Button>
        </form>
      </div>
      {tab !== "decided" && d && d.items.length > 0 && (
        <div className="sticky top-0 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
          <label className="flex items-center gap-2 px-1 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={allOnPage}
              onChange={(e) => setSelected((s) => { const n = new Set(s); pageFps.forEach((f) => (e.target.checked ? n.add(f) : n.delete(f))); return n; })} />
            Select all on this page
          </label>
          <span className="text-sm text-slate-600">{selected.size} selected</span>
          {selected.size > 0 && (
            <>
              <Button disabled={busy} onClick={() => bulk(() => applyRecommendations({ code, fingerprints: [...selected] }))}>Apply our recommendation – selected</Button>
              {choices.map((o) => (
                <Button key={o.id} variant="secondary" disabled={busy}
                  onClick={() => bulk(() => decide({ code, action: o.id, fingerprints: [...selected] }))}>{o.label} – selected</Button>
              ))}
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
      {data.isLoading && <Spinner />}
      {d && d.items.length === 0 && <p className="py-6 text-center text-slate-600">{tab === "undecided" ? "Nothing waiting here." : "Nothing to show."}</p>}
      {d && (
        <ul className="divide-y divide-slate-200">
          {d.items.map((it) => (
            <ItemRow key={it.fingerprint} item={it} options={d.options} code={code} kind={d.field_kind}
              selectable={tab !== "decided" && !it.decision} selected={selected.has(it.fingerprint)} onSelect={(v) => toggle(it.fingerprint, v)} />
          ))}
        </ul>
      )}
      {d && d.total > d.page_size && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {Math.ceil(d.total / d.page_size)}</span>
          <Button variant="secondary" disabled={page * d.page_size >= d.total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </Dialog>
  );
}
