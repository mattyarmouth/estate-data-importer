import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, RecordDetail } from "@/lib/api";
import { n } from "@/shared/format";
import { C, Card, Icon, Loading, Pill, Screen, T } from "@/components/ui";
import { ErrorView } from "@/components/ErrorView";
import { qk } from "@/lib/queryKeys";

/** One record: where it came from and everything that happened to it. Its own screen, so Back returns to the search. */
export default function Record() {
  const { run, row } = useLocalSearchParams<{ id: string; run: string; row: string }>();
  const detail = useQuery({
    queryKey: qk.record(run, row),
    queryFn: ({ signal }) => api<RecordDetail>(`/runs/${run}/records/${row}`, { signal }),
  });
  return (
    <Screen onRefresh={() => detail.refetch()} refreshing={detail.isRefetching}>
      {detail.isLoading && <Loading label="Loading the record" />}
      {detail.isError && <ErrorView error={detail.error} fallback="We couldn't load that record." onRetry={() => detail.refetch()} />}
      {detail.data && <Detail d={detail.data} />}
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
          {d.changes.map((c, i) => (
            <View key={`c${i}`} style={{ flexDirection: "row", gap: 6 }}><Icon name="checkmark-circle" color={C.good} /><Text style={[T.body, { flex: 1 }]}>{c.text}</Text></View>
          ))}
          {d.issues.map((x, i) => (
            <Text key={`i${i}`} style={T.body}>{x.needs_decision ? "Waiting: " : ""}{x.text}{x.decision ? ` – you chose: ${x.decision}` : x.needs_decision ? " – waiting for a decision" : ""}</Text>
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
