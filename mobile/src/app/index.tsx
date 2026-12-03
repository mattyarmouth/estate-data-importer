import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, errorText, ProjectSummary } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { n } from "@/shared/format";
import { Alert, Button, C, Card, Field, Loading, Screen, Sheet, T, Tile } from "@/components/ui";
import { ErrorView } from "@/components/ErrorView";

const LIGHT: Record<string, { color: string; text: string }> = {
  green: { color: "#10b981", text: "All done" }, amber: { color: "#fbbf24", text: "Needs you" },
  red: { color: "#dc2626", text: "Problem" }, grey: { color: "#cbd5e1", text: "Not started" },
};

export default function Projects() {
  const router = useRouter();
  const { signOut, email } = useAuth();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectSummary[]>("/projects") });
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ id: number }>("/projects", { method: "POST", body: { name: name.trim(), source_system: source.trim() || null } });
      setCreating(false); setName(""); setSource("");
      projects.refetch();
      router.push(`/projects/${r.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally { setBusy(false); }
  };
  const list = projects.data ?? [];
  const open = list.filter((p) => !p.completed), finished = list.filter((p) => p.completed);
  return (
    <Screen onRefresh={() => projects.refetch()} refreshing={projects.isRefetching}
      footer={<Button title="New customer onboarding" onPress={() => setCreating(true)} full />}>
      <Stack.Screen options={{ title: "Onboardings", headerRight: () => (
        <Pressable onPress={signOut} accessibilityRole="button" accessibilityLabel={`Sign out${email ? ` ${email}` : ""}`} hitSlop={10} style={{ padding: 8 }}>
          <Text style={{ color: C.brandDark, fontWeight: "600" }}>Sign out</Text>
        </Pressable>
      ) }} />
      {projects.isLoading && <Loading />}
      {projects.isError && <ErrorView error={projects.error} fallback="We couldn't load your projects." onRetry={() => projects.refetch()} />}
      {projects.data && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Tile label="Onboardings" value={n(list.length)} />
          <Tile label="Need you" value={n(open.filter((p) => p.light === "amber").length)} tone={open.some((p) => p.light === "amber") ? "amber" : undefined} />
          <Tile label="Files uploaded" value={n(list.reduce((a, p) => a + p.files, 0))} sub={`${n(list.reduce((a, p) => a + p.files_done, 0))} with import files ready`} />
          <Tile label="Contacts checked" value={n(list.reduce((a, p) => a + p.contacts, 0))} />
        </View>
      )}
      {projects.data && list.length === 0 && (
        <Card><Text style={T.h3}>No onboardings yet</Text><Text style={T.body}>Start one for each new customer, then upload the contacts file from their old system.</Text></Card>
      )}
      {[["In progress", open], ["Finished", finished]].map(([title, items]) => (items as ProjectSummary[]).length > 0 && (
        <View key={title as string} style={{ gap: 8 }}>
          <Text style={T.h2} accessibilityRole="header">{title as string}</Text>
          <View style={{ backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
            {(items as ProjectSummary[]).map((p, i) => {
              const l = LIGHT[p.completed ? "green" : p.light] ?? LIGHT.grey;
              return (
                <Pressable key={p.id} onPress={() => router.push(`/projects/${p.id}`)} accessibilityRole="link"
                  accessibilityLabel={`${p.name}. ${p.completed ? "Finished" : l.text}. ${p.files} ${p.files === 1 ? "file" : "files"}`}
                  style={({ pressed }) => [{ padding: 16, flexDirection: "row", alignItems: "center", gap: 12 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }, pressed && { backgroundColor: C.lineSoft }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={T.h3}>{p.name}</Text>
                    <Text style={T.small}>{p.source_system ? `${p.source_system} · ` : ""}{p.files} {p.files === 1 ? "file" : "files"}{p.contacts ? ` · ${n(p.contacts)} contacts` : ""}</Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.color }} />
                    <Text style={T.small}>{p.completed ? "Finished" : l.text}</Text>
                  </View>
                  <Text style={{ color: "#94a3b8", fontSize: 18 }}>›</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <Sheet open={creating} title="New customer onboarding" onClose={() => setCreating(false)}>
        <Field label="Customer name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="e.g. Smith & Co Lettings" autoFocus />
        <Field label="Their old system (optional)" value={source} onChangeText={setSource} autoCapitalize="words" placeholder="e.g. Reapit" />
        {error && <Alert kind="error">{error}</Alert>}
        <Button title={busy ? "Creating…" : "Create project"} onPress={create} disabled={busy || !name.trim()} full />
      </Sheet>
    </Screen>
  );
}
