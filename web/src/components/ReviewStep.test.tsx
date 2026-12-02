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
    options: [{ id: "exclude", label: "Leave out", recommended: true }, { id: "edit", label: "Type the correct name", recommended: false }],
    decided: {}, needs_decision: true,
  }],
};

const mapping = { columns: [{ name: "Fullname", filled: 98 }], targets: [{ id: "full_name", label: "Full name (all in one)" }], mapping: { Fullname: "full_name" }, rows: 100 };

function setup(fetchImpl: (url: string, init?: RequestInit) => any) {
  globalThis.fetch = vi.fn(async (url: any, init?: any) => {
    const body = String(url).endsWith("/mapping") ? mapping : fetchImpl(String(url), init);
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

test("bulk decision asks for confirmation when the server requires it", async () => {
  const calls: any[] = [];
  setup((url, init) => {
    if (url.endsWith("/decisions")) {
      const body = JSON.parse(init!.body as string);
      calls.push(body);
      if (!body.confirm) return new Response(JSON.stringify({ detail: { needs_confirmation: true, records: 900, message: "This will change 900 records. Are you sure?" } }), { status: 409, headers: { "content-type": "application/json" } });
      return { group_id: "g", records: 900 };
    }
    return url.endsWith("/issues") ? review : [];
  });
  await userEvent.click(await screen.findByRole("button", { name: "Leave out – all" }));
  expect(await screen.findByText("This will change 900 records. Are you sure?")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Yes, apply it" }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]).toMatchObject({ code: "NAME_JUNK", action: "exclude", all_undecided: true, confirm: true });
});

test("creating files with decisions outstanding warns first", async () => {
  setup((url) => (url.endsWith("/issues") ? review : []));
  await userEvent.click(await screen.findByRole("button", { name: "Create import files" }));
  expect(screen.getByRole("dialog", { name: "Some contacts still need a decision" })).toBeInTheDocument();
});
