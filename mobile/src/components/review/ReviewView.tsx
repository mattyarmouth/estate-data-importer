import { useRef, useState } from "react";
import { RefreshControl, Text, useWindowDimensions, View } from "react-native";
import { KeyboardAwareScrollView, KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { AiStatus, api, errorText, IssueGroup, RecentGroup, Review } from "@/lib/api";
import { failed } from "@/lib/telemetry";
import { n, plural } from "@/shared/format";
import { Alert, Button, C, Card, Confirm, Pill, ProgressBar, Skeleton, SplitBar, T, Tile } from "../ui";
import { AiPanel } from "./AiPanel";
import { OfflineBanner } from "../OfflineBanner";
import { IssueCard } from "./IssueCard";
import { ReviewProvider, useReview } from "./ReviewContext";
import { ErrorView } from "../ErrorView";
import { UpdateBanner } from "../UpdateBanner";
import { qk } from "@/lib/queryKeys";


export default function ReviewView({ runId, fileId, onExportStarted, header }: { runId: number; fileId: number; onExportStarted: () => void; header?: React.ReactNode }) {
  return (
    <ReviewProvider runId={runId} toastOffset={96}>
      <Inner runId={runId} fileId={fileId} onExportStarted={onExportStarted} header={header} />
    </ReviewProvider>
  );
}

function DoneList({ groups, info }: { groups: IssueGroup[]; info?: boolean }) {
  if (!groups.length) return null;
  return (
    <View style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.greenLine, borderRadius: 14, overflow: "hidden" }}>
      <Text style={[T.small, { fontWeight: "600", color: C.greenText, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.greenLine }]}>
        {info ? "Checked" : "Decided"} – {plural(groups.length, "problem type", "problem types")}
      </Text>
      {groups.map((g, i) => (
        <View key={g.code} style={i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }}><IssueCard group={g} info={info} /></View>
      ))}
    </View>
  );
}

/** Shown when the file was checked with an earlier version of our rules: one tap processes it again. */
function ProcessAgain({ fileId, onStarted }: { fileId: number; onStarted: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setOpen(false); setError(null);
    try {
      await api(`/files/${fileId}/runs`, { method: "POST" });
      onStarted();
    } catch (e) { setError(errorText(e)); }
  };
  return (
    <Alert kind="warning" title="This file was checked with an earlier version of our rules">
      <Text style={[T.body, { color: C.amberText }]}>
        Process it again to use the latest checks – for example, contacts that shared a value like "TBC" each get their own decision. Your decisions so far are kept and applied again.
      </Text>
      <Button title="Process this file again" onPress={() => setOpen(true)} full style={{ marginTop: 10 }} />
      {error && <Text style={{ color: C.redText, marginTop: 6 }} accessibilityRole="alert">{error}</Text>}
      <Confirm open={open} title="Process this file again?" confirmLabel="Process again" cancelLabel="Not now" onConfirm={go} onCancel={() => setOpen(false)}
        message="It takes a minute or two for a large file. Your decisions are kept and applied again, and anything new will be waiting for you." />
    </Alert>
  );
}

function Inner({ runId, fileId, onExportStarted, header }: { runId: number; fileId: number; onExportStarted: () => void; header?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // Reserve a full line for the next action when scaling would squeeze the count into a narrow column.
  const compact = width - 32 < 280 * fontScale;
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const needsY = useRef(0);
  const review = useQuery({ queryKey: qk.review(runId), queryFn: ({ signal }) => api<Review>(`/runs/${runId}/issues`, { signal }) });
  const ai = useQuery({ queryKey: qk.ai(runId), queryFn: ({ signal }) => api<AiStatus>(`/runs/${runId}/ai`, { signal }) });
  const groups = useQuery({ queryKey: qk.groups(runId), queryFn: ({ signal }) => api<RecentGroup[]>(`/runs/${runId}/decision-groups`, { signal }) });
  const { applyRecommendations, undo, refresh } = useReview();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmExport, setConfirmExport] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (review.isLoading) return <View style={{ padding: 16 }}><Skeleton tiles={4} rows={3} label="Loading the review" /></View>;
  if (!review.data) return <View style={{ padding: 16 }}><ErrorView error={review.error} fallback="We couldn't load the review." onRetry={() => review.refetch()} /></View>;
  const r = review.data, h = r.health;
  const all = [...r.needs_decision, ...r.for_information];
  const recommendable = all.reduce((a, g) => a + (g.undecided_records ? g.recommendation?.applicable_records ?? 0 : 0), 0);
  const waitingGroups = r.needs_decision.filter((g) => g.undecided_records > 0);
  const doneGroups = r.needs_decision.filter((g) => g.undecided_records === 0);
  const infoWaiting = r.for_information.filter((g) => g.undecided_records > 0);
  const infoDone = r.for_information.filter((g) => g.undecided_records === 0);
  const goToDecisions = () => scroll.current?.scrollTo({ y: Math.max(0, needsY.current - 8), animated: true });
  const startExport = async () => {
    if (exporting) return;
    setConfirmExport(false); setError(null); setExporting(true);
    try {
      await api(`/runs/${runId}/exports`, { method: "POST" });
      onExportStarted();
    } catch (e) { setError(errorText(e)); setExporting(false); failed("export", e); }
  };
  const applyAll = async () => {
    setBusy(true); setError(null);
    const res = await applyRecommendations({});
    setBusy(false);
    if (!res.ok) setError(res.error);
  };
  const { decided, total } = r.decisions;
  const progress = (
    <View style={{ flex: compact ? undefined : 1, gap: 4 }}>
      <Text style={[T.small, T.strong]}>{waitingGroups.length ? `${plural(h.waiting, "contact", "contacts")} waiting` : "Everything decided"}</Text>
      {total > 0 && <ProgressBar done={decided} total={total} label={`${decided} of ${total} decided`} color={decided === total ? C.good : C.series} />}
    </View>
  );
  const exportAnyway = waitingGroups.length > 0 && (
    <Button title="Create import files anyway" variant="ghost" small onPress={() => setConfirmExport(true)} disabled={exporting} />
  );

  return (
    <View style={{ flex: 1 }}>
      <OfflineBanner />
      <UpdateBanner />
      <KeyboardAwareScrollView ref={scroll} bottomOffset={24} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.brand} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        {header}
        {compact && progress}
        {r.older_rules && <ProcessAgain fileId={fileId} onStarted={onExportStarted} />}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Tile label="Contacts in the file" value={n(r.summary.total)} />
          <Tile label="Ready to import" value={n(h.ready + h.with_note)} sub={`${r.summary.total ? Math.round(((h.ready + h.with_note) / r.summary.total) * 100) : 0}% of the file`} tone="green" />
          <Tile label="Need your decision" value={n(h.waiting)} sub="Won't be imported until decided" tone={h.waiting ? "amber" : undefined} />
          <Tile label="Tidy-ups made for you" value={n(r.changes.reduce((a, c) => a + c.count, 0))} sub="Automatic, safe changes" />
        </View>
        <Card>
          <Text style={T.h3}>Where every contact stands</Text>
          <SplitBar total={h.total} parts={[
            { label: "Ready", value: h.ready, color: C.good }, { label: "Ready, with a note", value: h.with_note, color: C.series },
            { label: "Waiting for you", value: h.waiting, color: C.warning }, { label: "Left out", value: h.left_out, color: C.neutral },
          ]} />
          <Text style={T.tiny}>"With a note" means something we couldn't use was kept in the contact's notes instead of being lost.</Text>
        </Card>

        {recommendable > 0 && ai.data && !ai.data.available && (
          <Card style={{ backgroundColor: C.sky, borderColor: C.skyLine }}>
            <Text style={[T.h3, { color: C.skyText }]}>We have a recommendation for {plural(recommendable, "contact", "contacts")}</Text>
            <Text style={[T.small, { color: C.skyText }]}>Each one says why. You can apply them all at once, or one by one below – and undo any of them.</Text>
            <Button title={`Apply all our recommendations (${n(recommendable)})`} onPress={applyAll} disabled={busy} full />
          </Card>
        )}
        <AiPanel runId={runId} onGoToDecisions={goToDecisions} />

        <View style={{ gap: 12 }} onLayout={(e) => { needsY.current = e.nativeEvent.layout.y; }}>
          <View style={{ gap: 4 }}>
            <Text style={T.h2} accessibilityRole="header">Needs your decision</Text>
            <Text style={T.small}>These contacts won't be imported until you decide.</Text>
          </View>
          {total > 0 && (
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
                <Text style={T.small}>Decisions made</Text><Text style={[T.small, T.strong]}>{n(decided)} of {n(total)}</Text>
              </View>
              <ProgressBar done={decided} total={total} label="Decisions made" color={decided === total ? C.good : C.series} />
            </View>
          )}
          {compact && exportAnyway}
          {waitingGroups.length === 0 && <Alert kind="success">Nothing is waiting for you. You can create the import files.</Alert>}
          {waitingGroups.map((g) => <IssueCard key={g.code} group={g} />)}
          <DoneList groups={doneGroups} />
        </View>

        {r.for_information.length > 0 && (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={T.h2} accessibilityRole="header">Worth checking</Text>
              <Text style={T.small}>These contacts will be imported either way. Nothing is lost – anything we couldn't use is kept in the contact's notes – but you can fix values or follow our recommendation.</Text>
            </View>
            {infoWaiting.map((g) => <IssueCard key={g.code} group={g} info />)}
            <DoneList groups={infoDone} info />
          </View>
        )}

        {groups.data && groups.data.length > 0 && (
          <View style={{ gap: 8 }}>
            <Text style={T.h2} accessibilityRole="header">Your recent decisions</Text>
            <View style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: "hidden" }}>
              {groups.data.slice(0, 8).map((g, i) => (
                <View key={g.group_id} style={[{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 14, paddingVertical: 4 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }]}>
                  <View style={{ flex: 1, gap: 4, paddingVertical: 6 }}>
                    {g.source !== "person" && <Pill tone={g.source === "ai" ? "violet" : "green"} text={g.source === "ai" ? "AI" : "Rules"} />}
                    <Text style={T.small}><Text style={T.strong}>{g.choice}</Text> · {g.title} ({plural(g.records, "contact", "contacts")})</Text>
                  </View>
                  <Button title="Undo" variant="ghost" small onPress={() => undo(g.group_id)} />
                </View>
              ))}
            </View>
          </View>
        )}
        {error && <Alert kind="error">{error}</Alert>}
      </KeyboardAwareScrollView>

      <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.card, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10 + insets.bottom, gap: 8 }}
        testID="review-footer" accessibilityLabel={compact ? "Review actions" : "Your progress"}>
        <View style={compact ? undefined : { flexDirection: "row", alignItems: "center", gap: 12 }}>
          {!compact && progress}
          {waitingGroups.length
            ? <Button title="Next to decide ↓" small onPress={goToDecisions} />
            : <Button title={exporting ? "Starting…" : "Create files"} small onPress={startExport} disabled={exporting} />}
        </View>
        {!compact && exportAnyway}
      </View>
      <Confirm open={confirmExport} title="Some contacts still need a decision" confirmLabel="Create the files anyway" cancelLabel="Keep reviewing"
        onConfirm={startExport} onCancel={() => setConfirmExport(false)}
        message={`${plural(r.waiting_records, "contact", "contacts")} won't be in the import file yet. They'll be listed in the "not imported" file. You can come back, decide, and create the files again at any time.`} />
    </View>
  );
}
