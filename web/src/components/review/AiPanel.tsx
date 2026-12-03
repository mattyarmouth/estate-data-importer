import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AiGroup, AiOverview, AiStatus, api, ApiError } from "../../api/client";
import { Alert, Button, Card, Dialog, ProgressBar, plural } from "../ui";
import { COLORS, Icon, SegmentedBar, StatTile } from "../charts";
import { ReviewDialog } from "./ReviewDialog";

const MODEL_NAMES: Record<string, string> = {
  "claude-sonnet-5-5": "Claude Sonnet 5.5", "claude-haiku-5-5": "Claude Haiku 5.5", "claude-opus-5-5": "Claude Opus 5.5",
};
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const n = (x: number) => x.toLocaleString("en-GB");

function duration(a: string, b: string | null) {
  if (!b) return "";
  const s = Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000));
  return s < 60 ? plural(s, "second", "seconds") : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** "Sort it for me": our rules, then AI for the judgement calls - with an overview of everything it did. */
export function AiPanel({ runId }: { runId: number }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["ai", runId], queryFn: () => api<AiStatus>(`/runs/${runId}/ai`),
    refetchInterval: (q) => (["queued", "running"].includes(q.state.data?.latest?.status ?? "") ? 1500 : false),
  });
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const wasRunning = useRef(false);
  const latest = status.data?.latest;
  const running = !!latest && ["queued", "running"].includes(latest.status);

  // when a pass finishes, refresh everything on the page so the cards show what's left
  useEffect(() => {
    if (running) wasRunning.current = true;
    else if (wasRunning.current && latest) {
      wasRunning.current = false;
      ["review", "values", "groups", "leftout"].forEach((k) => qc.invalidateQueries({ queryKey: [k, runId] }));
    }
  }, [running, latest, qc, runId]);

  const start = async () => {
    setError(null); setStarting(true);
    try {
      await api(`/runs/${runId}/ai`, { method: "POST" });
      await qc.invalidateQueries({ queryKey: ["ai", runId] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Please try again.");
    } finally {
      setStarting(false);
    }
  };

  if (!status.data?.eligible) return null;
  const { available, eligible, model } = status.data;
  const modelName = MODEL_NAMES[model] ?? model;

  if (running && latest) {
    return (
      <Card className="border-violet-200 bg-violet-50/60">
        <div className="flex items-center gap-2"><span aria-hidden className="text-violet-700">{Icon.sparkle}</span>
          <h2 className="text-lg font-semibold">Sorting what we can…</h2></div>
        <p className="mb-4 mt-1 text-sm text-slate-700">Our rules have gone first. {modelName} is now looking at the judgement calls. You can leave this page – it carries on.</p>
        <ProgressBar done={latest.done} total={latest.total} label="Values checked by AI" />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {latest && <AiOverviewCard ov={latest} runId={runId} modelName={modelName} />}
      {/* After a pass, only offer another one when there's something the AI hasn't already looked at. */}
      {eligible.values > 0 && (!latest || latest.status === "failed" || eligible.new_values > 0) && (
        available ? (
          <Card className="border-violet-200 bg-violet-50/60">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl">
                <div className="flex items-center gap-2"><span aria-hidden className="text-violet-700">{Icon.sparkle}</span>
                  <h2 className="text-lg font-semibold text-slate-900">{latest ? "Sort what's left" : "Let AI sort what it can"}</h2></div>
                <p className="mt-1 text-sm text-slate-700">
                  {eligible.need_decision > 0 && <>{plural(eligible.need_decision, "contact needs", "contacts need")} your decision</>}
                  {eligible.need_decision > 0 && eligible.worth_checking > 0 && " and "}
                  {eligible.worth_checking > 0 && <>{eligible.need_decision > 0 ? n(eligible.worth_checking) : plural(eligible.worth_checking, "contact", "contacts")} {eligible.need_decision > 0 ? "more are" : (eligible.worth_checking === 1 ? "is" : "are")} worth checking (imported either way)</>}.
                  {" "}We'll apply our rules first, then ask {modelName} about the judgement calls – name order, junk names, contact types, typos and duplicates.
                </p>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  <li className="flex gap-2"><span aria-hidden className="text-emerald-600">✓</span>It only acts when it's sure. Everything else is left for you, with its suggestion and reason.</li>
                  <li className="flex gap-2"><span aria-hidden className="text-emerald-600">✓</span>Every answer goes through the same checks as yours, and it can't invent names or drop contacts that have contact details.</li>
                  <li className="flex gap-2"><span aria-hidden className="text-emerald-600">✓</span>You get an overview of everything it did, and can undo it all in one click.</li>
                </ul>
                <p className="mt-2 text-xs text-slate-600">Sent to Anthropic for this: the value, the name, email addresses and contact type. Phone numbers are shortened to their last 3 digits; notes and card numbers are never sent.</p>
              </div>
              <Button onClick={start} disabled={starting} className="max-sm:w-full">{starting ? "Starting…" : latest ? "Sort what's left" : `Sort ${n(eligible.records)} contacts for me`}</Button>
            </div>
            {error && <div className="mt-3"><Alert kind="error">{error}</Alert></div>}
          </Card>
        ) : !latest && (
          <Card className="border-dashed">
            <div className="flex items-center gap-2"><span aria-hidden className="text-slate-500">{Icon.sparkle}</span>
              <h2 className="font-semibold text-slate-800">AI sorting isn't set up on this server</h2></div>
            <p className="mt-1 text-sm text-slate-600">It can settle most of the {plural(eligible.records, "contact", "contacts")} below for you. Ask whoever looks after the server to add an Anthropic API key.</p>
          </Card>
        )
      )}
    </div>
  );
}

function AiOverviewCard({ ov, runId, modelName }: { ov: AiOverview; runId: number; modelName: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [review, setReview] = useState<{ code: string; title: string } | null>(null);
  const [confirmUndo, setConfirmUndo] = useState<null | "ai" | "all">(null);
  const [message, setMessage] = useState<string | null>(null);
  const left = ov.still_waiting.need_decision + ov.still_waiting.worth_checking;
  const sorted = (ov.ai_undone ? 0 : ov.by_ai) + (ov.rules_undone ? 0 : ov.by_rules);

  const undo = async (which: "ai" | "all") => {
    const r = await api<{ message: string }>(`/ai-runs/${ov.id}/undo`, { method: "POST", body: { which } }).catch((e) => ({ message: e.message }));
    setConfirmUndo(null);
    setMessage(r.message);
    ["ai", "review", "values", "groups", "leftout"].forEach((k) => qc.invalidateQueries({ queryKey: [k, runId] }));
  };

  if (ov.status === "failed") {
    return (
      <Alert kind="warning" title="AI sorting didn't finish">
        {ov.error} {ov.by_rules > 0 && !ov.rules_undone ? `Our rules still sorted ${plural(ov.by_rules, "contact", "contacts")}.` : ""}
      </Alert>
    );
  }

  return (
    <Card>
      <section aria-labelledby="ai-overview">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2"><span aria-hidden className="text-violet-700">{Icon.sparkle}</span>
            <h2 id="ai-overview" className="text-lg font-semibold">What was sorted for you</h2></div>
          <p className="text-xs text-slate-600">
            {modelName} · {duration(ov.started_at, ov.finished_at)}{ov.cost_usd != null ? ` · cost about $${ov.cost_usd.toFixed(2)}` : ""}
          </p>
        </div>
        {message && <div className="mt-3"><Alert kind="success">{message}</Alert></div>}

        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatTile label="Sorted by our rules" value={ov.rules_undone ? 0 : ov.by_rules} icon={Icon.check} tone="good"
            sub={ov.rules_undone ? "Undone" : "Certain, fixed rules"} />
          <StatTile label="Sorted by AI" value={ov.ai_undone ? 0 : ov.by_ai} icon={Icon.sparkle} tone="good"
            sub={ov.ai_undone ? "Undone" : "Confident, checked answers"} />
          <StatTile label="AI left for you" value={ov.left_by_ai} icon={Icon.wait} tone={ov.left_by_ai ? "warning" : undefined}
            sub="Not sure enough – suggestion shown" />
          <StatTile label="Still to decide" value={ov.still_waiting.need_decision} icon={Icon.wait}
            tone={ov.still_waiting.need_decision ? "warning" : "good"}
            sub={ov.still_waiting.worth_checking ? `+ ${n(ov.still_waiting.worth_checking)} worth checking` : "Nothing else to check"} />
        </div>

        {sorted + left > 0 && (
          <div className="mt-5">
            <SegmentedBar title="What was sorted for you" total={sorted + left} parts={[
              { key: "rules", label: "Sorted by our rules", value: ov.rules_undone ? 0 : ov.by_rules, color: COLORS.good, icon: Icon.check },
              { key: "ai", label: "Sorted by AI", value: ov.ai_undone ? 0 : ov.by_ai, color: COLORS.info, icon: Icon.sparkle },
              { key: "left", label: "Still for you", value: left, color: COLORS.warning, icon: Icon.wait },
            ].filter((p) => p.value > 0)} />
          </div>
        )}

        {ov.still_waiting.need_decision > 0 && (
          <div className="mt-4">
            <Button variant="secondary" className="max-sm:w-full"
              onClick={() => document.getElementById("needs")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
              Go to the {plural(ov.still_waiting.need_decision, "contact", "contacts")} still to decide ↓
            </Button>
          </div>
        )}

        <h3 className="mb-2 mt-6 font-semibold">By problem type</h3>
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {ov.groups.map((g) => (
            <GroupRow key={g.code} g={g} open={open === g.code} onToggle={() => setOpen(open === g.code ? null : g.code)}
              onReview={() => setReview({ code: g.code, title: g.title })} aiUndone={ov.ai_undone} />
          ))}
        </ul>

        <div className="mt-5 flex flex-wrap gap-2">
          {!ov.ai_undone && ov.by_ai > 0 && <Button variant="secondary" onClick={() => setConfirmUndo("ai")}>Undo the AI's decisions</Button>}
          {!(ov.ai_undone && ov.rules_undone) && <Button variant="ghost" onClick={() => setConfirmUndo("all")}>Undo everything from this pass</Button>}
        </div>
      </section>

      {review && <ReviewDialog open onClose={() => setReview(null)} code={review.code} title={review.title} startTab="ai" />}
      <Dialog open={!!confirmUndo} title={confirmUndo === "ai" ? "Undo the AI's decisions?" : "Undo everything from this pass?"} onClose={() => setConfirmUndo(null)}>
        <p className="mb-6">
          {confirmUndo === "ai"
            ? `The ${plural(ov.by_ai, "contact", "contacts")} the AI decided will need deciding again. Our rules' decisions stay.`
            : "Everything this pass decided – by our rules and by AI – will need deciding again. Decisions you made yourself aren't touched."}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmUndo(null)}>Keep them</Button>
          <Button variant="danger" onClick={() => undo(confirmUndo!)}>Undo</Button>
        </div>
      </Dialog>
    </Card>
  );
}

function GroupRow({ g, open, onToggle, onReview, aiUndone }: { g: AiGroup; open: boolean; onToggle: () => void; onReview: () => void; aiUndone: boolean }) {
  const rules = sum(g.by_rules), ai = aiUndone ? 0 : sum(g.by_ai);
  const id = `ai-group-${g.code}`;
  const line = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k} (${n(v)})`).join(", ");
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id}
        className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50">
        <span className="font-medium text-slate-900">{g.title}</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
          {rules > 0 && <span><span className="font-semibold">{n(rules)}</span> by rules</span>}
          {ai > 0 && <span><span className="font-semibold text-violet-800">{n(ai)}</span> by AI</span>}
          {g.left > 0 && <span className="text-amber-900"><span className="font-semibold">{n(g.left)}</span> left for you</span>}
          <span aria-hidden className="text-slate-400">{open ? "▴" : "▾"}</span>
        </span>
      </button>
      {open && (
        <div id={id} className="space-y-3 bg-slate-50 px-4 pb-4 pt-1 text-sm">
          {rules > 0 && <p><span className="font-semibold">Our rules:</span> {line(g.by_rules)}.</p>}
          {ai > 0 && (
            <div>
              <p><span className="font-semibold">AI:</span> {line(g.by_ai)}. Some of its decisions:</p>
              <ul className="mt-1 space-y-1">
                {g.ai_examples.map((e) => (
                  <li key={e.fingerprint} className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200">
                    <span className="font-mono">{e.value || "(blank)"}</span> → <span className="font-semibold">{e.choice}</span>
                    <span className="block text-slate-600">{e.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {g.left > 0 && (
            <div>
              <p><span className="font-semibold">Left for you</span> – the AI wasn't sure, or its answer didn't pass our checks:</p>
              <ul className="mt-1 space-y-1">
                {g.left_examples.map((e) => (
                  <li key={e.fingerprint} className="rounded-md bg-white px-3 py-2 ring-1 ring-amber-200">
                    <span className="font-mono">{e.value || "(blank)"}</span>
                    {e.suggestion && <> – it suggests <span className="font-semibold">{e.suggestion}</span></>}
                    <span className="block text-slate-600">{e.reason}{e.why_not ? ` ${e.why_not}` : ""}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {ai > 0 && <Button variant="secondary" onClick={onReview}>Check the AI's decisions</Button>}
        </div>
      )}
    </li>
  );
}
