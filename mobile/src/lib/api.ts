import Constants from "expo-constants";

export * from "./types";

export class ApiError extends Error {
  status: number;
  detail: any;
  constructor(status: number, detail: any) {
    super(typeof detail === "string" ? detail : detail?.message || "Something went wrong.");
    this.status = status;
    this.detail = detail;
  }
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

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers = authHeaders();
  let body: any;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`${session.server}/api${path}`, { method: opts.method || "GET", headers, body, credentials: "omit" });
  } catch {
    throw new ApiError(0, "We couldn't reach the server. Check your connection and try again.");
  }
  if (res.status === 401 && !path.startsWith("/auth/login")) onUnauthorised();
  const data = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.detail ?? "Something went wrong. Please try again.");
  return data as T;
}

export const errorText = (e: unknown, fallback = "That didn't work. Please try again.") =>
  e instanceof ApiError ? e.message : fallback;
