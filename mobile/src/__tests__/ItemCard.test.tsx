import { render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ItemCard } from "../components/review/ItemCard";
import { ReviewProvider } from "../components/review/ReviewContext";
import type { ValueItem } from "../lib/api";

jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));

const options = [{ id: "exclude", label: "Leave out", default: false }, { id: "edit", label: "Type the correct name", default: false }];
const ctx = { name: "TBC", read_as: "", reference: "C-0015616", row: 363, line: 364, phones: ["07700900111"],
  emails: ["fatima.gibson@example.com"], address: "1 High St, Bath", role: "landlord", created: "2019-05-17", notes: null };
const base: ValueItem = {
  fingerprint: "fp1", value: "TBC", records: 1, reference: "C-0015616", row: 363, decision: null, context: ctx, previews: {},
  recommendation: { action: "edit", label: "Type the correct name", reason: "Their email address gives the name.", value: "Fatima Gibson", apply_ready: true },
  ai_note: null,
};

async function show(item: ValueItem) {
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewProvider runId={1}><ItemCard item={item} options={options} code="NAME_JUNK" kind="name" /></ReviewProvider>
    </QueryClientProvider>,
  );
}
const buttons = () => screen.getAllByRole("button").map((b) => b.props.accessibilityLabel as string);

test("the contact's details are labelled", async () => {
  await show(base);
  expect(screen.getByText("Name in the file")).toBeTruthy();
  expect(screen.getByLabelText("Phone: 07700900111")).toBeTruthy();
  expect(screen.getByLabelText("Type: Landlord")).toBeTruthy();
  expect(screen.getByLabelText("Added: 17/05/2019")).toBeTruthy();
});

test("when the AI agrees there is one suggestion and one button for it", async () => {
  await show({ ...base, ai_note: { suggestion: "Type the correct name: Fatima Gibson", action: "edit", value: "Fatima Gibson", confidence: "medium",
    reason: "The email shows the name.", applied: false, why_not: "It wasn't sure enough to decide on its own." } });
  expect(screen.getByText(/AI agrees/)).toBeTruthy();
  expect(buttons().filter((b) => b.includes("Fatima Gibson"))).toHaveLength(1);
  expect(buttons()[0]).toBe("Use “Fatima Gibson”");
});

test("when the AI suggests something else its pick is labelled, not repeated", async () => {
  await show({ ...base, recommendation: { ...base.recommendation!, value: null },
    ai_note: { suggestion: "Leave out", action: "exclude", value: null, confidence: "medium", reason: "Not enough to go on.", applied: false, why_not: null } });
  expect(screen.getByText(/AI suggests instead: Leave out/)).toBeTruthy();
  expect(buttons()).toEqual(["Type the correct name", "Leave out, ✦ AI's suggestion"]);
});

test("a possible duplicate marks what the two contacts share", async () => {
  await show({ ...base, recommendation: null, context: { ...ctx, other: { ...ctx, name: "Mr F Gibson", reference: "C-1", row: 9, address: "2 Low St" } } });
  expect(screen.getByLabelText(/^Phone: .*Same$/)).toBeTruthy();
  expect(screen.queryByLabelText(/^Address: .*Same$/)).toBeNull();
});

test("a value shared by several contacts offers no typed name and says why", async () => {
  await show({ ...base, records: 3, shared: true, recommendation: null,
    ai_note: { suggestion: "Type the correct name: Fatima Gibson", action: "edit", value: "Fatima Gibson", confidence: "medium",
      reason: "The email shows the name.", applied: false, why_not: null } });
  expect(buttons()).toEqual(["Leave out"]);
  expect(screen.getByText(/so a name can't be typed here/)).toBeTruthy();
});
