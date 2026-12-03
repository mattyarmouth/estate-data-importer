import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, Hit } from "@/lib/api";
import { Button, C, Field, Loading, Screen, T, Icon } from "@/components/ui";
import { ErrorView } from "@/components/ErrorView";
import { qk } from "@/lib/queryKeys";

export default function FindRecord() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const hits = useQuery({ queryKey: qk.explain(id, q), enabled: q.length >= 2, queryFn: ({ signal }) => api<Hit[]>(`/projects/${id}/explain?q=${encodeURIComponent(q)}`, { signal }) });
  const router = useRouter();
  const search = () => setQ(text.trim());
  return (
    <Screen>
      <Text style={T.body}>See exactly where a contact came from and everything that happened to it.</Text>
      <Field label="Name, reference, email or postcode" value={text} onChangeText={setText} placeholder="e.g. C-000204 or Smith" onSubmit={search} />
      <Button title="Search" onPress={search} disabled={text.trim().length < 2} />
      {hits.isLoading && q.length >= 2 && <Loading />}
      {hits.isError && <ErrorView error={hits.error} fallback="The search didn't work." onRetry={() => hits.refetch()} />}
      {hits.data && hits.data.length === 0 && <Text style={T.body}>No records found.</Text>}
      {hits.data && hits.data.length > 0 && (
        <View style={{ backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
          {hits.data.map((h, i) => (
            <Pressable key={`${h.run_id}-${h.row}`} onPress={() => router.push({ pathname: "/projects/[id]/record", params: { id, run: String(h.run_id), row: String(h.row) } })} accessibilityRole="link"
              style={({ pressed }) => [{ padding: 14, flexDirection: "row", alignItems: "center", gap: 8 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }, pressed && { backgroundColor: C.lineSoft }]}>
              <View style={{ flex: 1 }}>
                <Text style={T.h3}>{h.name || "(no name)"}</Text>
                <Text style={T.small}>{h.reference} · {h.file}</Text>
              </View>
              <Icon name="chevron-forward" color={C.icon} />
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}
