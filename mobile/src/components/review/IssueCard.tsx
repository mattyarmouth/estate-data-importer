import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api, IssueGroup, ValuesPage } from "@/lib/api";
import { n } from "@/shared/format";
import { Button, C, Loading, Pill, T } from "../ui";
import { ItemCard } from "./ItemCard";
import { useReview } from "./ReviewContext";

const INLINE = 3;

export function reviewHref(runId: number, g: { code: string; title: string }, tab: "undecided" | "decided" | "ai" | "all" = "undecided") {
  return { pathname: "/review/[runId]/[code]" as const, params: { runId: String(runId), code: g.code, title: g.title, tab } };
}

/** One kind of problem: what it is, what happens if you do nothing, our recommendation, the first few
 *  contacts in full, quick actions for all of them, and a way to review every one. */
export function IssueCard({ group, info = false }: { group: IssueGroup; info?: boolean }) {
  const router = useRouter();
  const { runId, decide, applyRecommendations } = useReview();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = group.undecided_records;
  const preview = useQuery({
    queryKey: ["values", runId, group.code, "inline", waiting], enabled: waiting > 0,
    queryFn: () => api<ValuesPage>(`/runs/${runId}/issues/${group.code}?status=undecided&page=1&page_size=${INLINE}`),
  });
  const rec = group.recommendation;
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true); setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) setError((r as { error: string }).error);
  };
  const bulk = group.options.filter((o) => o.id !== "edit" && o.id !== "edit_value");
  const decidedText = Object.entries(group.decided).map(([k, v]) => `${k} (${n(v)})`).join(", ");
  const more = (preview.data?.total ?? 0) - INLINE;

  if (waiting === 0) {
    return (
      <Pressable onPress={() => router.push(reviewHref(runId, group, "decided"))} accessibilityRole="button"
        accessibilityLabel={`${group.title}. Decided: ${decidedText}. See decisions`}
        style={({ pressed }) => [{ paddingVertical: 12, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10 }, pressed && { backgroundColor: C.lineSoft }]}>
        <Text style={{ color: C.good, fontWeight: "700" }}>✓</Text>
        <View style={{ flex: 1 }}>
          <Text style={[T.body, { color: C.text, fontWeight: "500" }]}>{group.title}</Text>
          {decidedText ? <Text style={[T.small, { color: C.greenText }]}>Decided: {decidedText}</Text> : null}
        </View>
        <Text style={{ color: "#94a3b8", fontSize: 18 }}>›</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ backgroundColor: "#fff", borderWidth: 1, borderColor: info ? C.line : C.amberLine, borderRadius: 14, overflow: "hidden" }}
      accessibilityLabel={group.title} testID={`issue-${group.code}`}>
      <View style={{ padding: 14, gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
          <Text style={[T.h3, { flex: 1 }]} accessibilityRole="header">{group.title}</Text>
          <Pill tone={info ? "grey" : "amber"} text={`${n(waiting)} ${info ? "to check" : "waiting"}`} />
        </View>
        <Text style={T.small}>{group.description}</Text>
        <Text style={[T.small, { color: C.body }]}>{group.consequence}</Text>
        {decidedText ? <Text style={[T.small, { color: C.greenText }]}>Decided: {decidedText}</Text> : null}
        {rec && rec.applicable_records > 0 && group.distinct_values > 1 && (
          <View style={{ backgroundColor: C.sky, borderColor: C.skyLine, borderWidth: 1, borderRadius: 10, padding: 10, gap: 8 }}>
            <Text style={[T.small, { color: C.skyText }]}>
              <Text style={{ fontWeight: "700" }}>
                Our recommendation{rec.applicable_records < waiting ? ` for ${n(rec.applicable_records)} of ${n(waiting)}` : ""}:{" "}
                {rec.single ? rec.label : rec.breakdown.map((b) => `${b.label} (${b.records})`).join(", ")}.
              </Text>{" "}{rec.single ? rec.reason : ""}
            </Text>
            <Button title={`Apply recommendation${rec.applicable_records > 1 ? ` (${n(rec.applicable_records)})` : ""}`} disabled={busy} full
              onPress={() => run(() => applyRecommendations({ code: group.code }))} />
          </View>
        )}
      </View>
      <View style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.lineSoft, padding: 10, gap: 10 }}>
        {preview.isLoading && <Loading />}
        {preview.data && preview.data.total > INLINE && <Text style={[T.tiny, { paddingHorizontal: 4 }]}>Showing {INLINE} of {n(preview.data.total)} waiting</Text>}
        {preview.data?.items.map((it) => (
          <ItemCard key={it.fingerprint} item={it} options={preview.data!.options} code={group.code} kind={preview.data!.field_kind} />
        ))}
      </View>
      <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.lineSoft }}>
        {group.distinct_values > 1 && bulk.length > 0 && (
          <>
            <Text style={T.small}>All {n(waiting)} waiting:</Text>
            {bulk.map((o) => (
              <Button key={o.id} title={`${o.label} – all`} variant="secondary" disabled={busy} full
                onPress={() => run(() => decide({ code: group.code, action: o.id, all_undecided: true }))} />
            ))}
          </>
        )}
        {more > 0 && <Button title={`Review all ${n(waiting)}`} variant="ghost" full onPress={() => router.push(reviewHref(runId, group))} />}
        {group.records - waiting > 0 && (
          <Button title={`See decisions (${n(group.records - waiting)})`} variant="ghost" full onPress={() => router.push(reviewHref(runId, group, "decided"))} />
        )}
        {error && <Text style={{ color: C.redText, fontSize: 13 }} accessibilityRole="alert">{error}</Text>}
      </View>
    </View>
  );
}
