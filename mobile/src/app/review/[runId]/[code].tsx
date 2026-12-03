import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { OfflineBanner } from "@/components/OfflineBanner";
import { useQuery } from "@tanstack/react-query";
import { api, ValuesPage } from "@/lib/api";
import { n } from "@/shared/format";
import { Button, C, Checkbox, Field, Loading, T } from "@/components/ui";
import { ItemCard } from "@/components/review/ItemCard";
import { ReviewProvider, useReview } from "@/components/review/ReviewContext";
import { ErrorView } from "@/components/ErrorView";

const TABS = [["undecided", "Waiting"], ["decided", "Decided"], ["ai", "By AI"], ["all", "All"]] as const;
type Tab = (typeof TABS)[number][0];

export default function ReviewAll() {
  const p = useLocalSearchParams<{ runId: string; code: string; title?: string; tab?: Tab }>();
  const runId = Number(p.runId);
  return (
    <ReviewProvider runId={runId} toastOffset={80}>
      <Stack.Screen options={{ title: p.title ?? "Review" }} />
      <List runId={runId} code={p.code} startTab={(p.tab as Tab) ?? "undecided"} />
    </ReviewProvider>
  );
}

/** Review every value in a problem group: filter, search, select several and act on them together. */
function List({ runId, code, startTab }: { runId: number; code: string; startTab: Tab }) {
  const insets = useSafeAreaInsets();
  const { decide, applyRecommendations } = useReview();
  const [tab, setTab] = useState<Tab>(startTab);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = useQuery({
    queryKey: ["values", runId, code, tab, search, page],
    queryFn: ({ signal }) => api<ValuesPage>(`/runs/${runId}/issues/${code}?status=${tab}&page=${page}&page_size=20&q=${encodeURIComponent(search)}`, { signal }),
  });
  const d = data.data;
  const selectable = tab === "undecided" || tab === "all";
  const pageFps = d?.items.filter((i) => !i.decision).map((i) => i.fingerprint) ?? [];
  const allOnPage = pageFps.length > 0 && pageFps.every((f) => selected.has(f));
  const toggle = (fp: string, on: boolean) => setSelected((s) => { const nn = new Set(s); if (on) nn.add(fp); else nn.delete(fp); return nn; });
  const bulk = async (run: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true); setError(null);
    const r = await run();
    setBusy(false);
    if (r.ok) setSelected(new Set()); else setError((r as { error: string }).error);
  };
  const choices = d?.options.filter((o) => o.id !== "edit" && o.id !== "edit_value") ?? [];
  const pages = d ? Math.ceil(d.total / d.page_size) : 1;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <OfflineBanner />
      <FlatList renderScrollComponent={(props) => <KeyboardAwareScrollView {...props} bottomOffset={24} />}
        data={d?.items ?? []} keyExtractor={(i) => i.fingerprint} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            {d && <Text style={T.small}>{d.description} {d.consequence}</Text>}
            <View style={{ flexDirection: "row", backgroundColor: "#e2e8f0", borderRadius: 10, padding: 3 }} accessibilityRole="tablist">
              {TABS.map(([id, label]) => (
                <Pressable key={id} onPress={() => { setTab(id); setPage(1); setSelected(new Set()); }} accessibilityRole="tab" aria-selected={tab === id}
                  style={[{ flex: 1, minHeight: 40, borderRadius: 8, alignItems: "center", justifyContent: "center" }, tab === id && { backgroundColor: "#fff" }]}>
                  <Text style={[T.small, { fontWeight: "600" }, tab === id && { color: C.text }]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            <Field label="Search" value={q} onChangeText={setQ} placeholder="Value, name or reference" onSubmit={() => { setSearch(q.trim()); setPage(1); }} />
            {d && <Text style={T.tiny}>{n(d.total)} {d.total === 1 ? "item" : "items"}{pages > 1 ? ` · page ${page} of ${pages}` : ""}</Text>}
            {data.isLoading && <Loading />}
            {data.isError && <ErrorView error={data.error} fallback="We couldn't load these items." onRetry={() => data.refetch()} />}
          </View>
        }
        ListEmptyComponent={d ? <Text style={[T.body, { textAlign: "center", padding: 24 }]}>{tab === "undecided" ? "Nothing waiting here." : tab === "ai" ? "The AI hasn't decided any of these." : "Nothing to show."}</Text> : undefined}
        renderItem={({ item }) => (
          <ItemCard item={item} options={d!.options} code={code} kind={d!.field_kind}
            selectable={selectable && !item.decision} selected={selected.has(item.fingerprint)} onSelect={(v) => toggle(item.fingerprint, v)} />
        )}
        ListFooterComponent={d && pages > 1 ? (
          <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
            <Button title="Previous" variant="secondary" disabled={page === 1} onPress={() => setPage(page - 1)} style={{ flex: 1 }} />
            <Button title="Next" variant="secondary" disabled={page >= pages} onPress={() => setPage(page + 1)} style={{ flex: 1 }} />
          </View>
        ) : undefined}
      />
      {selectable && d && pageFps.length > 0 && (
        <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: "#fff", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 + insets.bottom, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Checkbox label="Select all on this page" checked={allOnPage}
              onChange={(on) => setSelected((s) => { const nn = new Set(s); pageFps.forEach((f) => (on ? nn.add(f) : nn.delete(f))); return nn; })} />
            <Text style={T.small}>{selected.size} selected</Text>
          </View>
          {selected.size > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Button title="Apply our recommendation" small disabled={busy} onPress={() => bulk(() => applyRecommendations({ code, fingerprints: [...selected] }))} />
              {choices.map((o) => (
                <Button key={o.id} title={o.label} variant="secondary" small disabled={busy} onPress={() => bulk(() => decide({ code, action: o.id, fingerprints: [...selected] }))} />
              ))}
            </View>
          )}
          {error && <Text style={{ color: C.redText, fontSize: 13 }} accessibilityRole="alert">{error}</Text>}
        </View>
      )}
    </View>
  );
}
