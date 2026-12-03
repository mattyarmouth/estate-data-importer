import { useState, useRef } from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api, errorText, Results as ResultsData } from "@/lib/api";
import { failed } from "@/lib/telemetry";
import { downloadAndShare } from "@/lib/download";
import { n, plural } from "@/shared/format";
import { Alert, Button, C, Card, Loading, ProgressBar, SplitBar, T } from "../ui";
import { ErrorView } from "../ErrorView";
import { qk } from "@/lib/queryKeys";

const KIND: Record<string, { title: string; text: string }> = {
  import: { title: "Import file", text: "Load this into our software. Don't open and save it in Excel first." },
  not_imported: { title: "Not imported", text: "Every contact that was left out, and why." },
  summary: { title: "Customer summary", text: "A short report you can send to the customer." },
};

function Bars({ items }: { items: { text: string; count: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <View style={{ gap: 10 }}>
      {items.map((i) => (
        <View key={i.text} style={{ gap: 4 }} accessible role="group" accessibilityLabel={`${i.text}: ${n(i.count)}`}>
          <Text style={T.small}>{i.text}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: C.series, width: `${Math.max(2, (i.count / max) * 80)}%` }} />
            <Text style={[T.small, T.strong]}>{n(i.count)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export default function Results({ runId, onBackToReview, onFind }: { runId: number; onBackToReview: () => void; onFind: () => void }) {
  const res = useQuery({ queryKey: qk.results(runId), queryFn: ({ signal }) => api<ResultsData>(`/runs/${runId}/results`, { signal }) });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [got, setGot] = useState(0);
  const cancel = useRef<AbortController | null>(null);
  if (res.isLoading) return <Loading />;
  if (res.isError) return <ErrorView error={res.error} fallback="We couldn't load the results." onRetry={() => res.refetch()} />;
  const e = res.data?.export;
  if (!e || e.status !== "done" || !e.counts) return <Alert kind="error">{e?.error || "The import files aren't ready."}</Alert>;
  const c = e.counts;
  const balanced = c.rows_in === c.imported + c.not_imported;
  const share = async (name: string) => {
    const ctl = new AbortController();
    cancel.current = ctl;
    setBusy(name); setError(null); setGot(0);
    try { await downloadAndShare(e.id, name, { onProgress: setGot, signal: ctl.signal }); }
    catch (err) { if (!ctl.signal.aborted) { setError(errorText(err, "The download failed. Please try again.")); failed("download", err); } }
    finally { setBusy(null); cancel.current = null; }
  };
  return (
    <View style={{ gap: 12 }}>
      <Alert kind="success" title="Your import files are ready">{`Batch ${e.batch_id}`}</Alert>
      <Card>
        <Text style={T.h2}>The numbers</Text>
        <Text style={{ fontSize: 44, fontWeight: "700", color: C.text }}>{n(c.imported)}</Text>
        <Text style={T.body}>contacts imported, out of {n(c.rows_in)} in the file ({c.rows_in ? Math.round((c.imported / c.rows_in) * 1000) / 10 : 0}%)</Text>
        <SplitBar total={c.rows_in} parts={[
          { label: "Imported", value: c.imported, color: C.good },
          { label: "Still waiting for your decision", value: c.waiting_for_review, color: C.warning },
          { label: "Left out by choice", value: c.left_out_by_choice, color: C.neutral },
          { label: "Didn't pass the import checks", value: c.failed_preflight, color: C.bad },
        ].filter((p) => p.value > 0 || p.label === "Imported")} />
        <Text style={[T.small, { color: balanced ? C.greenText : C.redText }]}>
          {balanced ? "✓ The numbers add up: every contact is either imported or listed as not imported." : "The numbers don't add up – please report this."}
        </Text>
      </Card>
      <Card>
        <Text style={T.h2}>Download</Text>
        <Text style={T.small}>Each file opens your phone's share sheet – save it to Files, or send it to your computer.</Text>
        {e.files.map((f) => (
          <View key={f.name} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, gap: 8 }}>
            <Text style={T.h3}>{KIND[f.kind]?.title ?? f.name}</Text>
            <Text style={T.small}>{KIND[f.kind]?.text}{f.rows != null ? ` ${plural(f.rows, "row", "rows")}.` : ""}</Text>
            {busy === f.name && got > 0 && <ProgressBar done={Math.round(got * 100)} total={100} label="Downloading" />}
            {busy === f.name
              ? <Button title="Cancel download" variant="secondary" onPress={() => cancel.current?.abort()} full />
              : <Button title="Download" accessibilityLabel={`Download ${KIND[f.kind]?.title ?? f.name}`}
                  variant={f.kind === "import" ? "primary" : "secondary"} disabled={!!busy} onPress={() => share(f.name)} full />}
          </View>
        ))}
        {error && <Alert kind="error">{error}</Alert>}
      </Card>
      {e.reasons.length > 0 && (
        <Card><Text style={T.h2}>Why contacts weren't imported</Text><Text style={T.small}>The full list, with each contact's reference, is in the "Not imported" download.</Text><Bars items={e.reasons} /></Card>
      )}
      {e.changes.length > 0 && <Card><Text style={T.h2}>What we tidied up</Text><Bars items={e.changes} /></Card>}
      <Button title="Change decisions and create again" variant="secondary" onPress={onBackToReview} full />
      <Button title="Find a record" variant="ghost" onPress={onFind} full />
    </View>
  );
}
