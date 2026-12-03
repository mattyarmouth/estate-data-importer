/**
 * Every cached server answer, named in one place. Ids are always strings (screens get them from the address),
 * so a key built from a number and one built from the address can never miss each other.
 */
const id = (v: number | string) => String(v);

export const qk = {
  projects: () => ["projects"] as const,
  /** every project (prefix) */
  anyProject: () => ["project"] as const,
  project: (projectId: number | string) => ["project", id(projectId)] as const,
  /** every file (prefix) – a run's file isn't known by id where decisions are made */
  anyFile: () => ["file"] as const,
  file: (fileId: number | string) => ["file", id(fileId)] as const,
  mapping: (fileId: number | string) => ["mapping", id(fileId)] as const,
  questions: (fileId: number | string) => ["questions", id(fileId)] as const,
  results: (runId: number | string) => ["results", id(runId)] as const,
  review: (runId: number | string) => ["review", id(runId)] as const,
  ai: (runId: number | string) => ["ai", id(runId)] as const,
  groups: (runId: number | string) => ["groups", id(runId)] as const,
  /** every list of values for a run, or for one problem in it (prefix) */
  values: (runId: number | string, code?: string) => (code ? ["values", id(runId), code] as const : ["values", id(runId)] as const),
  valuesList: (runId: number | string, code: string, tab: string, search: string) => ["values", id(runId), code, tab, search] as const,
  valuesInline: (runId: number | string, code: string, waiting: number) => ["values", id(runId), code, "inline", waiting] as const,
  explain: (projectId: number | string, q: string) => ["explain", id(projectId), q] as const,
  record: (runId: number | string, row: number | string) => ["record", id(runId), id(row)] as const,
};

/** What a decision can change, for one run: refreshed after any decision there. */
export const afterDecision = (runId: number | string) =>
  [qk.review(runId), qk.values(runId), qk.ai(runId), qk.groups(runId), qk.anyFile()];
