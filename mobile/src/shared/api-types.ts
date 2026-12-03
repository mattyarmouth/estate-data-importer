// GENERATED from shared/api-types.ts by scripts/sync-shared.mjs – edit the original, then run: node scripts/sync-shared.mjs
/**
 * What the server sends back, for the website and the phone app alike.
 *
 * Checked against real responses: backend/tests/test_contract.py records them into shared/contract/responses.json,
 * and scripts/sync-shared.mjs turns that into a file both apps type-check, so a field added, renamed or removed on
 * the server fails the build until these types say the same.
 */

/** checking → mapping → questions → processing → review → exporting → done; or failed */
export type FileStatus = "checking" | "mapping" | "questions" | "processing" | "review" | "exporting" | "done" | "failed";
export type RunStatus = "queued" | "processing" | "review" | "failed";
export type ExportStatus = "queued" | "running" | "done" | "failed";
/** a project's overall state: green all done, amber something needs you, red a file failed, grey nothing yet / busy */
export type Light = "green" | "amber" | "red" | "grey";
export type RunInfo = {
  id: number; status: RunStatus; progress_done: number; progress_total: number; error: string | null; waiting: number | null;
  summary: { total: number; clean: number; review: number } | null;
};
/** GET /runs/{id}: progress of one processing run */
export type Run = { id: number; file_id: number; status: RunStatus; progress_done: number; progress_total: number; error: string | null };
export type FileInfo = {
  id: number; name: string; status: FileStatus; error: string | null; rows: number | null; progress_done: number;
  size_bytes: number; created_at: string; warnings: string[]; recipe_name: string | null; project_id: number;
  project_name?: string; run: RunInfo | null; export: { id: number; status: ExportStatus; error: string | null } | null;
};
export type Project = {
  id: number; name: string; source_system: string | null; files: FileInfo[]; completed: boolean;
  completed_at: string | null; deletes_on: string | null; files_deleted_at: string | null; retention_days: number;
};
export type ProjectSummary = { id: number; name: string; source_system: string | null; files: number; files_done: number; contacts: number; light: Light; created_at: string; completed: boolean };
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
export type LeftOutRow = { row: number; reference: string; name: string; reason: string; code: string; fingerprint: string; state: "left_out" | "waiting" };
export type LeftOut = {
  left_out: LeftOutRow[];
  waiting: LeftOutRow[];
  counts: { left_out: number; waiting: number };
};
export type Results = {
  export: null | {
    id: number; status: ExportStatus; error: string | null; batch_id: string;
    counts: null | { rows_in: number; imported: number; not_imported: number; waiting_for_review: number; left_out_by_choice: number; failed_preflight: number };
    files: { name: string; rows: number | null; bytes: number; kind: "import" | "not_imported" | "summary"; sha256: string }[];
    changes: { text: string; count: number }[]; reasons: { text: string; count: number }[];
  };
};
export type MappingData = {
  columns: { name: string; samples: string[]; filled: number }[];
  targets: { id: string; label: string; multi: boolean }[];
  mapping: Record<string, string>;
  recipe: { name: string; source: string; version: number } | null;
  rows: number;
  preview: { headers: string[]; rows: string[][] };
  warnings: string[];
};
export type Question = { id: string; text: string; options: { id: string; label: string }[]; default: string; note: string | null };
export type QuestionsData = { auto: string[]; questions: Question[]; answers: Record<string, string>; recipe_name: string | null };
export type Hit = { row: number; reference: string; name: string; status: string; run_id: number; file: string };
export type RecordDetail = {
  file: string; row: number; line: number; reference: string; status: string; outcome: string;
  original: Record<string, string>; final: Record<string, string>;
  changes: { text: string; from: string | null; to: string | null }[];
  issues: { text: string; value: string; decision: string | null; needs_decision: boolean }[];
};

export type RecentGroup = { group_id: string; title: string; choice: string; records: number; source: string; at: string };
export type PhoneApp = { android: null | { version?: string; built_at: string; size: number; sha256?: string } };
export type Me = { id: number; email: string; role: string };
/** One place this account is signed in: a phone (30 days from last use) or a browser (8 hours). */
export type Device = {
  id: number; kind: "phone" | "browser"; name: string; signed_in_at: string; last_used_at: string; expires_at: string;
  /** the device making this request */
  current: boolean;
};
export type FieldKind = NonNullable<ValuesPage["field_kind"]>;

// ---- replies to actions
export type LoginReply = { ok: true; token?: string };
export type Created = { id: number };
export type DecisionReply = { message: string; group_id: string | null; records: number };
export type OkReply = { ok: true };
