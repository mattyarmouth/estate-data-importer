import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import type { Context, Option, ValueItem, ValuesPage } from "@/lib/api";
import { cap, isEdit, n, parseUkDate, ukDate } from "@/lib/format";
import { Button, C, Checkbox, Select, T, MONO } from "../ui";
import { useReview } from "./ReviewContext";

const FIELD_LABEL: Record<string, string> = {
  name: "Name in the file", date: "Date in the file", email: "Email in the file", phone: "Phone in the file",
  postcode: "Postcode in the file", role: "Contact type in the file",
};
const ROLES = [["tenant", "Tenant"], ["landlord", "Landlord"], ["applicant", "Applicant"], ["buyer", "Buyer"],
  ["vendor", "Vendor"], ["guarantor", "Guarantor"], ["contractor", "Contractor"]].map(([id, label]) => ({ id, label }));

type Person = Context | Omit<Context, "other">;
type Field = { label: string; value: string | null };

function fields(c: Person): Field[] {
  return [
    { label: "Phone", value: c.phones.join(", ") || null },
    { label: "Email", value: c.emails.join(", ") || null },
    { label: "Address", value: c.address || null },
    { label: "Type", value: c.role ? cap(c.role) : null },
    { label: "Added", value: ukDate(c.created) },
  ];
}

/** Who the contact is, as labelled lines: everything a reviewer needs to recognise them. */
export function ContactDetails({ c, showName = true }: { c: Person; showName?: boolean }) {
  const rows: Field[] = [...fields(c), ...(c.notes ? [{ label: "Notes", value: c.notes }] : [])];
  return (
    <View style={{ gap: 6 }}>
      {showName && <Text style={[T.h3, { fontSize: 17 }]}>{c.name || "No name"}</Text>}
      {c.read_as && c.read_as !== c.name && <Text style={T.body}>We'd import it as <Text style={T.strong}>{c.read_as}</Text></Text>}
      {showName && <Text style={T.tiny}>Ref {c.reference ?? "–"} · row {n(c.row)}</Text>}
      <View style={{ gap: 6, marginTop: 2 }}>
        {rows.map((f) => (
          <View key={f.label} style={s.field} accessible accessibilityLabel={`${f.label}: ${f.value ?? "none"}`}>
            <Text style={s.fieldLabel}>{f.label}</Text>
            <Text style={[s.fieldValue, !f.value && s.none]} numberOfLines={f.label === "Notes" ? 3 : undefined}>{f.value ?? "None"}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A possible duplicate: the two contacts one above the other, field by field, with what they share marked. */
function Comparison({ a, b }: { a: Person; b: Person }) {
  const mine: Field[] = [{ label: "Name", value: a.name || null }, { label: "Ref", value: a.reference }, ...fields(a)];
  const theirs = [b.name || null, b.reference, ...fields(b).map((f) => f.value)];
  return (
    <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, overflow: "hidden" }}>
      <View style={[s.cmpRow, { backgroundColor: C.lineSoft }]}>
        <Text style={[s.cmpLabel, T.tiny]} />
        <Text style={[s.cmpCell, T.tiny, T.strong]}>This contact · row {n(a.row)}</Text>
        <Text style={[s.cmpCell, T.tiny, T.strong]}>Matches this contact · row {n(b.row)}</Text>
      </View>
      {mine.map((r, i) => {
        const same = !!r.value && !!theirs[i] && r.value.toLowerCase() === theirs[i]!.toLowerCase();
        return (
          <View key={r.label} style={[s.cmpRow, same && { backgroundColor: "#ecfdf5" }]} accessible
            accessibilityLabel={`${r.label}: this contact ${r.value ?? "none"}, matching contact ${theirs[i] ?? "none"}${same ? ". Same" : ""}`}>
            <View style={s.cmpLabel}>
              <Text style={T.tiny}>{r.label}</Text>
              {same && <Text style={{ fontSize: 11, fontWeight: "700", color: C.greenText }}>✓ Same</Text>}
            </View>
            <Text style={[s.cmpCell, !r.value && s.none]}>{r.value ?? "None"}</Text>
            <Text style={[s.cmpCell, !theirs[i] && s.none]}>{theirs[i] ?? "None"}</Text>
          </View>
        );
      })}
    </View>
  );
}

function ValueEditor({ kind, initial, label, onSave, onCancel }: {
  kind: ValuesPage["field_kind"]; initial: string; label: string; onSave: (v: string) => Promise<string | null>; onCancel: () => void;
}) {
  const [value, setValue] = useState(kind === "date" ? ukDate(initial) ?? initial : initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    let v = value.trim();
    if (kind === "date") {
      const iso = parseUkDate(v);
      if (!iso) { setError("Type the date as day/month/year, for example 17/05/2019."); return; }
      v = iso;
    }
    setBusy(true); setError(null);
    setError(await onSave(v));
    setBusy(false);
  };
  return (
    <View style={{ backgroundColor: C.lineSoft, borderRadius: 10, padding: 12, gap: 8 }}>
      <Text style={[T.small, T.strong]}>{kind === "name" ? "Correct name" : label}</Text>
      {kind === "role" ? (
        <Select label="Contact type" value={value} options={ROLES} onChange={setValue} />
      ) : (
        <TextInput value={value} onChangeText={setValue} autoFocus accessibilityLabel={kind === "name" ? "Correct name" : label}
          autoCapitalize={kind === "name" ? "words" : kind === "postcode" ? "characters" : "none"} autoCorrect={false}
          keyboardType={kind === "email" ? "email-address" : kind === "phone" ? "phone-pad" : kind === "date" ? "numbers-and-punctuation" : "default"}
          placeholder={kind === "name" ? "e.g. Mr John Smith or Mr & Mrs Smith" : kind === "phone" ? "e.g. 07700 900123" : kind === "postcode" ? "e.g. SW1A 1AA" : kind === "date" ? "dd/mm/yyyy" : ""}
          placeholderTextColor="#94a3b8" onSubmitEditing={save} returnKeyType="done"
          style={{ minHeight: 46, borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 12, fontSize: 16, backgroundColor: "#fff", color: C.text }} />
      )}
      {error && <Text style={{ color: C.redText, fontSize: 13 }} accessibilityRole="alert">{error}</Text>}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button title="Save" onPress={save} disabled={!value.trim() || busy} style={{ flex: 1 }} />
        <Button title="Cancel" variant="ghost" onPress={onCancel} />
      </View>
    </View>
  );
}

/** One contact to review: the value in question, who the contact is, one clear suggestion (ours, the AI's,
 *  or both when they agree) and every choice with a preview of what it does. */
export function ItemCard({ item, options, code, kind, selectable, selected, onSelect }: {
  item: ValueItem; options: Option[]; code: string; kind: ValuesPage["field_kind"];
  selectable?: boolean; selected?: boolean; onSelect?: (v: boolean) => void;
}) {
  const { decide, bringBack } = useReview();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const show = (v: string | null) => (kind === "date" ? ukDate(v) : v);
  // A value standing for several contacts can't be given a typed name (it would go to all of them).
  const editOpt = item.shared ? undefined : options.find((o) => isEdit(o.id));
  const choices = options.filter((o) => !isEdit(o.id));
  const labelOf = (id: string) => options.find((o) => o.id === id)?.label ?? id;
  const act = async (action: string, value?: string) => {
    setBusy(true); setError(null);
    const r = await decide({ code, action, fingerprints: [item.fingerprint], value });
    setBusy(false);
    if (!r.ok) { setError(r.error); return r.error; }
    setEditing(false);
    return null;
  };

  const d = item.decision;
  const rec = d ? null : item.recommendation;
  const recIsEdit = !!rec && isEdit(rec.action);
  const recValue = recIsEdit ? rec!.value : null;
  const ai = d ? null : item.ai_note;
  const aiActs = !!ai?.action && (!isEdit(ai.action) || (!!ai.value && !item.shared));
  const agree = !!rec && aiActs && ai!.action === rec.action && (ai!.value ?? null) === (recValue ?? null);
  const aiOwn = aiActs && !agree;
  const primary = rec ? rec.action : aiActs ? ai!.action : null;
  const aiCaveat = ai?.why_not ? ai.why_not.replace(/\.$/, "") : null;
  const ctx = item.context;
  const header = kind ? FIELD_LABEL[kind] : ctx?.other ? "Shared with another contact" : "In the file";
  const nameIsValue = kind === "name";
  const editFirst = recIsEdit && !recValue;
  const editButton = editOpt && (
    <Button key="edit" title={editOpt.label} variant={editFirst ? "primary" : "ghost"} onPress={() => setEditing(!editing)} full={editFirst} />
  );
  const sorted = [...choices].sort((a, b) => Number(b.id === primary) - Number(a.id === primary));

  return (
    <View style={[s.card, d && { borderColor: C.greenLine }]}>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
        {selectable && <Checkbox label={`Select ${item.value || "this item"}`} checked={!!selected} onChange={(v) => onSelect?.(v)} hideLabel />}
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={T.label}>{header}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Text style={s.value} selectable>{item.value === "" ? "(blank)" : item.value}</Text>
            {item.records > 1 && <Text style={T.tiny}>same value on {n(item.records)} contacts</Text>}
          </View>
          {nameIsValue && ctx && !ctx.other && <Text style={T.tiny}>Ref {ctx.reference ?? "–"} · row {n(ctx.row)}</Text>}
        </View>
      </View>
      {d && (
        <View style={s.decided}>
          <Text style={{ color: C.greenText, fontWeight: "600", fontSize: 13 }}>
            ✓ {d.source === "ai" ? "Decided by AI" : d.source === "rule" ? "Decided by our rules" : "Decided"}: {d.label}{d.value ? `: ${show(d.value)}` : ""}
          </Text>
        </View>
      )}

      {ctx && (ctx.other ? (
        <View style={{ gap: 6 }}>
          {ctx.read_as && ctx.read_as !== ctx.name && <Text style={T.body}>We'd import it as <Text style={T.strong}>{ctx.read_as}</Text></Text>}
          <Comparison a={ctx} b={ctx.other} />
        </View>
      ) : (
        <View style={{ borderTopWidth: 1, borderTopColor: C.lineSoft, paddingTop: 10 }}><ContactDetails c={ctx} showName={!nameIsValue} /></View>
      ))}

      {item.shared && !d && (
        <View style={[s.note, { backgroundColor: C.amberSoft, borderColor: C.amberLine }]}>
          <Text style={[T.small, { color: C.amberText }]}>
            This value is on {n(item.records)} contacts, so a name can't be typed here – it would be given to all of them.
            Process the file again (button at the top of the review) to decide each contact separately.
          </Text>
        </View>
      )}

      {d?.reason && d.source !== "person" && (
        <View style={[s.note, d.source === "ai" ? { backgroundColor: C.violet, borderColor: C.violetLine } : { backgroundColor: C.green, borderColor: C.greenLine }]}>
          <Text style={T.small}><Text style={T.strong}>{d.source === "ai" ? "Why the AI chose this: " : "Why: "}</Text>{d.reason}</Text>
        </View>
      )}

      {!d && (rec || ai) && (
        <View style={[s.note, { backgroundColor: C.sky, borderColor: C.skyLine, gap: 6 }]}>
          {rec && (
            <Text style={[T.small, { color: C.skyText }]}>
              <Text style={{ fontWeight: "700" }}>Suggested: {rec.label}{recValue ? ` → ${show(recValue)}` : ""}. </Text>
              <Text style={{ color: C.body }}>{rec.reason}</Text>
              {agree && <Text style={{ color: C.violetText, fontWeight: "700" }}>  ✦ AI agrees</Text>}
            </Text>
          )}
          {ai && (!rec || !agree) && (
            <Text style={[T.small, { color: C.violetText }]}>
              <Text style={{ fontWeight: "700" }}>✦ {aiActs ? `AI suggests${rec ? " instead" : ""}: ${labelOf(ai.action!)}${isEdit(ai.action) && ai.value ? ` → ${show(ai.value)}` : ""}.` : "The AI left this for you."} </Text>
              <Text style={{ color: C.body }}>{ai.reason}</Text>
              {aiCaveat ? `\n${aiCaveat}.` : ""}
            </Text>
          )}
          {agree && ai!.reason && ai!.reason !== rec!.reason && (
            <Text style={[T.tiny, { color: C.violetText }]}>✦ The AI's reason: {ai!.reason}{aiCaveat ? ` ${aiCaveat}.` : ""}</Text>
          )}
        </View>
      )}

      <View style={{ gap: 8 }}>
        {d ? (
          <Button title="Change this decision" variant="secondary" disabled={busy} full
            onPress={async () => { setBusy(true); const r = await bringBack(code, [item.fingerprint]); setBusy(false); if (!r.ok) setError(r.error); }} />
        ) : (
          <>
            {editFirst && editButton}
            {recIsEdit && recValue && <Button title={`Use “${show(recValue)}”`} disabled={busy} onPress={() => act(rec!.action, recValue)} full />}
            {(aiOwn || (!rec && aiActs)) && isEdit(ai!.action) && ai!.value && (
              <Button title={`Use “${show(ai!.value)}”`} sub="✦ AI's suggestion" subTone="ai" variant={rec ? "secondary" : "primary"} disabled={busy}
                onPress={() => act(ai!.action!, ai!.value!)} full />
            )}
            {sorted.map((o) => {
              const isPrimary = primary === o.id;
              const preview = item.previews[o.id];
              const aiPick = aiOwn && ai!.action === o.id && !isPrimary;
              return (
                <Button key={o.id} title={o.label} variant={isPrimary ? "primary" : "secondary"} disabled={busy} full
                  sub={[preview ? `→ ${preview}` : null, aiPick ? "✦ AI's suggestion" : null].filter(Boolean).join("\n") || null}
                  subTone={aiPick ? "ai" : undefined} onPress={() => act(o.id)} />
              );
            })}
            {!editFirst && editButton}
          </>
        )}
      </View>
      {editing && editOpt && (
        <ValueEditor kind={kind} label={editOpt.label}
          initial={recValue ?? (aiActs && isEdit(ai!.action) ? ai!.value ?? "" : kind === "name" || kind === "date" || kind === "role" ? "" : item.value)}
          onSave={(v) => act(editOpt.id, v)} onCancel={() => setEditing(false)} />
      )}
      {error && !editing && <Text style={{ color: C.redText, fontSize: 13 }} accessibilityRole="alert">{error}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: "#fff", borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 14, gap: 12 },
  value: { backgroundColor: C.amberSoft, borderWidth: 1, borderColor: C.amberLine, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4,
    fontFamily: MONO, fontSize: 15, fontWeight: "600", color: C.text, overflow: "hidden" },
  decided: { alignSelf: "flex-start", backgroundColor: C.green, borderColor: C.greenLine, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  field: { flexDirection: "row", gap: 12 },
  fieldLabel: { width: 64, fontSize: 14, color: C.faint },
  fieldValue: { flex: 1, fontSize: 14, color: C.text },
  none: { color: C.faint, fontStyle: "italic" },
  note: { borderWidth: 1, borderRadius: 10, padding: 10 },
  cmpRow: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingVertical: 6, paddingHorizontal: 8, gap: 8 },
  cmpLabel: { width: 54 },
  cmpCell: { flex: 1, fontSize: 13, color: C.text },
});
