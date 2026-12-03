import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, Device } from "../api/client";
import { ago, longDate } from "../shared/format";
import { Alert, Button, Card, Dialog, Spinner } from "./ui";

/** Where this account is signed in, so a lost or replaced phone can be signed out from here. */
export function SignedInDevices() {
  const qc = useQueryClient();
  const devices = useQuery({ queryKey: ["devices"], queryFn: () => api<Device[]>("/auth/devices") });
  const [ending, setEnding] = useState<Device | null>(null);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    if (!ending) return;
    setBusy(true);
    try {
      const r = await api<{ message: string }>(`/auth/devices/${ending.id}`, { method: "DELETE" });
      setMessage({ kind: "success", text: `${ending.name}: ${r.message}` });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof ApiError ? e.message : "That didn't work. Please try again." });
    } finally {
      setBusy(false);
      setEnding(null);
      qc.invalidateQueries({ queryKey: ["devices"] });
    }
  };

  const list = devices.data ?? [];
  return (
    <Card>
      <h2 className="text-lg font-semibold">Where you're signed in</h2>
      <p className="mt-1 text-sm text-slate-600">
        Phones stay signed in for 30 days after they were last used; browsers for 8 hours. If a phone is lost or replaced, sign it out here.
      </p>
      {devices.isLoading && <Spinner />}
      {devices.isError && <div className="mt-3"><Alert kind="error">We couldn't load your sign-ins. Refresh the page to try again.</Alert></div>}
      {message && <div className="mt-3" role="status"><Alert kind={message.kind}>{message.text}</Alert></div>}
      {list.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {list.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="font-medium text-slate-900">
                  <span aria-hidden="true">{d.kind === "phone" ? "📱 " : "💻 "}</span>
                  {d.name}
                  {d.current && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">This device</span>}
                </p>
                <p className="text-sm text-slate-600">
                  {d.kind === "phone" ? "Phone app" : "Website"} · last used {ago(d.last_used_at)} · signed in {longDate(d.signed_in_at)}
                </p>
              </div>
              {!d.current && <Button variant="secondary" className="max-sm:w-full" onClick={() => setEnding(d)}>Sign out</Button>}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!ending} title={`Sign out ${ending?.name ?? ""}?`} onClose={() => setEnding(null)}>
        <p className="text-slate-700">
          {ending?.kind === "phone"
            ? "The app on that phone will need your email and password to sign in again. Nothing you've done there is lost."
            : "That browser will need your email and password to sign in again."}
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setEnding(null)}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={signOut}>{busy ? "Signing out…" : "Sign out"}</Button>
        </div>
      </Dialog>
    </Card>
  );
}
