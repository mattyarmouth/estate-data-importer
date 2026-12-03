import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ReviewStep from "./ReviewStep";

const review = {
  waiting_records: 4, summary: { total: 100, clean: 96, review: 4 }, changes: [{ text: "Couples were split into two people", count: 12 }],
  for_information: [],
  health: { ready: 90, with_note: 6, waiting: 4, left_out: 0, total: 100 },
  decisions: { total: 4, decided: 0 },
  needs_decision: [{
    code: "NAME_JUNK", title: "4 names don't look like real names", description: "Things like 'Occupier'.", records: 4,
    undecided_records: 4, distinct_values: 4, examples: [{ value: "Occupier", reference: "C1", count: 1 }],
    options: [{ id: "exclude", label: "Leave out", default: false }, { id: "edit", label: "Type the correct name", default: false }],
    decided: {}, needs_decision: true, severity: "blocker",
    consequence: "If you do nothing: these contacts won't be imported.",
    recommendation: { applicable_records: 4, single: true, action: "exclude", label: "Leave out", reason: "No name and no contact details.", breakdown: [{ label: "Leave out", records: 4 }] },
  }],
};

const ctx = { name: "Occupier", read_as: "", reference: "C1", row: 5, line: 6, phones: ["07700900111"], emails: [], address: "1 High St, Bath", role: "tenant", created: null, notes: null };
const values = {
  items: [{ fingerprint: "fp1", value: "Occupier", records: 1, reference: "C1", row: 5, decision: null, context: ctx,
    recommendation: { action: "exclude", label: "Leave out", reason: "No name and no contact details.", value: null, apply_ready: true }, previews: {} }],
  total: 4, page: 1, page_size: 3, options: review.needs_decision[0].options, title: "t", description: "d", consequence: "c", field_kind: "name",
};
const leftout = { left_out: [], waiting: [], counts: { left_out: 0, waiting: 4 } };
let aiStatus: any = { available: false, model: "claude-sonnet-5-5", eligible: { values: 4, records: 4, need_decision: 4, worth_checking: 0, new_values: 4 }, latest: null };
const mapping = { columns: [{ name: "Fullname", filled: 98 }], targets: [{ id: "full_name", label: "Full name (all in one)" }], mapping: { Fullname: "full_name" }, rows: 100 };

function setup(fetchImpl: (url: string, init?: RequestInit) => any) {
  globalThis.fetch = vi.fn(async (url: any, init?: any) => {
    const u = String(url);
    const body = u.endsWith("/mapping") ? mapping : u.includes("/issues/NAME_JUNK") ? values : u.endsWith("/left-out") ? leftout
      : u.endsWith("/ai") && (!init || init.method !== "POST") ? aiStatus : fetchImpl(u, init);
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as any;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><ReviewStep runId={1} fileId={1} onExportStarted={() => {}} /></QueryClientProvider>);
}

test("shows plain-English cards and never the internal code", async () => {
  setup((url) => (url.endsWith("/issues") ? review : []));
  expect(await screen.findByText("4 names don't look like real names")).toBeInTheDocument();
  expect(screen.queryByText(/NAME_JUNK/)).not.toBeInTheDocument();
  expect(screen.getByText("Couples were split into two people")).toBeInTheDocument();
});

test("charts: health split, decision meter and column completeness are readable without colour", async () => {
  setup((url) => (url.endsWith("/issues") ? review : []));
  expect(await screen.findByRole("list", { name: "Where every contact stands" })).toBeInTheDocument();
  expect(screen.getByLabelText("Waiting for you: 4 (4%)")).toBeInTheDocument();
  expect(screen.getByRole("meter", { name: "Decisions made" })).toHaveAttribute("aria-valuenow", "0");
  expect(await screen.findByLabelText("Fullname: 98% filled in (98 of 100)")).toBeInTheDocument();
});

test("shows the contact, our recommendation and what happens if you do nothing", async () => {
  setup((url) => (url.endsWith("/issues") ? review : []));
  expect(await screen.findByText("1 High St, Bath", { exact: false })).toBeInTheDocument();
  expect(screen.getByText("If you do nothing: these contacts won't be imported.")).toBeInTheDocument();
  expect(screen.getAllByText(/No name and no contact details/).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Apply recommendation (4)" })).toBeInTheDocument();
});

test("bulk decision asks for confirmation when the server requires it", async () => {
  const calls: any[] = [];
  setup((url, init) => {
    if (url.endsWith("/decisions")) {
      const body = JSON.parse(init!.body as string);
      calls.push(body);
      if (!body.confirm) return new Response(JSON.stringify({ detail: { needs_confirmation: true, records: 900, message: "This will change 900 records. Are you sure?" } }), { status: 409, headers: { "content-type": "application/json" } });
      return { group_id: "g", records: 900, message: "900 contacts will be left out." };
    }
    return url.endsWith("/issues") ? review : [];
  });
  await userEvent.click(await screen.findByRole("button", { name: "Leave out – all" }));
  expect(await screen.findByText("This will change 900 records. Are you sure?")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Yes, apply it" }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]).toMatchObject({ code: "NAME_JUNK", action: "exclude", all_undecided: true, confirm: true });
  // a toast confirms it, with Undo
  expect(await screen.findByText("900 contacts will be left out.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
});

test("creating files with decisions outstanding warns first", async () => {
  setup((url) => (url.endsWith("/issues") ? review : []));
  await userEvent.click(await screen.findByRole("button", { name: "Create import files" }));
  expect(screen.getByRole("dialog", { name: "Some contacts still need a decision" })).toBeInTheDocument();
});


test("AI sorting: explains what it will do and what is sent, then shows an overview of what it did", async () => {
  aiStatus = { available: true, model: "claude-sonnet-5-5", eligible: { values: 4, records: 4, need_decision: 4, worth_checking: 0, new_values: 4 }, latest: null };
  setup(() => review);
  expect(await screen.findByRole("button", { name: "Sort 4 contacts for me" })).toBeInTheDocument();
  expect(screen.getByText(/4 contacts need your decision/)).toBeInTheDocument();
  expect(screen.getByText(/Phone numbers are shortened to their last 3 digits; notes and card numbers are never sent/)).toBeInTheDocument();
  // the rules-only card is folded into the AI pass when AI is available
  expect(screen.queryByRole("button", { name: /Apply all our recommendations/ })).not.toBeInTheDocument();
  aiStatus = { ...aiStatus, eligible: { values: 0, records: 0, need_decision: 0, worth_checking: 0, new_values: 0 }, latest: {
    id: 1, status: "done", error: null, model: "claude-sonnet-5-5", total: 3, done: 3, started_at: "2026-12-03T00:00:00Z",
    finished_at: "2026-12-03T00:01:05Z", by_rules: 2, by_ai: 1, left_by_ai: 1,
    still_waiting: { need_decision: 1, worth_checking: 0 }, ai_undone: false, rules_undone: false, cost_usd: 0.04,
    groups: [{ code: "NAME_JUNK", title: "Not a real name", severity: "blocker", by_rules: { "Leave out": 2 }, by_ai: { "Type the correct name": 1 },
      left: 1, ai_examples: [{ value: "TBC", fingerprint: "a", choice: "Type the correct name: Rebecca Baker", reason: "The email shows the name." }],
      left_examples: [{ value: "Occupier", fingerprint: "b", suggestion: null, reason: "No evidence of a name.", why_not: "It wasn't sure." }] }] } };
  await userEvent.click(screen.getByRole("button", { name: "Sort 4 contacts for me" }));
  expect(await screen.findByRole("heading", { name: "What was sorted for you" })).toBeInTheDocument();
  expect(screen.getByText(/cost about \$0\.04/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Not a real name/ }));
  expect(screen.getByText("The email shows the name.")).toBeInTheDocument();
  expect(screen.getByText(/No evidence of a name/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Undo the AI's decisions" })).toBeInTheDocument();
  aiStatus = { available: false, model: "claude-sonnet-5-5", eligible: { values: 4, records: 4, need_decision: 4, worth_checking: 0, new_values: 4 }, latest: null };
});
