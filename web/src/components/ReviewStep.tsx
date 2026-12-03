import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AiStatus, api, ApiError, IssueGroup, Review } from "../api/client";
import { Alert, Button, Card, Dialog, Spinner, plural } from "./ui";
import { healthParts, Icon, Meter, MeterList, RankedBars, SegmentedBar, StatTile } from "./charts";
import { ReviewProvider, useReview } from "./review/ReviewContext";
import { IssueCard } from "./review/IssueCard";
import { LeftOutPanel } from "./review/LeftOutPanel";
import { AiPanel } from "./review/AiPanel";

type MappingInfo = { columns: { name: string; filled: number }[]; targets: { id: string; label: string }[]; mapping: Record<string, string>; rows: number };

function Overview({ r, fileId }: { r: Review; fileId: number }) {
  const [charts, setCharts] = useState(false);
  const mapping = useQuery({ queryKey: ["mapping", fileId], queryFn: () => api<MappingInfo>(`/files/${fileId}/mapping`) });
  const h = r.health;
  const ready = h.ready + h.with_note;
  const fixes = r.changes.reduce((a, c) => a + c.count, 0);
  const labels = Object.fromEntries((mapping.data?.targets || []).map((t) => [t.id, t.label]));
  const completeness = (mapping.data?.columns || [])
    .filter((c) => mapping.data!.mapping[c.name] && mapping.data!.mapping[c.name] !== "ignore")
    .map((c) => ({ label: c.name, sub: labels[mapping.data!.mapping[c.name]], value: c.filled, total: mapping.data!.rows }));
  return (
    <section aria-labelledby="overview" className="space-y-4">
      <h2 id="overview" className="sr-only">Overview</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label="Contacts in the file" value={h.total} icon={Icon.people} />
        <StatTile label="Ready to import" value={ready} tone="good" icon={Icon.check}
          sub={`${h.total ? Math.round((ready / h.total) * 1000) / 10 : 0}% of the file`} />
        <StatTile label="Need your decision" value={h.waiting} tone={h.waiting ? "warning" : "good"} icon={Icon.wait}
          sub={h.waiting ? "Won't be imported until decided" : "All decided"} />
        <StatTile label="Tidy-ups made for you" value={fixes} icon={Icon.sparkle} sub="Automatic, safe changes" />
      </div>
      {/* On a phone the two charts are folded away so the decisions are near the top. */}
      <button type="button" onClick={() => setCharts(!charts)} aria-expanded={charts} aria-controls="overview-charts"
        className="flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 sm:hidden">
        {charts ? "Hide the charts" : "Show the charts"}<span aria-hidden>{charts ? "▴" : "▾"}</span>
      </button>
      <div id="overview-charts" className={`${charts ? "grid" : "hidden"} items-start gap-4 sm:grid lg:grid-cols-5`}>
        <div className="space-y-4 lg:col-span-3">
          <Card>
            <h3 className="font-semibold">Where every contact stands</h3>
            <p className="mb-4 mt-1 text-sm text-slate-600">"With a note" means something we couldn't use was kept in the contact's notes instead of being lost.</p>
            <SegmentedBar title="Where every contact stands" parts={healthParts(h)} total={h.total} />
          </Card>
          {r.changes.length > 0 && (
            <Card>
              <h3 className="font-semibold">What we tidied up automatically</h3>
              <p className="mb-4 mt-1 text-sm text-slate-600">Contacts each kind of change was made to. Only changes we can prove are safe are made automatically.</p>
              <RankedBars title="What we tidied up automatically" items={r.changes.map((c) => ({ label: c.text, value: c.count }))} />
            </Card>
          )}
        </div>
        <Card className="lg:col-span-2">
          <h3 className="font-semibold">How complete each column is</h3>
          <p className="mb-4 mt-1 text-sm text-slate-600">Share of rows with something filled in.</p>
          {mapping.isLoading ? <Spinner /> : <MeterList title="How complete each column is" rows={completeness} />}
        </Card>
      </div>
    </section>
  );
}

/** Problem types that are fully decided, folded into one short list under the ones still waiting. */
function DoneList({ groups, info = false }: { groups: IssueGroup[]; info?: boolean }) {
  if (!groups.length) return null;
  return (
    <div className="rounded-xl border border-emerald-200 bg-white shadow-sm">
      <p className="border-b border-emerald-100 px-4 py-2.5 text-sm font-semibold text-emerald-900 sm:px-5">
        {info ? "Checked" : "Decided"} – {plural(groups.length, "problem type", "problem types")}
      </p>
      <div className="divide-y divide-slate-100">
        {groups.map((g) => <IssueCard key={g.code} group={g} info={info} />)}
      </div>
    </div>
  );
}

/** Shown when the file was checked with an earlier version of our rules: one tap processes it again. */
function ProcessAgain({ fileId, onStarted }: { fileId: number; onStarted: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setError(null);
    try {
      await api(`/files/${fileId}/runs`, { method: "POST" });
      setOpen(false);
      onStarted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Please try again.");
    }
  };
  return (
    <Alert kind="warning" title="This file was checked with an earlier version of our rules">
      <p>Process it again to use the latest checks – for example, contacts that shared a value like "TBC" each get their own decision. Your decisions so far are kept and applied again.</p>
      <Button className="mt-3" onClick={() => setOpen(true)}>Process this file again</Button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <Dialog open={open} title="Process this file again?" onClose={() => setOpen(false)}>
        <p className="mb-6">It takes a minute or two for a large file. Your decisions are kept and applied again, and anything new will be waiting for you.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Not now</Button>
          <Button onClick={go}>Process again</Button>
        </div>
      </Dialog>
    </Alert>
  );
}

export default function ReviewStep(props: { runId: number; fileId: number; onExportStarted: () => void }) {
  return <ReviewProvider runId={props.runId}><ReviewBody {...props} /></ReviewProvider>;
}

function ReviewBody({ runId, fileId, onExportStarted }: { runId: number; fileId: number; onExportStarted: () => void }) {
  const review = useQuery({ queryKey: ["review", runId], queryFn: () => api<Review>(`/runs/${runId}/issues`) });
  const groups = useQuery({ queryKey: ["groups", runId], queryFn: () => api<{ group_id: string; title: string; choice: string; records: number; source: string }[]>(`/runs/${runId}/decision-groups`) });
  const ai = useQuery({ queryKey: ["ai", runId], queryFn: () => api<AiStatus>(`/runs/${runId}/ai`) });
  const { applyRecommendations, undo } = useReview();
  const [exportConfirm, setExportConfirm] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  if (review.isLoading) return <Spinner />;
  if (review.isError || !review.data) return <Alert kind="error">We couldn't load the review.</Alert>;
  const r = review.data;
  const allGroups = [...r.needs_decision, ...r.for_information];
  const recommendable = allGroups.reduce((a, g) => a + (g.undecided_records ? g.recommendation?.applicable_records ?? 0 : 0), 0);
  const startExport = async () => {
    setExportError(null);
    try {
      await api(`/runs/${runId}/exports`, { method: "POST" });
      onExportStarted();
    } catch (e) {
      setExportError(e instanceof ApiError ? e.message : "That didn't work.");
    }
  };
  const applyAll = async () => {
    setBusy(true); setApplyError(null);
    const res = await applyRecommendations({});
    setBusy(false);
    if (!res.ok) setApplyError(res.error);
  };
  const waitingGroups = r.needs_decision.filter((g) => g.undecided_records > 0);
  const doneGroups = r.needs_decision.filter((g) => g.undecided_records === 0);
  const infoWaiting = r.for_information.filter((g) => g.undecided_records > 0);
  const infoDone = r.for_information.filter((g) => g.undecided_records === 0);
  const askOrExport = () => (r.waiting_records ? setExportConfirm(true) : startExport());
  const nextToDecide = () => {
    const el = document.querySelector<HTMLElement>('article[data-waiting="true"]');
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  };
  const decided = r.decisions.decided, toDecide = r.decisions.total;
  return (
    <>
      {/* Phones: progress and the next step stay pinned to the bottom of the screen, within thumb reach. */}
      <div role="region" aria-label="Your progress" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-safe shadow-[0_-4px_12px_rgba(15,23,42,0.08)] backdrop-blur sm:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">
              {waitingGroups.length ? `${plural(r.health.waiting, "contact", "contacts")} waiting` : "Everything decided"}
            </p>
            {toDecide > 0 && (
              <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                <span className="block h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: "#cce3fd" }} aria-hidden>
                  <span className="block h-full rounded-full" style={{ width: `${(decided / toDecide) * 100}%`, background: decided === toDecide ? "#0aac23" : "#257de0" }} />
                </span>
                {decided.toLocaleString("en-GB")} of {toDecide.toLocaleString("en-GB")} decided
              </div>
            )}
          </div>
          {waitingGroups.length ? <Button onClick={nextToDecide}>Next to decide ↓</Button> : <Button onClick={askOrExport}>Create files</Button>}
        </div>
      </div>
    <div className="space-y-8 max-sm:space-y-6 max-sm:pb-24">
      {r.older_rules && <ProcessAgain fileId={fileId} onStarted={onExportStarted} />}
      <Overview r={r} fileId={fileId} />

      <AiPanel runId={runId} />

      {recommendable > 0 && ai.data && !ai.data.available && (
        <Card className="flex flex-wrap items-center justify-between gap-4 border-sky-200 bg-sky-50">
          <div>
            <h2 className="text-lg font-semibold text-sky-950">We have a recommendation for {plural(recommendable, "contact", "contacts")}</h2>
            <p className="text-sm text-sky-900">Each one says why. You can apply them all at once, or one by one below – and undo any of them.</p>
          </div>
          <Button onClick={applyAll} disabled={busy} className="max-sm:w-full">Apply all our recommendations ({recommendable.toLocaleString("en-GB")})</Button>
          {applyError && <p role="alert" className="w-full text-sm text-red-700">{applyError}</p>}
        </Card>
      )}

      <section aria-labelledby="needs">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="needs" className="scroll-mt-4 text-lg font-semibold">Needs your decision</h2>
            <p className="text-sm text-slate-600">These contacts won't be imported until you decide.</p>
          </div>
          {r.decisions.total > 0 && (
            <div className="w-full sm:w-72"><Meter label="Decisions made" value={r.decisions.decided} total={r.decisions.total} done={r.decisions.decided === r.decisions.total} /></div>
          )}
        </div>
        {waitingGroups.length === 0 && <Alert kind="success">Nothing is waiting for you. You can create the import files.</Alert>}
        <div className="space-y-4">
          {waitingGroups.map((g) => <IssueCard key={g.code} group={g} />)}
          <DoneList groups={doneGroups} />
        </div>
      </section>

      {r.for_information.length > 0 && (
        <section aria-labelledby="fyi">
          <h2 id="fyi" className="mb-1 text-lg font-semibold">Worth checking</h2>
          <p className="mb-3 text-sm text-slate-600">These contacts will be imported either way. Nothing is lost – anything we couldn't use is kept in the contact's notes – but you can fix values or follow our recommendation.</p>
          <div className="space-y-4">
            {infoWaiting.map((g) => <IssueCard key={g.code} group={g} info />)}
            <DoneList groups={infoDone} info />
          </div>
        </section>
      )}

      <LeftOutPanel />

      {groups.data && groups.data.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent" className="mb-3 text-lg font-semibold">Your recent decisions</h2>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {groups.data.slice(0, 8).map((g) => (
              <li key={g.group_id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm sm:gap-4 sm:py-3">
                <span>
                  {g.source !== "person" && <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-semibold ${g.source === "ai" ? "bg-violet-100 text-violet-900" : "bg-emerald-100 text-emerald-900"}`}>{g.source === "ai" ? "AI" : "Rules"}</span>}
                  <strong>{g.choice}</strong> · {g.title} ({plural(g.records, "contact", "contacts")})
                </span>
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
        <Button className="max-sm:w-full" onClick={askOrExport}>Create import files</Button>
        {exportError && <div className="w-full"><Alert kind="error">{exportError}</Alert></div>}
      </Card>
      <Dialog open={exportConfirm} title="Some contacts still need a decision" onClose={() => setExportConfirm(false)}>
        <p className="mb-6">{plural(r.waiting_records, "contact", "contacts")} won't be in the import file yet. They'll be listed in the "not imported" file. You can come back, decide, and create the files again at any time.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setExportConfirm(false)}>Go back</Button>
          <Button onClick={() => { setExportConfirm(false); startExport(); }}>Create files anyway</Button>
        </div>
      </Dialog>
    </div>
    </>
  );
}
