import { Observe } from "expo-observe";
import { ApiError } from "./api";

/**
 * Records that something the person tried didn't work, for the Observe dashboard. Only the kind of action and
 * the HTTP status go out – never the server's message, which can quote values from a customer's file.
 */
export function failed(action: "upload" | "download" | "decision" | "undo" | "export", e: unknown) {
  const status = e instanceof ApiError ? e.status : -1;
  if (status === 0 && e instanceof ApiError && /cancelled/.test(e.technical ?? "")) return;   // the person cancelled it
  try {
    Observe.logEvent(`${action}.failed`, { severity: status >= 500 || status === -1 ? "error" : "warn", attributes: { status } });
  } catch { /* never let reporting break the app */ }
}
