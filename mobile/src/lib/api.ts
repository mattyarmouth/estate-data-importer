import Constants from "expo-constants";

export * from "../shared/api-types";

/** A failed request. `message` is written for the person; `technical` says exactly what failed, for the
 *  "Details" link and for support – so a wrong upload format can never again look like a lost connection. */
export class ApiError extends Error {
  status: number;
  detail: unknown;
  technical: string | null;
  constructor(status: number, detail: unknown, technical: string | null = null) {
    super(typeof detail === "string" ? detail : (detail as { message?: string } | null)?.message || "Something went wrong.");
    this.status = status;
    this.detail = detail;
    this.technical = technical;
  }
  /** The server didn't answer at all (offline, timed out, refused before sending). */
  get unreachable() { return this.status === 0; }
}

export const DEFAULT_SERVER: string = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? "";

/** Who we're talking to and as whom. Set by the sign-in screen and kept in secure storage. */
const session = { server: DEFAULT_SERVER, token: null as string | null };
let onUnauthorised: () => void = () => {};

export function configure(server: string, token: string | null) {
  session.server = normaliseServer(server);
  session.token = token;
}
export const currentSession = () => ({ ...session });
export function setUnauthorisedHandler(fn: () => void) { onUnauthorised = fn; }
export const notifyUnauthorised = () => onUnauthorised();

export function normaliseServer(s: string): string {
  let v = s.trim().replace(/\/+$/, "");
  if (v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
  return v;
}

export function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { "X-Requested-With": "importer" };
  if (session.token) h.Authorization = `Bearer ${session.token}`;
  return h;
}

const TIMEOUT_MS = 30_000;
export const OFFLINE_TEXT = "Couldn't connect to the server. Check you're online, then try again.";

type Options = { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal; timeoutMs?: number };

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const method = opts.method || "GET";
  const headers = authHeaders();
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  opts.signal?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(`${session.server}/api${path}`, { method, headers, body, credentials: "omit", signal: timeout.signal });
  } catch (e) {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    if (opts.signal?.aborted) throw new ApiError(0, "Cancelled.", `${method} ${path} cancelled`);
    if (timeout.signal.aborted) throw new ApiError(0, "The server took too long to answer. Please try again.", `${method} ${path} timed out`);
    throw new ApiError(0, OFFLINE_TEXT, `${method} ${path} failed before a reply – ${why}`);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
  if (res.status === 401 && !path.startsWith("/auth/login")) onUnauthorised();
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    throw new ApiError(res.status, detail ?? "Something went wrong on the server. Please try again.", `${method} ${path} → HTTP ${res.status}`);
  }
  return data as T;
}

export const errorText = (e: unknown, fallback = "That didn't work. Please try again.") =>
  e instanceof ApiError ? e.message : fallback;

export const errorDetails = (e: unknown): string | null =>
  e instanceof ApiError ? e.technical : e instanceof Error ? `${e.name}: ${e.message}` : null;
