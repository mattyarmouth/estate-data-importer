import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AiGroup, AiOverview, AiStatus, api, errorText } from "@/lib/api";
import { n, plural } from "@/shared/format";
import { Alert, Button, C, Card, Confirm, ProgressBar, SplitBar, T, Tile, MONO } from "../ui";
import { reviewHref } from "./IssueCard";
import { afterDecision, qk } from "@/lib/queryKeys";
import { themed } from "../theme";

const MODEL_NAMES: Record<string, string> = {
  "claude-sonnet-5-5": "Claude Sonnet 5.5", "claude-haiku-5-5": "Claude Haiku 5.5", "claude-opus-5-5": "Claude Opus 5.5",
};
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
function duration(a: string, b: string | null) {
  if (!b) return "";
  const s = Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000));
  return s < 60 ? plural(s, "second", "seconds") : `${Math.floor(s / 60)} min ${s % 60} s`;
}
const { violetCard } = themed(() => ({ violetCard: { borderColor: C.violetLine, backgroundColor: C.violetSoft } }));

/** "Sort it for me": our rules, then AI for the judgement calls – with an overview of everything it did. */
export function AiPanel({ runId, onGoToDecisions }: { runId: number; onGoToDecisions: () => void }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: qk.ai(runId), queryFn: ({ signal }) => api<AiStatus>(`/runs/${runId}/ai`, { signal }),
    refetchInterval: (q) => (["queued", "running"].includes(q.state.data?.latest?.status ?? "") ? 1500 : false),
  });
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const wasRunning = useRef(false);
  const latest = status.data?.latest;
  const running = !!latest && ["queued", "running"].includes(latest.status);
  useEffect(() => {
    if (running) wasRunning.current = true;
    else if (wasRunning.current && latest) {
      wasRunning.current = false;
      [qk.review(runId), qk.values(runId)].forEach((queryKey) => qc.invalidateQueries({ queryKey }));
    }
  }, [running, latest, qc, runId]);

  const start = async () => {
    setError(null); setStarting(true);
    try {
      await api(`/runs/${runId}/ai`, { method: "POST" });
      await qc.invalidateQueries({ queryKey: qk.ai(runId) });
    } catch (e) { setError(errorText(e)); } finally { setStarting(false); }
  };
  if (!status.data?.eligible) return null;
  const { available, eligible, model } = status.data;
  const modelName = MODEL_NAMES[model] ?? model;

  if (running && latest) {
    return (
      <Card style={violetCard}>
        <Text style={T.h2}><Text style={{ color: C.violetText }}>✦ </Text>Sorting what we can…</Text>
        <Text style={T.body}>Our rules have gone first. {modelName} is now looking at the judgement calls. You can leave this screen – it carries on.</Text>
        <ProgressBar done={latest.done} total={latest.total} label="Values checked by AI" />
        <Text style={T.tiny}>{n(latest.done)} of {n(latest.total)} checked</Text>
      </Card>
    );
  }
  const offer = eligible.values > 0 && (!latest || latest.status === "failed" || eligible.new_values > 0);
  return (
    <View style={{ gap: 16 }}>
      {latest && <Overview ov={latest} runId={runId} modelName={modelName} onGoToDecisions={onGoToDecisions} />}
      {offer && available && (
        <Card style={violetCard}>
          <Text style={T.h2}><Text style={{ color: C.violetText }}>✦ </Text>{latest ? "Sort what's left" : "Let AI sort what it can"}</Text>
          <Text style={T.body}>
            {eligible.need_decision > 0 ? `${plural(eligible.need_decision, "contact needs", "contacts need")} your decision` : ""}
            {eligible.need_decision > 0 && eligible.worth_checking > 0 ? " and " : ""}
            {eligible.worth_checking > 0 ? `${eligible.need_decision > 0 ? n(eligible.worth_checking) : plural(eligible.worth_checking, "contact", "contacts")} ${eligible.need_decision > 0 ? "more are" : eligible.worth_checking === 1 ? "is" : "are"} worth checking (imported either way)` : ""}.
            {" "}We'll apply our rules first, then ask {modelName} about the judgement calls – name order, junk names, contact types, typos and duplicates.
          </Text>
          {["It only acts when it's sure. Everything else is left for you, with its suggestion and reason.",
            "Every answer goes through the same checks as yours, and it can't invent names or drop contacts that have contact details.",
            "You get an overview of everything it did, and can undo it all in one tap."].map((t) => (
            <Text key={t} style={T.small}><Text style={{ color: C.good }}>✓ </Text>{t}</Text>
          ))}
          <Text style={T.tiny}>Sent to Anthropic for this: the value, the name, email addresses and contact type. Phone numbers are shortened to their last 3 digits; notes and card numbers are never sent.</Text>
          <Button title={starting ? "Starting…" : latest ? "Sort what's left" : `Sort ${n(eligible.records)} contacts for me`} onPress={start} disabled={starting} full />
          {error && <Alert kind="error">{error}</Alert>}
        </Card>
      )}
      {offer && !available && !latest && (
        <Card>
          <Text style={T.h3}>AI sorting isn't set up on this server</Text>
          <Text style={T.small}>It can settle most of the {plural(eligible.records, "contact", "contacts")} below for you. Ask whoever looks after the server to add an Anthropic API key.</Text>
        </Card>
      )}
    </View>
  );
}

function Overview({ ov, runId, modelName, onGoToDecisions }: { ov: AiOverview; runId: number; modelName: string; onGoToDecisions: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState<null | "ai" | "all">(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const left = ov.still_waiting.need_decision + ov.still_waiting.worth_checking;
  const rules = ov.rules_undone ? 0 : ov.by_rules, byAi = ov.ai_undone ? 0 : ov.by_ai;
  const undo = async (which: "ai" | "all") => {
    setConfirmUndo(null);
    try {
      const r = await api<{ message: string }>(`/ai-runs/${ov.id}/undo`, { method: "POST", body: { which } });
      setMessage({ ok: true, text: r.message });
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
    afterDecision(runId).forEach((queryKey) => qc.invalidateQueries({ queryKey }));
  };
  if (ov.status === "failed") {
    return <Alert kind="warning" title="AI sorting didn't finish">{`${ov.error ?? ""} ${ov.by_rules > 0 && !ov.rules_undone ? `Our rules still sorted ${plural(ov.by_rules, "contact", "contacts")}.` : ""}`.trim()}</Alert>;
  }
  return (
    <Card>
      <Text style={T.h2} accessibilityRole="header"><Text style={{ color: C.violetText }}>✦ </Text>What was sorted for you</Text>
      <Text style={T.tiny}>{modelName} · {duration(ov.started_at, ov.finished_at)}{ov.cost_usd != null ? ` · cost about $${ov.cost_usd.toFixed(2)}` : ""}</Text>
      {message && <Alert kind={message.ok ? "success" : "error"}>{message.text}</Alert>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Tile label="Sorted by our rules" value={n(rules)} sub={ov.rules_undone ? "Undone" : "Certain, fixed rules"} tone="green" />
        <Tile label="Sorted by AI" value={n(byAi)} sub={ov.ai_undone ? "Undone" : "Confident, checked answers"} tone="green" />
        <Tile label="AI left for you" value={n(ov.left_by_ai)} sub="Not sure enough – suggestion shown" tone={ov.left_by_ai ? "amber" : undefined} />
        <Tile label="Still to decide" value={n(ov.still_waiting.need_decision)} tone={ov.still_waiting.need_decision ? "amber" : "green"}
          sub={ov.still_waiting.worth_checking ? `+ ${n(ov.still_waiting.worth_checking)} worth checking` : "Nothing else to check"} />
      </View>
      {rules + byAi + left > 0 && (
        <SplitBar total={rules + byAi + left} parts={[
          { label: "By our rules", value: rules, color: C.good },
          { label: "By AI", value: byAi, color: C.series },
          { label: "Still for you", value: left, color: C.warning },
        ].filter((p) => p.value > 0)} />
      )}
      {ov.still_waiting.need_decision > 0 && (
        <Button title={`Go to the ${plural(ov.still_waiting.need_decision, "contact", "contacts")} still to decide ↓`} variant="secondary" full onPress={onGoToDecisions} />
      )}
      <Text style={[T.h3, { marginTop: 6 }]}>By problem type</Text>
      <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, overflow: "hidden" }}>
        {ov.groups.map((g, i) => (
          <GroupRow key={g.code} g={g} first={i === 0} open={open === g.code} aiUndone={ov.ai_undone}
            onToggle={() => setOpen(open === g.code ? null : g.code)} onReview={() => router.push(reviewHref(runId, g, "ai"))} />
        ))}
      </View>
      {!ov.ai_undone && ov.by_ai > 0 && <Button title="Undo the AI's decisions" variant="secondary" full onPress={() => setConfirmUndo("ai")} />}
      {!(ov.ai_undone && ov.rules_undone) && <Button title="Undo everything from this pass" variant="ghost" full onPress={() => setConfirmUndo("all")} />}
      <Confirm open={!!confirmUndo} danger confirmLabel="Undo" cancelLabel="Keep them" onCancel={() => setConfirmUndo(null)} onConfirm={() => undo(confirmUndo!)}
        title={confirmUndo === "ai" ? "Undo the AI's decisions?" : "Undo everything from this pass?"}
        message={confirmUndo === "ai"
          ? `The ${plural(ov.by_ai, "contact", "contacts")} the AI decided will need deciding again. Our rules' decisions stay.`
          : "Everything this pass decided – by our rules and by AI – will need deciding again. Decisions you made yourself aren't touched."} />
    </Card>
  );
}

function GroupRow({ g, first, open, onToggle, onReview, aiUndone }: { g: AiGroup; first: boolean; open: boolean; onToggle: () => void; onReview: () => void; aiUndone: boolean }) {
  const rules = sum(g.by_rules), ai = aiUndone ? 0 : sum(g.by_ai);
  const line = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k} (${n(v)})`).join(", ");
  return (
    <View style={!first && { borderTopWidth: 1, borderTopColor: C.line }}>
      <Pressable onPress={onToggle} accessibilityRole="button" aria-expanded={open}
        style={({ pressed }) => [{ padding: 12, gap: 4, minHeight: 44 }, pressed && { backgroundColor: C.lineSoft }]}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text style={[T.body, { flex: 1, color: C.text, fontWeight: "500" }]}>{g.title}</Text>
          <Text style={{ color: C.icon }}>{open ? "▴" : "▾"}</Text>
        </View>
        <Text style={T.small}>
          {[rules > 0 ? `${n(rules)} by rules` : null, ai > 0 ? `${n(ai)} by AI` : null, g.left > 0 ? `${n(g.left)} left for you` : null].filter(Boolean).join(" · ")}
        </Text>
      </Pressable>
      {open && (
        <View style={{ backgroundColor: C.bg, padding: 12, paddingTop: 4, gap: 8 }}>
          {rules > 0 && <Text style={T.small}><Text style={T.strong}>Our rules: </Text>{line(g.by_rules)}.</Text>}
          {ai > 0 && (
            <>
              <Text style={T.small}><Text style={T.strong}>AI: </Text>{line(g.by_ai)}. Some of its decisions:</Text>
              {g.ai_examples.map((e) => (
                <View key={e.fingerprint} style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 8 }}>
                  <Text style={T.small}><Text style={{ fontFamily: MONO, color: C.text }}>{e.value || "(blank)"}</Text> → <Text style={T.strong}>{e.choice}</Text></Text>
                  <Text style={T.tiny}>{e.reason}</Text>
                </View>
              ))}
            </>
          )}
          {g.left > 0 && (
            <>
              <Text style={T.small}><Text style={T.strong}>Left for you</Text> – the AI wasn't sure, or its answer didn't pass our checks:</Text>
              {g.left_examples.map((e) => (
                <View key={e.fingerprint} style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.amberLine, borderRadius: 8, padding: 8 }}>
                  <Text style={T.small}><Text style={{ fontFamily: MONO, color: C.text }}>{e.value || "(blank)"}</Text>{e.suggestion ? <> – it suggests <Text style={T.strong}>{e.suggestion}</Text></> : null}</Text>
                  <Text style={T.tiny}>{e.reason}{e.why_not ? ` ${e.why_not}` : ""}</Text>
                </View>
              ))}
            </>
          )}
          {ai > 0 && <Button title="Check the AI's decisions" variant="secondary" full onPress={onReview} />}
        </View>
      )}
    </View>
  );
}
