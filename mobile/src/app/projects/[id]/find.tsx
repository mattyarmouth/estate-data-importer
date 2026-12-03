import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, Hit, RecordDetail } from "@/lib/api";
import { n } from "@/shared/format";
import { Button, C, Card, Field, Loading, Pill, Screen, T } from "@/components/ui";
import { ErrorView } from "@/components/ErrorView";

export default function FindRecord() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<{ run: number; row: number } | null>(null);
  const hits = useQuery({ queryKey: ["explain", id, q], enabled: q.length >= 2, queryFn: () => api<Hit[]>(`/projects/${id}/explain?q=${encodeURIComponent(q)}`) });
  const detail = useQuery({ queryKey: ["record", selected], enabled: !!selected, queryFn: () => api<RecordDetail>(`/runs/${selected!.run}/records/${selected!.row}`) });
  const search = () => { setSelected(null); setQ(text.trim()); };

  if (selected) {
    return (
      <Screen>
        <Button title="← Back to results" variant="ghost" small style={{ alignSelf: "flex-start" }} onPress={() => setSelected(null)} />
        {detail.isLoading && <Loading />}
        {detail.isError && <ErrorView error={detail.error} fallback="We couldn't load that record." onRetry={() => detail.refetch()} />}
        {detail.data && <Detail d={detail.data} />}
      </Screen>
    );
  }
  return (
    <Screen>
      <Text style={T.body}>See exactly where a contact came from and everything that happened to it.</Text>
      <Field label="Name, reference, email or postcode" value={text} onChangeText={setText} placeholder="e.g. C-000204 or Smith" onSubmit={search} />
      <Button title="Search" onPress={search} disabled={text.trim().length < 2} />
      {hits.isLoading && q.length >= 2 && <Loading />}
      {hits.isError && <ErrorView error={hits.error} fallback="The search didn't work." onRetry={() => hits.refetch()} />}
      {hits.data && hits.data.length === 0 && <Text style={T.body}>No records found.</Text>}
      {hits.data && hits.data.length > 0 && (
        <View style={{ backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
          {hits.data.map((h, i) => (
            <Pressable key={`${h.run_id}-${h.row}`} onPress={() => setSelected({ run: h.run_id, row: h.row })} accessibilityRole="button"
              style={({ pressed }) => [{ padding: 14, flexDirection: "row", alignItems: "center", gap: 8 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }, pressed && { backgroundColor: C.lineSoft }]}>
              <View style={{ flex: 1 }}>
                <Text style={T.h3}>{h.name || "(no name)"}</Text>
                <Text style={T.small}>{h.reference} · {h.file}</Text>
              </View>
              <Text style={{ color: "#94a3b8", fontSize: 18 }} aria-hidden>›</Text>
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}

function Pairs({ data }: { data: [string, string][] }) {
  return (
    <View style={{ gap: 8 }}>
      {data.map(([k, v]) => (
        <View key={k}><Text style={T.small}>{k}</Text><Text style={[T.body, { color: C.text }]} selectable>{v}</Text></View>
      ))}
    </View>
  );
}

function Detail({ d }: { d: RecordDetail }) {
  const finalEntries = Object.entries(d.final).filter(([, v]) => v);
  return (
    <>
      <Card>
        <Text style={T.h2}>Reference {d.reference}</Text>
        <Text style={T.small}>From {d.file}, row {n(d.row)} (line {n(d.line)} of the file)</Text>
        <Pill text={d.outcome} tone={d.status === "imported" ? "green" : d.status === "waiting" ? "amber" : "grey"} />
      </Card>
      {(d.changes.length > 0 || d.issues.length > 0) && (
        <Card>
          <Text style={T.h3}>What happened</Text>
          {d.changes.map((c, i) => <Text key={`c${i}`} style={T.body}>✓ {c.text}</Text>)}
          {d.issues.map((x, i) => (
            <Text key={`i${i}`} style={T.body}>{x.needs_decision ? "⏳" : "•"} {x.text}{x.decision ? ` – you chose: ${x.decision}` : x.needs_decision ? " – waiting for a decision" : ""}</Text>
          ))}
        </Card>
      )}
      <Card><Text style={T.h3}>In the old system</Text><Pairs data={Object.entries(d.original)} /></Card>
      <Card>
        <Text style={T.h3}>{d.status === "imported" ? "In the import file" : "What it would look like"}</Text>
        {finalEntries.length ? <Pairs data={finalEntries} /> : <Text style={T.small}>Nothing to show yet.</Text>}
      </Card>
    </>
  );
}
