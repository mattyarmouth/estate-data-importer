import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ItemRow } from "./ItemRow";
import { ReviewProvider } from "./ReviewContext";
import type { ValueItem } from "../../api/client";

const options = [{ id: "exclude", label: "Leave out", default: false }, { id: "edit", label: "Type the correct name", default: false }];
const ctx = { name: "TBC", read_as: "", reference: "C-0015616", row: 363, line: 364, phones: ["07700900111"],
  emails: ["fatima.gibson@example.com"], address: "1 High St, Bath", role: "landlord", created: "2019-05-17", notes: null };
const base: ValueItem = {
  fingerprint: "fp1", value: "TBC", records: 1, reference: "C-0015616", row: 363, decision: null, context: ctx, previews: {},
  recommendation: { action: "edit", label: "Type the correct name", reason: "Their email address gives the name.", value: "Fatima Gibson", apply_ready: true },
  ai_note: null,
};

function show(item: ValueItem) {
  const qc = new QueryClient();
  render(<QueryClientProvider client={qc}><ReviewProvider runId={1}><ul><ItemRow item={item} options={options} code="NAME_JUNK" kind="name" /></ul></ReviewProvider></QueryClientProvider>);
  return screen.getByRole("listitem");
}

test("each contact is a card with labelled details", () => {
  const li = show(base);
  expect(within(li).getByText("Name in the file")).toBeInTheDocument();
  expect(within(li).getByText("Ref C-0015616 · row 363")).toBeInTheDocument();
  for (const [label, value] of [["Phone", "07700900111"], ["Email", "fatima.gibson@example.com"], ["Address", "1 High St, Bath"], ["Type", "Landlord"], ["Added", "17/05/2019"]]) {
    expect(within(li).getByText(label).nextElementSibling).toHaveTextContent(value);
  }
});

test("when the AI agrees with our suggestion there is one suggestion and one button for it", () => {
  const li = show({ ...base, ai_note: { suggestion: "Type the correct name: Fatima Gibson", action: "edit", value: "Fatima Gibson", confidence: "medium",
    reason: "The email shows the name.", applied: false, why_not: "It wasn't sure enough to decide on its own." } });
  expect(within(li).getByText("AI agrees")).toBeInTheDocument();
  expect(within(li).getAllByRole("button", { name: /Fatima Gibson/ })).toHaveLength(1);
  expect(within(li).queryByText(/AI suggests/)).not.toBeInTheDocument();
});

test("when the AI suggests something else, both are labelled and its choice is marked, not repeated", () => {
  const li = show({ ...base, recommendation: { ...base.recommendation!, value: null },
    ai_note: { suggestion: "Leave out", action: "exclude", value: null, confidence: "medium", reason: "Not enough to go on.", applied: false, why_not: null } });
  expect(within(li).getByText(/AI suggests instead: Leave out/)).toBeInTheDocument();
  const buttons = within(li).getAllByRole("button");
  expect(buttons[0]).toHaveTextContent("Type the correct name");          // our suggestion comes first
  expect(within(li).getByRole("button", { name: /Leave out.*AI's suggestion/ })).toBeInTheDocument();
  expect(buttons).toHaveLength(2);
});

test("a possible duplicate is shown side by side with what they share", () => {
  const other = { ...ctx, name: "Mr Fatima Gibson", reference: "C-0000001", row: 9, address: "2 Low St" };
  const li = show({ ...base, recommendation: null, context: { ...ctx, other } });
  const table = within(li).getByRole("table");
  expect(within(table).getByRole("row", { name: /Phone.*Same/ })).toBeInTheDocument();
  expect(within(table).getByRole("row", { name: /Address/ })).not.toHaveTextContent("Same");
});
