import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";
import { InfiniteData, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, DecisionReply, ValuesPage } from "@/lib/api";
import { feel } from "@/lib/haptics";
import { failed } from "@/lib/telemetry";
import { C, Confirm, Icon } from "../ui";

export type Result = { ok: true; message: string } | { ok: false; error: string };
type Ctx = {
  runId: number;
  decide: (body: Record<string, unknown>) => Promise<Result>;
  applyRecommendations: (body: Record<string, unknown>) => Promise<Result>;
  bringBack: (code: string, fingerprints: string[]) => Promise<Result>;
  refresh: () => Promise<void>;
  undo: (groupId: string) => Promise<void>;
};
const ReviewCtx = createContext<Ctx | null>(null);
export const useReview = () => useContext(ReviewCtx)!;
type Toast = { id: number; message: string; groupId?: string; failed?: boolean };

/** Shared review actions: every change refreshes the review, shows a toast with Undo,
 *  and asks for confirmation when the server says the change is big. Same rules as the website. */
export function ReviewProvider({ runId, children, toastOffset = 0 }: { runId: number; children: ReactNode; toastOffset?: number }) {
  const qc = useQueryClient();
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [confirm, setConfirm] = useState<null | { message: string; run: () => Promise<Result>; resolve: (r: Result) => void }>(null);

  const show = useCallback((t: Omit<Toast, "id">) => {
    clearTimeout(timer.current);
    setToast({ ...t, id: Date.now() });
    AccessibilityInfo.announceForAccessibility(t.message);   // iOS doesn't read live regions
    timer.current = setTimeout(() => setToast(null), 9000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const refresh = useCallback(async () => {
    await Promise.all(["review", "values", "ai", "file", "groups"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  }, [qc]);

  /** Show a decision straight away on every list that holds the item; the server's answer then confirms or undoes it. */
  const showDecided = useCallback((body: Record<string, unknown>) => {
    const fps = body.fingerprints as string[] | undefined, action = body.action as string | undefined;
    if (!fps?.length || !action) return;
    const mark = (page: ValuesPage): ValuesPage => ({
      ...page,
      items: page.items.map((i) => (fps.includes(i.fingerprint) && !i.decision ? {
        ...i, decision: {
          action, label: page.options.find((o) => o.id === action)?.label ?? action,
          value: (body.value as string | undefined) ?? null, source: "person" as const, reason: null,
        },
      } : i)),
    });
    qc.setQueriesData<ValuesPage | InfiniteData<ValuesPage>>({ queryKey: ["values"] }, (old) => {
      if (!old) return old;
      return "pages" in old ? { ...old, pages: old.pages.map(mark) } : mark(old);
    });
  }, [qc]);

  const post = useCallback(async (path: string, body: Record<string, unknown>): Promise<Result> => {
    // One attempt; a big change comes back asking for confirmation, and is then sent once more with confirm: true.
    const attempt = async (b: Record<string, unknown>): Promise<Result | { confirm: string }> => {
      try {
        // decisions, recommendations and bring-back all reply with a message and the group to undo
        const r = await api<Pick<DecisionReply, "message"> & { group_id?: string | null }>(path, { method: "POST", body: b });
        await refresh();
        show({ message: r.message, groupId: r.group_id ?? undefined });
        feel.saved();
        return { ok: true, message: r.message };
      } catch (e) {
        const ask = e instanceof ApiError && e.status === 409 ? (e.detail as { needs_confirmation?: boolean; message?: string } | null) : null;
        if (ask?.needs_confirmation && !b.confirm) return { confirm: ask.message ?? "" };
        feel.failed();
        failed("decision", e);
        return { ok: false, error: e instanceof ApiError ? e.message : "That didn't work. Please try again." };
      }
    };
    const first = await attempt(body);
    // not done (refused, or a big change waiting for "are you sure?"): put back anything shown as decided too early
    if ("confirm" in first || !first.ok) await refresh();
    if (!("confirm" in first)) return first;
    return new Promise<Result>((resolve) => setConfirm({
      message: first.confirm, resolve,
      run: async () => {
        const again = await attempt({ ...body, confirm: true });
        return "confirm" in again ? { ok: false, error: "That didn't work. Please try again." } : again;
      },
    }));
  }, [refresh, show]);

  const undo = async (groupId: string) => {
    setToast(null);
    try {
      await api(`/decision-groups/${groupId}/undo`, { method: "POST" });
      await refresh();
      show({ message: "Undone." });
      feel.saved();
    } catch (e) {
      show({ message: `Couldn't undo: ${e instanceof ApiError ? e.message : "please try again."}`, failed: true });
      failed("undo", e);
      feel.failed();
    }
  };

  const value: Ctx = {
    runId, refresh, undo,
    decide: (body) => { showDecided(body); return post(`/runs/${runId}/decisions`, body); },
    applyRecommendations: (body) => post(`/runs/${runId}/recommendations/apply`, body),
    bringBack: (code, fingerprints) => post(`/runs/${runId}/decisions/clear`, { code, fingerprints }),
  };

  return (
    <ReviewCtx.Provider value={value}>
      {children}
      <Confirm open={!!confirm} title="Please confirm" message={confirm?.message ?? ""} confirmLabel="Yes, apply it"
        onCancel={() => { confirm?.resolve({ ok: false, error: "Cancelled." }); setConfirm(null); }}
        onConfirm={async () => { const c = confirm!; setConfirm(null); c.resolve(await c.run()); }} />
      {toast && (
        <View pointerEvents="box-none" style={{ position: "absolute", left: 12, right: 12, bottom: 16 + toastOffset, alignItems: "center" }}>
          <View accessibilityRole="alert" accessibilityLiveRegion="polite"
            style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.toast, borderRadius: 12, paddingLeft: 14, paddingRight: 4, paddingVertical: 4, maxWidth: 560, width: "100%",
              shadowColor: C.shadow, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 10 }}>
            <Text style={{ color: C.toastText, flex: 1, paddingVertical: 8, fontSize: 14 }}><Text style={{ color: toast.failed ? C.toastBad : C.toastGood }} aria-hidden>{toast.failed ? "! " : "✓ "}</Text>{toast.message}</Text>
            {toast.groupId && (
              <Pressable onPress={() => undo(toast.groupId!)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12 }}>
                <Text style={{ color: C.toastAction, fontWeight: "700" }}>Undo</Text>
              </Pressable>
            )}
            <Pressable onPress={() => setToast(null)} accessibilityRole="button" accessibilityLabel="Dismiss" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" color={C.toastText} />
            </Pressable>
          </View>
        </View>
      )}
    </ReviewCtx.Provider>
  );
}
