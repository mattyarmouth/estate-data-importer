import { useState } from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api, errorText, MappingData } from "@/lib/api";
import { Alert, Button, C, Card, Checkbox, Field, Loading, ProgressBar, Select, T } from "../ui";
import { ErrorView } from "../ErrorView";
import { qk } from "@/lib/queryKeys";

/** Tell us what each column in the customer's file contains – one card per column. */
export default function Mapping({ fileId, onDone, onCancel }: { fileId: number; onDone: () => void; onCancel?: () => void }) {
  const data = useQuery({ queryKey: qk.mapping(fileId), queryFn: ({ signal }) => api<MappingData>(`/files/${fileId}/mapping`, { signal }) });
  const [edited, setMapping] = useState<Record<string, string> | null>(null);
  const [save, setSave] = useState(false);
  const [recipe, setRecipe] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (data.isLoading) return <Loading />;
  if (!data.data) return <ErrorView error={data.error} fallback="We couldn't load the columns." onRetry={() => data.refetch()} />;
  const d = data.data;
  const mapping = edited ?? d.mapping;
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api(`/files/${fileId}/mapping`, { method: "PUT", body: { mapping, save_recipe_as: save ? recipe.trim() : null } });
      onDone();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const targets = d.targets.map((t) => ({ id: t.id, label: t.label }));
  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Text style={T.h2} accessibilityRole="header">Match the columns</Text>
        <Text style={T.body}>Tell us what each column in the customer's file contains. We've made suggestions from the column names and the data – check them, and change any that are wrong.</Text>
      </Card>
      {d.columns.map((c) => {
        const pct = d.rows ? Math.round((c.filled / d.rows) * 100) : 0;
        return (
          <Card key={c.name} style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <Text style={[T.h3, { flex: 1 }]}>{c.name}</Text>
              <Text style={T.tiny}>{pct}% filled in</Text>
            </View>
            <ProgressBar done={c.filled} total={d.rows} label={`${c.name}: ${pct}% filled in`} />
            <Text style={T.small} numberOfLines={2}>{c.samples.length ? c.samples.slice(0, 3).join("  ·  ") : "(empty)"}</Text>
            <Select label={`What the column ${c.name} contains`} value={mapping[c.name] || "ignore"} options={targets}
              onChange={(v) => setMapping({ ...mapping, [c.name]: v })} />
          </Card>
        );
      })}
      <Card style={{ backgroundColor: C.lineSoft }}>
        <Checkbox label="Remember this for other files from the same system" checked={save} onChange={setSave} />
        {save && <Field label="Name of the old system" value={recipe} onChangeText={setRecipe} autoCapitalize="words" placeholder="e.g. Reapit contacts" />}
      </Card>
      {error && <Alert kind="error">{error}</Alert>}
      <Button title={busy ? "Saving…" : "Continue"} onPress={submit} disabled={busy || (save && !recipe.trim())} full />
      {onCancel && <Button title="Cancel" variant="secondary" onPress={onCancel} full />}
    </View>
  );
}
