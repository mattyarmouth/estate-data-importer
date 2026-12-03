import { useState } from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api, errorText, QuestionsData } from "@/lib/api";
import { Alert, Button, C, Card, Loading, Radio, T } from "../ui";
import { ErrorView } from "../ErrorView";
import { qk } from "@/lib/queryKeys";

/** What we worked out about the file, and anything we need the person to confirm before processing. */
export default function Questions({ fileId, onStarted, onChangeMapping }: { fileId: number; onStarted: () => void; onChangeMapping: () => void }) {
  const q = useQuery({ queryKey: qk.questions(fileId), queryFn: ({ signal }) => api<QuestionsData>(`/files/${fileId}/questions`, { signal }) });
  const [picked, setAnswers] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorView error={q.error} fallback="We couldn't load this step." onRetry={() => q.refetch()} />;
  const d = q.data;
  const answers = picked ?? d.answers ?? {};
  const allAnswered = d.questions.every((x) => answers[x.id]);
  const start = async () => {
    setBusy(true); setError(null);
    try {
      await api(`/files/${fileId}/questions`, { method: "PUT", body: { answers } });
      await api(`/files/${fileId}/runs`, { method: "POST" });
      onStarted();
    } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <View style={{ gap: 12 }}>
      {d.recipe_name && (
        <Alert kind="success" title={`We recognised this layout (${d.recipe_name})`}>
          <Text style={[T.body, { color: C.greenText }]}>The columns were matched for you.</Text>
          <Button title="Check the column matching" variant="ghost" small style={{ alignSelf: "flex-start", marginLeft: -12 }} onPress={onChangeMapping} />
        </Alert>
      )}
      <Card>
        <Text style={T.h2} accessibilityRole="header">What we worked out</Text>
        {d.auto.length === 0 ? <Text style={T.body}>Nothing special to note.</Text>
          : d.auto.map((a) => <Text key={a} style={T.body}><Text style={{ color: C.good }}>✓ </Text>{a}</Text>)}
      </Card>
      {d.questions.length > 0 && (
        <Card>
          <Text style={T.h2} accessibilityRole="header">{d.questions.length === 1 ? "One thing to confirm" : `${d.questions.length} things to confirm`}</Text>
          {d.questions.map((qq) => (
            <View key={qq.id} style={{ gap: 8, marginTop: 4 }} accessibilityRole="radiogroup" accessibilityLabel={qq.text}>
              <Text style={[T.body, T.strong]}>{qq.text}</Text>
              {qq.options.map((o) => (
                <Radio key={o.id} label={o.label} selected={answers[qq.id] === o.id} onPress={() => setAnswers({ ...answers, [qq.id]: o.id })} />
              ))}
              {qq.note && <Text style={T.small}>{qq.note}</Text>}
            </View>
          ))}
        </Card>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      <Button title={busy ? "Starting…" : "Start processing"} onPress={start} disabled={!allAnswered || busy} full />
      {!allAnswered && <Text style={[T.small, { textAlign: "center" }]}>Answer the question{d.questions.length > 1 ? "s" : ""} above to continue.</Text>}
      {!d.recipe_name && <Button title="Change column matching" variant="secondary" onPress={onChangeMapping} full />}
    </View>
  );
}
