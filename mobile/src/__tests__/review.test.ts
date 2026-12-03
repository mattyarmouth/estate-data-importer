import { suggestion, itemHeader } from "../shared/review";
import type { AiNote, Option, ValueItem } from "../lib/api";

const options: Option[] = [
  { id: "exclude", label: "Leave out", default: false },
  { id: "keep", label: "Keep as it is", default: false },
  { id: "edit", label: "Type the correct name", default: false },
];
const note = (o: Partial<AiNote>): AiNote =>
  ({ suggestion: null, action: null, value: null, confidence: "high", reason: "", applied: false, why_not: null, ...o });
const item = (o: Partial<ValueItem> = {}): ValueItem => ({
  fingerprint: "f", value: "TBC", records: 1, reference: null, row: 1, decision: null, context: null, previews: {},
  recommendation: null, ai_note: null, ...o,
});

test("our rules' recommendation goes first", () => {
  const s = suggestion(item({ recommendation: { action: "keep", label: "Keep", reason: "", value: null, apply_ready: true } }), options);
  expect(s.primary).toBe("keep");
  expect(s.sorted.map((o) => o.id)).toEqual(["keep", "exclude"]);
  expect(s.editOpt?.id).toBe("edit");
});

test("the AI agreeing with the rules is support, not a second opinion", () => {
  const s = suggestion(item({
    recommendation: { action: "edit", label: "Type", reason: "", value: "Jo Bloggs", apply_ready: true },
    ai_note: note({ action: "edit", value: "Jo Bloggs" }),
  }), options);
  expect(s.agree).toBe(true);
  expect(s.aiOwn).toBe(false);
  expect(s.editFirst).toBe(false);
});

test("with no rule, the AI's own choice goes first; a recommendation to type with nothing to suggest opens the box", () => {
  expect(suggestion(item({ ai_note: note({ action: "exclude" }) }), options).primary).toBe("exclude");
  const s = suggestion(item({ recommendation: { action: "edit", label: "Type", reason: "", value: null, apply_ready: false } }), options);
  expect(s.editFirst).toBe(true);
});

test("a value shared by several contacts is never offered a typed name, from us or the AI", () => {
  const s = suggestion(item({ shared: true, records: 3, ai_note: note({ action: "edit", value: "Jo Bloggs", why_not: "Not sure." }) }), options);
  expect(s.editOpt).toBeUndefined();
  expect(s.aiActs).toBe(false);
  expect(s.aiCaveat).toBe("Not sure");
});

test("once decided, nothing is recommended any more", () => {
  const s = suggestion(item({
    decision: { action: "exclude", label: "Leave out", value: null, source: "person", reason: null },
    recommendation: { action: "keep", label: "Keep", reason: "", value: null, apply_ready: true },
  }), options);
  expect(s.rec).toBeNull();
  expect(s.primary).toBeNull();
});

test("the header names the field, or says when a value is shared with another contact", () => {
  expect(itemHeader(item(), "date")).toBe("Date in the file");
  expect(itemHeader(item(), null)).toBe("In the file");
});
