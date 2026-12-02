import { useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api/client";
import { Alert, Button, Dialog } from "./ui";

export default function FeedbackButton({ recordRef, label = "Something looks wrong", short }: { recordRef?: string; label?: string; short?: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const location = useLocation();
  const send = async () => {
    setState("sending");
    try {
      await api("/feedback", { method: "POST", body: { page: location.pathname + location.search, record_ref: recordRef ?? null, message } });
      setState("sent");
      setMessage("");
    } catch {
      setState("error");
    }
  };
  return (
    <>
      <button onClick={() => { setOpen(true); setState("idle"); }} className="min-h-11 rounded-lg px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 sm:min-h-0">
        {/* Phones get a one-word label; the button's name for screen readers stays the same. */}
        {short ? <><span aria-hidden className="sm:hidden">{short}</span><span className="max-sm:sr-only">{label}</span></> : label}
      </button>
      <Dialog open={open} title="Tell us what looks wrong" onClose={() => setOpen(false)}>
        {state === "sent" ? (
          <div className="space-y-4">
            <Alert kind="success">Thanks – we've sent this to the team that looks after the importer.</Alert>
            <Button onClick={() => setOpen(false)}>Close</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">We'll include the page you're on{recordRef ? " and this record" : ""}, so you only need to describe the problem.</p>
            <label className="block text-sm font-medium" htmlFor="feedback-message">What looks wrong?</label>
            <textarea id="feedback-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={4}
              className="w-full rounded-lg border border-slate-300 p-3" placeholder="For example: this name has been split the wrong way" />
            {state === "error" && <Alert kind="error">We couldn't send that. Please try again.</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={send} disabled={!message.trim() || state === "sending"}>{state === "sending" ? "Sending…" : "Send"}</Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
