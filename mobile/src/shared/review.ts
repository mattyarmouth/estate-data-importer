// GENERATED from shared/review.ts by scripts/sync-shared.mjs – edit the original, then run: node scripts/sync-shared.mjs
/** How one item in the review is presented: shared so the website and the phone app recommend the same thing. */
import type { FieldKind, Option, ValueItem } from "./api-types";
import { isEdit } from "./format";

export const FIELD_LABEL: Record<FieldKind, string> = {
  name: "Name in the file", date: "Date in the file", email: "Email in the file", phone: "Phone in the file",
  postcode: "Postcode in the file", role: "Contact type in the file",
};

export function itemHeader(item: ValueItem, kind: FieldKind | null | undefined) {
  return kind ? FIELD_LABEL[kind] : item.context?.other ? "Shared with another contact" : "In the file";
}

/**
 * Our rules' recommendation and the AI's note merged into one suggestion:
 * - `primary` is the choice to put first (rules win; the AI's own choice only when the rules have none);
 * - `agree` means the AI says the same as the rules, so it's shown as support rather than a second opinion;
 * - a typed value is never offered for one value shared by several contacts (it would go to all of them).
 */
export function suggestion(item: ValueItem, options: Option[]) {
  const editOpt = item.shared ? undefined : options.find((o) => isEdit(o.id));
  const choices = options.filter((o) => !isEdit(o.id));
  const d = item.decision;
  const rec = d ? null : item.recommendation;
  const recIsEdit = !!rec && isEdit(rec.action);
  const recValue = rec && recIsEdit ? rec.value : null;
  const ai = d ? null : item.ai_note;
  const aiActs = !!ai?.action && (!isEdit(ai.action) || (!!ai.value && !item.shared));
  const agree = !!rec && !!ai && aiActs && ai.action === rec.action && (ai.value ?? null) === (recValue ?? null);
  const aiOwn = aiActs && !agree;
  const primary = rec ? rec.action : ai && aiActs ? ai.action : null;
  const aiCaveat = ai?.why_not ? ai.why_not.replace(/\.$/, "") : null;
  /** we recommend typing the value in, and have nothing to suggest */
  const editFirst = recIsEdit && !recValue;
  const sorted = [...choices].sort((a, b) => Number(b.id === primary) - Number(a.id === primary));
  const labelOf = (id: string) => options.find((o) => o.id === id)?.label ?? id;
  return { editOpt, choices, sorted, labelOf, rec, recIsEdit, recValue, ai, aiActs, agree, aiOwn, primary, aiCaveat, editFirst };
}
