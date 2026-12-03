import { Observe } from "expo-observe";
import { ApiError } from "./api";

/** A crash or unhandled error, for the Observe dashboard. A server error's message can quote values from a customer's
 *  file, so for those only the HTTP status and what was being done (method and path, which hold only ids) go out. */
export function reportCrash(e: unknown) {
  try {
    if (e instanceof ApiError) {
      const safe = new Error(`ApiError: HTTP ${e.status}${e.technical ? ` (${e.technical.replace(/ – .*$/, "")})` : ""}`);
      safe.name = "ApiError";
      safe.stack = (e.stack ?? "").split("\n").slice(1).join("\n");   // the stack, minus the message line
      Observe.reportError(safe);
    } else {
      Observe.reportError(e);
    }
  } catch { /* never let reporting break the app */ }
}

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
