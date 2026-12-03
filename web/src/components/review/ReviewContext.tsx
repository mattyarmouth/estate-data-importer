import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../api/client";
import { Button, Dialog } from "../ui";

type Result = { ok: true; message: string } | { ok: false; error: string };
type Ctx = {
  runId: number;
  decide: (body: Record<string, unknown>) => Promise<Result>;
  applyRecommendations: (body: Record<string, unknown>) => Promise<Result>;
  bringBack: (code: string, fingerprints: string[]) => Promise<Result>;
  undo: (groupId: string) => Promise<void>;
};
const ReviewCtx = createContext<Ctx | null>(null);
export const useReview = () => useContext(ReviewCtx)!;

type Toast = { id: number; message: string; groupId?: string; kind: "success" | "error" };

/** Shared review actions: every change refreshes the whole review, shows a toast with Undo,
 *  and asks for confirmation when the server says the change is big. */
export function ReviewProvider({ runId, children }: { runId: number; children: ReactNode }) {
  const qc = useQueryClient();
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number>();
  const [confirm, setConfirm] = useState<null | { message: string; run: () => Promise<Result>; resolve: (r: Result) => void }>(null);

  const show = useCallback((t: Omit<Toast, "id">) => {
    window.clearTimeout(timer.current);
    setToast({ ...t, id: Date.now() });
    timer.current = window.setTimeout(() => setToast(null), 9000);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const refresh = useCallback(async () => {
    await Promise.all(["review", "values", "groups", "leftout", "ai"].map((k) => qc.invalidateQueries({ queryKey: [k, runId] })));
  }, [qc, runId]);

  const post = useCallback(async (path: string, body: Record<string, unknown>, toastIt = true): Promise<Result> => {
    try {
      const r = await api<{ message: string; group_id?: string }>(path, { method: "POST", body });
      await refresh();
      if (toastIt) show({ message: r.message, groupId: r.group_id, kind: "success" });
      return { ok: true, message: r.message };
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.detail?.needs_confirmation) {
        return new Promise<Result>((resolve) =>
          setConfirm({ message: e.detail.message, run: () => post(path, { ...body, confirm: true }), resolve }));
      }
      const error = e instanceof ApiError ? e.message : "That didn't work. Please try again.";
      return { ok: false, error };
    }
  }, [refresh, show]);

  const value: Ctx = {
    runId,
    decide: (body) => post(`/runs/${runId}/decisions`, body),
    applyRecommendations: (body) => post(`/runs/${runId}/recommendations/apply`, body),
    bringBack: (code, fingerprints) => post(`/runs/${runId}/decisions/clear`, { code, fingerprints }),
    undo: async (groupId) => {
      await api(`/decision-groups/${groupId}/undo`, { method: "POST" }).catch(() => {});
      await refresh();
      show({ message: "Undone.", kind: "success" });
    },
  };

  return (
    <ReviewCtx.Provider value={value}>
      {children}
      <Dialog open={!!confirm} title="Please confirm" onClose={() => { confirm?.resolve({ ok: false, error: "Cancelled." }); setConfirm(null); }}>
        <p className="mb-6">{confirm?.message}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => { confirm?.resolve({ ok: false, error: "Cancelled." }); setConfirm(null); }}>Cancel</Button>
          <Button onClick={async () => { const c = confirm!; setConfirm(null); c.resolve(await c.run()); }}>Yes, apply it</Button>
        </div>
      </Dialog>
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 sm:bottom-6">
        {toast && (
          <div key={toast.id} role="status" className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-900 py-1 pl-4 pr-1 text-sm text-white shadow-2xl sm:gap-4 sm:py-3 sm:pl-5 sm:pr-3">
            <span className="py-2"><span aria-hidden className="mr-2 text-emerald-400">✓</span>{toast.message}</span>
            {toast.groupId && (
              <button onClick={() => { const g = toast.groupId!; setToast(null); value.undo(g); }}
                className="min-h-11 shrink-0 rounded-md px-3 py-1 font-semibold text-amber-300 hover:bg-white/10 sm:min-h-0 sm:px-2">Undo</button>
            )}
            <button onClick={() => setToast(null)} aria-label="Dismiss" className="grid h-11 w-11 shrink-0 place-items-center rounded-md text-slate-300 hover:bg-white/10 sm:h-auto sm:w-auto sm:px-1">✕</button>
          </div>
        )}
      </div>
    </ReviewCtx.Provider>
  );
}
