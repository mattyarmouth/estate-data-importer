import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText, FileInfo } from "@/lib/api";
import { BUSY, n } from "@/shared/format";
import { Alert, Button, C, Card, Loading, ProgressBar, Screen, Skeleton, T } from "@/components/ui";
import Mapping from "@/components/steps/Mapping";
import Questions from "@/components/steps/Questions";
import Results from "@/components/steps/Results";
import ReviewView from "@/components/review/ReviewView";
import { ErrorView } from "@/components/ErrorView";
import { qk } from "@/lib/queryKeys";

const STEPS = ["Upload", "Columns", "Confirm", "Review", "Download"];
const stepIndex = (s: string) => ({ checking: 0, mapping: 1, questions: 2, processing: 2, review: 3, exporting: 4, done: 4 } as Record<string, number>)[s] ?? 0;

function Steps({ current }: { current: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 4 }} accessible role="group" accessibilityLabel={`Step ${current + 1} of ${STEPS.length}: ${STEPS[current]}`}>
      {STEPS.map((s, i) => (
        <View key={s} style={{ flex: 1, gap: 4 }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= current ? C.brand : C.line }} />
          <Text style={[T.tiny, i === current && { color: C.brandDark, fontWeight: "700" }]} numberOfLines={1}>{s}</Text>
        </View>
      ))}
    </View>
  );
}

export default function FileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [editMapping, setEditMapping] = useState(false);
  const [backToReview, setBackToReview] = useState(false);
  const file = useQuery({
    queryKey: qk.file(id), queryFn: ({ signal }) => api<FileInfo>(`/files/${id}`, { signal }),
    refetchInterval: (q) => (q.state.data && BUSY.includes(q.state.data.status) ? 1500 : false),
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: qk.file(id) }); qc.invalidateQueries({ queryKey: qk.anyProject() }); };

  if (file.isLoading) return <Screen><Skeleton rows={2} label="Loading the file" /></Screen>;
  if (!file.data) return <Screen><ErrorView error={file.error} fallback="We couldn't find that file." onRetry={() => file.refetch()} /></Screen>;
  const f = file.data;
  let status = f.status;
  if (editMapping && ["questions", "failed"].includes(status)) status = "mapping";
  if (backToReview && status === "done") status = "review";
  const title = <Stack.Screen options={{ title: f.name }} />;
  const head = (
    <View style={{ gap: 12 }}>
      {status !== "failed" && <Steps current={stepIndex(status)} />}
      {f.warnings.length > 0 && ["mapping", "questions"].includes(status) && (
        <Alert kind="warning" title="Things we noticed about this file">
          {f.warnings.map((w) => <Text key={w} style={[T.small, { color: C.amberText }]}>• {w}</Text>)}
        </Alert>
      )}
    </View>
  );

  if (status === "review" && f.run) {
    return <>{title}<ReviewView runId={f.run.id} fileId={f.id} header={head} onExportStarted={() => { setBackToReview(false); refresh(); }} /></>;
  }
  return (
    <Screen onRefresh={() => file.refetch()} refreshing={file.isRefetching}>
      {title}
      {head}
      {status === "checking" && (
        <Card>
          <Text style={T.h3}>Checking your file</Text>
          <Text style={T.body}>We're reading the whole file to understand its layout. Nothing is changed at this stage. You can leave this screen – it will keep going.</Text>
          <Loading label={f.progress_done ? `${n(f.progress_done)} rows read` : "Reading the file"} />
        </Card>
      )}
      {status === "failed" && <Failed f={f} onRemap={() => setEditMapping(true)} refresh={refresh} onBack={() => router.back()} />}
      {status === "mapping" && <Mapping fileId={f.id} onDone={() => { setEditMapping(false); refresh(); }} onCancel={editMapping ? () => setEditMapping(false) : undefined} />}
      {status === "questions" && <Questions fileId={f.id} onStarted={refresh} onChangeMapping={() => setEditMapping(true)} />}
      {status === "processing" && f.run && (
        <Card>
          <Text style={T.h3}>Tidying up the data</Text>
          <Text style={T.body}>We're checking every row. Anything we can't be sure about will be shown to you next. You can leave this screen – it will keep going.</Text>
          <ProgressBar done={f.run.progress_done} total={f.run.progress_total} label="Processing rows" />
          <Speed done={f.run.progress_done} total={f.run.progress_total} />
        </Card>
      )}
      {status === "exporting" && (
        <Card><Text style={T.h3}>Creating your import files</Text><Loading label="Applying your decisions and running the final checks…" /></Card>
      )}
      {status === "done" && f.run && (
        <Results runId={f.run.id} onBackToReview={() => setBackToReview(true)} onFind={() => router.push(`/projects/${f.project_id}/find`)} />
      )}
    </Screen>
  );
}

function Failed({ f, onRemap, refresh, onBack }: { f: FileInfo; onRemap: () => void; refresh: () => void; onBack: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const processingFailed = !!f.run;
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await api(`/files/${f.id}/runs`, { method: "POST" }); refresh(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text style={T.h3}>We couldn't finish this file</Text>
      <Alert kind="error">{f.error || "Something went wrong."}</Alert>
      <Text style={T.body}>{processingFailed ? "You can check how the columns are matched and try again." : "The file itself has a problem. Ask the customer for a fresh export and upload it to the project."}</Text>
      {processingFailed && <Button title={busy ? "Starting…" : "Try again"} onPress={retry} disabled={busy} full />}
      {processingFailed && <Button title="Check column matching" variant="secondary" onPress={onRemap} full />}
      <Button title="Back to the project" variant="ghost" onPress={onBack} full />
      {error && <Alert kind="error">{error}</Alert>}
    </Card>
  );
}

/** Rows per second and a rough time left, worked out from how fast the progress is moving. */
function Speed({ done, total }: { done: number; total: number }) {
  const latest = useRef(done);
  const [sample, setSample] = useState<{ t0: number; d0: number; t: number; d: number } | null>(null);
  useEffect(() => { latest.current = done; }, [done]);
  useEffect(() => {
    const id = setInterval(() => {
      const t = Date.now(), d = latest.current;
      setSample((s) => (s ? { ...s, t, d } : d > 0 ? { t0: t, d0: d, t, d } : null));
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const secs = sample ? (sample.t - sample.t0) / 1000 : 0;
  const rate = sample && secs >= 2 ? (sample.d - sample.d0) / secs : 0;
  if (!rate) return <Text style={T.small}>Working out how long this will take…</Text>;
  const left = Math.max(0, (total - done) / rate);
  const mins = Math.ceil(left / 60);
  return <Text style={T.small}>{n(Math.round(rate))} rows a second · {left < 60 ? "under a minute" : `about ${mins} minute${mins === 1 ? "" : "s"}`} left</Text>;
}
