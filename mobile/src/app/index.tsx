import { useState } from "react";
import { Platform, Pressable, Switch, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, Created, errorText, ProjectSummary } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { n } from "@/shared/format";
import { Alert, Button, C, Card, Confirm, Field, Screen, Sheet, Skeleton, T, Tile, Icon } from "@/components/ui";
import { ErrorView } from "@/components/ErrorView";
import { useLock } from "@/lib/lock";
import { ObserveInteractiveMarker } from "expo-observe";
import { qk } from "@/lib/queryKeys";

/** read when drawn, so the colours follow light/dark */
const lights = (): Record<string, { color: string; text: string }> => ({
  green: { color: C.good, text: "All done" }, amber: { color: C.warning, text: "Needs you" },
  red: { color: C.bad, text: "Problem" }, grey: { color: C.field, text: "Not started" },
});

export default function Projects() {
  const router = useRouter();
  const { signOut, email } = useAuth();
  const projects = useQuery({ queryKey: qk.projects(), queryFn: ({ signal }) => api<ProjectSummary[]>("/projects", { signal }) });
  const [creating, setCreating] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<Created>("/projects", { method: "POST", body: { name: name.trim(), source_system: source.trim() || null } });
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
        <Pressable onPress={() => setConfirmOut(true)} accessibilityRole="button" accessibilityLabel={`Sign out${email ? ` ${email}` : ""}`} hitSlop={10} style={{ padding: 8 }}>
          <Text style={{ color: C.brandDark, fontWeight: "600" }}>Sign out</Text>
        </Pressable>
      ) }} />
      {projects.isLoading && <Skeleton tiles={4} rows={4} label="Loading your onboardings" />}
      {projects.isError && <ErrorView error={projects.error} fallback="We couldn't load your projects." onRetry={() => projects.refetch()} />}
      {projects.data && <ObserveInteractiveMarker />}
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
          <View style={{ backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
            {(items as ProjectSummary[]).map((p, i) => {
              const l = lights()[p.completed ? "green" : p.light] ?? lights().grey;
              return (
                <Pressable key={p.id} onPress={() => router.push(`/projects/${p.id}`)} accessibilityRole="link"
                  style={({ pressed }) => [{ padding: 16, flexDirection: "row", alignItems: "center", gap: 12 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }, pressed && { backgroundColor: C.lineSoft }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={T.h3}>{p.name}</Text>
                    <Text style={T.small}>{p.source_system ? `${p.source_system} · ` : ""}{p.files} {p.files === 1 ? "file" : "files"}{p.contacts ? ` · ${n(p.contacts)} contacts` : ""}</Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.color }} />
                    <Text style={T.small}>{p.completed ? "Finished" : l.text}</Text>
                  </View>
                  <Icon name="chevron-forward" color={C.icon} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <ThisPhone />
      <Confirm open={confirmOut} title="Sign out of Data Importer?" message="You'll need your email and password to sign in again on this phone."
        confirmLabel="Sign out" onConfirm={() => { setConfirmOut(false); signOut(); }} onCancel={() => setConfirmOut(false)} />
      <Sheet open={creating} title="New customer onboarding" onClose={() => setCreating(false)}>
        <Field label="Customer name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="e.g. Smith & Co Lettings" autoFocus />
        <Field label="Their old system (optional)" value={source} onChangeText={setSource} autoCapitalize="words" placeholder="e.g. Reapit" />
        {error && <Alert kind="error">{error}</Alert>}
        <Button title={busy ? "Creating…" : "Create project"} onPress={create} disabled={busy || !name.trim()} full />
      </Sheet>
    </Screen>
  );
}

/** Settings for this phone: the optional fingerprint/face lock, and where to sign it out remotely. */
function ThisPhone() {
  const { available, enabled, setEnabled } = useLock();
  const { server } = useAuth();
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={{ gap: 8, marginTop: 8 }}>
      <Text style={T.h2} accessibilityRole="header">This phone</Text>
      <Card>
        {available ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={T.h3}>Lock with fingerprint or face</Text>
              <Text style={T.small}>Asks when the app opens, and after a minute away.</Text>
            </View>
            <Switch value={enabled} accessibilityLabel="Lock with fingerprint or face"
              trackColor={{ true: C.brand, false: C.line }}
              onValueChange={async (on) => setNote(await setEnabled(on))} />
          </View>
        ) : Platform.OS !== "web" ? (
          <Text style={T.small}>To lock the app with your fingerprint or face, set one up in your phone's settings first.</Text>
        ) : null}
        {note && <Alert kind="warning">{note}</Alert>}
        <Text style={T.small}>Stays signed in for 30 days after you last use it. If this phone is lost, sign it out from the website: {server.replace(/^https?:\/\//, "")}/phone-app.</Text>
      </Card>
    </View>
  );
}
