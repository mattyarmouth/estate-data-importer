export class ApiError extends Error {
  status: number;
  detail: any;
  constructor(status: number, detail: any) {
    super(typeof detail === "string" ? detail : detail?.message || "Something went wrong.");
    this.status = status;
    this.detail = detail;
  }
}

let onUnauthorised: () => void = () => {};
export function setUnauthorisedHandler(fn: () => void) {
  onUnauthorised = fn;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "importer" };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: opts.method || "GET", headers, body, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "We couldn't reach the server. Check your connection and try again.");
  }
  if (res.status === 401 && !path.startsWith("/auth/login")) onUnauthorised();
  const data = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.detail ?? "Something went wrong. Please try again.");
  return data as T;
}

// ---- types ----
export type RunInfo = {
  id: number; status: string; progress_done: number; progress_total: number; error: string | null; waiting: number | null;
  summary: { total: number; clean: number; review: number } | null;
};
export type FileInfo = {
  id: number; name: string; status: string; error: string | null; rows: number | null; progress_done: number;
  size_bytes: number; created_at: string; warnings: string[]; recipe_name: string | null; project_id: number;
  project_name?: string; run: RunInfo | null; export: { id: number; status: string; error: string | null } | null;
};
export type Project = {
  id: number; name: string; source_system: string | null; files: FileInfo[]; completed: boolean;
  completed_at: string | null; deletes_on: string | null; files_deleted_at: string | null; retention_days: number;
};
export type ProjectSummary = { id: number; name: string; source_system: string | null; files: number; files_done: number; contacts: number; light: string; created_at: string; completed: boolean };
export type Option = { id: string; label: string; default: boolean };
export type Advice = { action: string; label: string; reason: string; value: string | null; apply_ready: boolean };
export type GroupAdvice = { applicable_records: number; single: boolean; action: string; label: string; reason: string; breakdown: { label: string; records: number }[] };
export type Context = {
  name: string; read_as: string; reference: string | null; row: number; line: number; phones: string[]; emails: string[];
  address: string; role: string | null; created: string | null; notes: string | null;
  other?: Omit<Context, "other"> | null;
};
export type IssueGroup = {
  code: string; title: string; description: string; records: number; undecided_records: number; distinct_values: number;
  examples: { value: string; reference: string | null; count: number }[]; options: Option[];
  decided: Record<string, number>; needs_decision: boolean;
  consequence: string; severity: string; recommendation: GroupAdvice | null;
};
export type Review = {
  needs_decision: IssueGroup[]; for_information: IssueGroup[]; waiting_records: number;
  changes: { text: string; count: number }[]; summary: { total: number; clean: number; review: number };
  health: { ready: number; with_note: number; waiting: number; left_out: number; total: number };
  /** checked with an earlier version of our rules: offer to process the file again */
  older_rules?: boolean;
  decisions: { total: number; decided: number };
};
export type AiNote = {
  suggestion: string | null; action: string | null; value: string | null; confidence: "high" | "medium" | "low";
  reason: string; applied: boolean; why_not: string | null;
};
export type ValueItem = {
  fingerprint: string; value: string; records: number; reference: string | null; row: number;
  /** one value standing for several contacts (file processed with older rules): a name can't be typed for it */
  shared?: boolean;
  decision: { action: string; label: string; value: string | null; source: "person" | "rule" | "ai"; reason: string | null } | null;
  context: Context | null; recommendation: Advice | null; previews: Record<string, string>;
  ai_note: AiNote | null;
};
export type AiGroup = {
  code: string; title: string; severity: string; by_rules: Record<string, number>; by_ai: Record<string, number>; left: number;
  ai_examples: { value: string; fingerprint: string; choice: string; reason: string }[];
  left_examples: { value: string; fingerprint: string; suggestion: string | null; reason: string; why_not: string | null }[];
};
export type AiOverview = {
  id: number; status: "queued" | "running" | "done" | "failed"; error: string | null; model: string; total: number; done: number;
  started_at: string; finished_at: string | null; by_rules: number; by_ai: number; left_by_ai: number;
  still_waiting: { need_decision: number; worth_checking: number }; ai_undone: boolean; rules_undone: boolean;
  cost_usd: number | null; groups: AiGroup[];
};
export type AiStatus = {
  available: boolean; model: string; latest: AiOverview | null;
  eligible: { values: number; records: number; need_decision: number; worth_checking: number; new_values: number };
};
export type ValuesPage = {
  items: ValueItem[]; total: number; page: number; page_size: number; options: Option[]; title: string;
  description: string; consequence: string; field_kind: "name" | "date" | "email" | "phone" | "postcode" | "role" | null;
};
export type LeftOut = {
  left_out: { row: number; reference: string; name: string; reason: string; code: string; fingerprint: string }[];
  waiting: { row: number; reference: string; name: string; reason: string; code: string; fingerprint: string }[];
  counts: { left_out: number; waiting: number };
};
export type Results = {
  export: null | {
    id: number; status: string; error: string | null; batch_id: string;
    counts: null | { rows_in: number; imported: number; not_imported: number; waiting_for_review: number; left_out_by_choice: number; failed_preflight: number };
    files: { name: string; rows: number | null; bytes: number; kind: string }[];
    changes: { text: string; count: number }[]; reasons: { text: string; count: number }[];
  };
};
