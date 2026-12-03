import { ReactNode, useState } from "react";
import {
  ActivityIndicator, FlatList, Platform, KeyboardTypeOptions, Modal, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet,
  Text, TextInput, TextStyle, View, ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, Menlo, Consolas, monospace" });

/** The same palette as the website, so the two feel like one product. */
export const C = {
  brand: "#0f6b6b", brandDark: "#0b5858", brandLight: "#eef6f6", brandLine: "#d5eaea",
  bg: "#f8fafc", card: "#ffffff", line: "#e2e8f0", lineSoft: "#f1f5f9",
  text: "#0f172a", body: "#334155", muted: "#475569", faint: "#62748e",
  amber: "#fef3c7", amberLine: "#fcd34d", amberText: "#78350f", amberSoft: "#fffbeb",
  green: "#ecfdf5", greenLine: "#a7f3d0", greenText: "#065f46", good: "#0aac23",
  red: "#fef2f2", redLine: "#fca5a5", redText: "#991b1b",
  sky: "#f0f9ff", skyLine: "#bae6fd", skyText: "#0c4a6e",
  violet: "#f5f3ff", violetLine: "#ddd6fe", violetText: "#4c1d95",
  series: "#257de0", seriesLight: "#cce3fd", warning: "#fbb315", neutral: "#a3a3a3",
};

export const T = StyleSheet.create({
  h1: { fontSize: 24, fontWeight: "700", color: C.text },
  h2: { fontSize: 18, fontWeight: "600", color: C.text },
  h3: { fontSize: 16, fontWeight: "600", color: C.text },
  body: { fontSize: 15, lineHeight: 21, color: C.body },
  small: { fontSize: 13, lineHeight: 18, color: C.muted },
  tiny: { fontSize: 12, lineHeight: 16, color: C.muted },
  label: { fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase", color: C.faint },
  strong: { fontWeight: "600", color: C.text },
  mono: { fontFamily: MONO, fontSize: 14 },
});

/** A scrolling page with pull-to-refresh and an optional bar pinned to the bottom (within thumb reach). */
export function Screen({ children, onRefresh, refreshing = false, footer, scroll = true }: {
  children: ReactNode; onRefresh?: () => void; refreshing?: boolean; footer?: ReactNode; scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: footer ? 24 : 24 + insets.bottom, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.brand} /> : undefined}>
          {children}
        </ScrollView>
      ) : children}
      {footer && (
        <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]} accessibilityRole="toolbar">{footer}</View>
      )}
    </View>
  );
}

export function Card({ children, style, tone }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: "amber" | "green" }) {
  const border = tone === "amber" ? C.amberLine : tone === "green" ? C.greenLine : C.line;
  return <View style={[s.card, { borderColor: border }, style]}>{children}</View>;
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({ title, onPress, variant = "primary", disabled, sub, subTone, full, small, accessibilityLabel, testID, style }: {
  title: string; onPress?: () => void; variant?: Variant; disabled?: boolean; sub?: string | null;
  subTone?: "ai"; full?: boolean; small?: boolean; accessibilityLabel?: string; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  const v = VARIANTS[variant];
  return (
    <Pressable
      onPress={onPress} disabled={disabled} testID={testID}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? (sub ? `${title}, ${sub}` : title)}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        s.button, small && s.buttonSmall, v.box, full && { alignSelf: "stretch" },
        sub ? { alignItems: "flex-start" } : null,
        pressed && !disabled && v.pressed, disabled && (variant === "primary" ? s.primaryDisabled : s.disabled), style,
      ]}>
      <Text style={[s.buttonText, v.text, disabled && variant === "primary" && { color: C.muted }]}>{title}</Text>
      {sub ? (
        <Text style={[s.buttonSub, variant === "primary" ? { color: "rgba(255,255,255,0.88)" } : { color: subTone === "ai" ? C.violetText : C.muted }]}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}
const VARIANTS: Record<Variant, { box: ViewStyle; text: TextStyle; pressed: ViewStyle }> = {
  primary: { box: { backgroundColor: C.brand }, text: { color: "#fff" }, pressed: { backgroundColor: C.brandDark } },
  secondary: { box: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cbd5e1" }, text: { color: C.text }, pressed: { backgroundColor: C.lineSoft } },
  ghost: { box: { backgroundColor: "transparent" }, text: { color: C.brandDark }, pressed: { backgroundColor: C.brandLight } },
  danger: { box: { backgroundColor: "#b91c1c" }, text: { color: "#fff" }, pressed: { backgroundColor: "#991b1b" } },
};

export function Row({ children, style, wrap = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  return <View style={[{ flexDirection: "row", flexWrap: wrap ? "wrap" : "nowrap", gap: 8, alignItems: "center" }, style]}>{children}</View>;
}

export function Alert({ kind = "info", title, children }: { kind?: "info" | "warning" | "error" | "success"; title?: string; children?: ReactNode }) {
  const k = { info: [C.sky, C.skyLine, C.skyText], warning: [C.amberSoft, C.amberLine, C.amberText], error: [C.red, C.redLine, C.redText], success: [C.green, C.greenLine, C.greenText] }[kind];
  return (
    <View style={[s.alert, { backgroundColor: k[0], borderColor: k[1] }]} accessibilityRole={kind === "error" ? "alert" : "summary"}>
      {title && <Text style={[T.body, { fontWeight: "600", color: k[2], marginBottom: children ? 4 : 0 }]}>{title}</Text>}
      {typeof children === "string" ? <Text style={[T.body, { color: k[2] }]}>{children}</Text> : children}
    </View>
  );
}

export function Pill({ text, tone = "grey" }: { text: string; tone?: "grey" | "amber" | "green" | "red" | "violet" }) {
  const k = { grey: ["#f1f5f9", C.body], amber: [C.amber, C.amberText], green: [C.green, C.greenText], red: ["#fee2e2", C.redText], violet: ["#ede9fe", C.violetText] }[tone];
  return <View style={[s.pill, { backgroundColor: k[0] }]}><Text style={{ fontSize: 12, fontWeight: "600", color: k[1] }}>{text}</Text></View>;
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ padding: 24, alignItems: "center", gap: 8 }} accessibilityRole="progressbar" accessibilityLabel={label ?? "Loading"}>
      <ActivityIndicator color={C.brand} />
      {label && <Text style={T.small}>{label}</Text>}
    </View>
  );
}

export function ProgressBar({ done, total, label, color = C.series }: { done: number; total: number; label: string; color?: string }) {
  const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: total || 100, now: total ? done : 0 }}>
      <View style={s.track}><View style={[s.fill, { width: `${pct}%`, backgroundColor: color }]} /></View>
    </View>
  );
}

/** One bar split into parts, with a legend that carries the numbers (so colour is never the only cue). */
export function SplitBar({ parts, total }: { parts: { label: string; value: number; color: string }[]; total: number }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={[s.track, { height: 14, flexDirection: "row", gap: 2, backgroundColor: "transparent" }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {parts.filter((p) => p.value > 0).map((p) => (
          <View key={p.label} style={{ flex: p.value / Math.max(1, total), backgroundColor: p.color, borderRadius: 4 }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 6 }}>
        {parts.map((p) => (
          <View key={p.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessible accessibilityLabel={`${p.label}: ${p.value.toLocaleString("en-GB")}`}>
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: p.color }} />
            <Text style={T.small}>{p.label} <Text style={T.strong}>{p.value.toLocaleString("en-GB")}</Text></Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "amber" | "green" }) {
  return (
    <View style={[s.tile, tone === "amber" && { borderColor: C.amberLine }, tone === "green" && { borderColor: C.greenLine }]} accessible accessibilityLabel={`${label}: ${value}${sub ? `. ${sub}` : ""}`}>
      <Text style={T.small}>{label}</Text>
      <Text style={{ fontSize: 24, fontWeight: "700", color: C.text, marginTop: 2 }}>{value}</Text>
      {sub && <Text style={T.tiny}>{sub}</Text>}
    </View>
  );
}

export function Field({ label, value, onChangeText, secure, keyboardType, placeholder, autoCapitalize = "none", hint, onSubmit, autoFocus, testID, autoComplete }: {
  label: string; value: string; onChangeText: (v: string) => void; secure?: boolean; keyboardType?: KeyboardTypeOptions;
  placeholder?: string; autoCapitalize?: "none" | "words" | "sentences"; hint?: string; onSubmit?: () => void; autoFocus?: boolean; testID?: string;
  autoComplete?: "email" | "password" | "off" | "url";
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={[T.small, { fontWeight: "600", color: C.text }]} nativeID={`${label}-label`}>{label}</Text>
      <TextInput
        value={value} onChangeText={onChangeText} secureTextEntry={secure} keyboardType={keyboardType} placeholder={placeholder}
        placeholderTextColor="#94a3b8" autoCapitalize={autoCapitalize} autoCorrect={false} onSubmitEditing={onSubmit} autoFocus={autoFocus}
        accessibilityLabel={label} testID={testID} autoComplete={autoComplete}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[s.input, focus && { borderColor: C.brand }]} />
      {hint && <Text style={T.tiny}>{hint}</Text>}
    </View>
  );
}

export function Radio({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label}
      style={[s.choice, selected && { borderColor: C.brand, backgroundColor: C.brandLight }]}>
      <View style={[s.radio, selected && { borderColor: C.brand }]}>{selected && <View style={s.radioDot} />}</View>
      <Text style={[T.body, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

export function Checkbox({ label, checked, onChange, hideLabel }: { label: string; checked: boolean; onChange: (v: boolean) => void; hideLabel?: boolean }) {
  return (
    <Pressable onPress={() => onChange(!checked)} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label}
      hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
      <View style={[s.box, checked && { backgroundColor: C.brand, borderColor: C.brand }]}>
        {checked && <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>✓</Text>}
      </View>
      {!hideLabel && <Text style={[T.body, { flexShrink: 1 }]}>{label}</Text>}
    </Pressable>
  );
}

/** A native-feeling picker: tap to open a sheet of options. */
export function Select({ label, value, options, onChange, placeholder = "Choose…" }: {
  label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        style={[s.input, { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]}>
        <Text style={[T.body, !current && { color: "#94a3b8" }]} numberOfLines={1}>{current?.label ?? placeholder}</Text>
        <Text style={{ color: C.muted }}>▾</Text>
      </Pressable>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <FlatList data={options} keyExtractor={(o) => o.id} style={{ maxHeight: 480 }}
          renderItem={({ item }) => (
            <Pressable onPress={() => { onChange(item.id); setOpen(false); }} accessibilityRole="radio" accessibilityState={{ checked: item.id === value }}
              style={({ pressed }) => [s.option, pressed && { backgroundColor: C.lineSoft }]}>
              <Text style={[T.body, item.id === value && { fontWeight: "600", color: C.brandDark }]}>{item.label}</Text>
              {item.id === value && <Text style={{ color: C.brand, fontWeight: "700" }}>✓</Text>}
            </Pressable>
          )} />
      </Sheet>
    </>
  );
}

/** A panel that slides up from the bottom of the screen. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <SafeAreaView edges={["bottom"]} style={s.sheet}>
        <View style={s.sheetHead}>
          <Text style={[T.h3, { flex: 1 }]} accessibilityRole="header">{title}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={s.close}><Text style={{ fontSize: 18, color: C.muted }}>✕</Text></Pressable>
        </View>
        <View style={{ padding: 16, gap: 12 }}>{children}</View>
      </SafeAreaView>
    </Modal>
  );
}

/** "Are you sure?" – the website's confirmation dialogs. */
export function Confirm({ open, title, message, confirmLabel, cancelLabel = "Cancel", onConfirm, onCancel, danger }: {
  open: boolean; title: string; message: ReactNode; confirmLabel: string; cancelLabel?: string;
  onConfirm: () => void; onCancel: () => void; danger?: boolean;
}) {
  return (
    <Sheet open={open} title={title} onClose={onCancel}>
      {typeof message === "string" ? <Text style={T.body}>{message}</Text> : message}
      <View style={{ gap: 8, marginTop: 8 }}>
        <Button title={confirmLabel} variant={danger ? "danger" : "primary"} onPress={onConfirm} full />
        <Button title={cancelLabel} variant="secondary" onPress={onCancel} full />
      </View>
    </Sheet>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.line }} />;
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, padding: 16, gap: 10,
    shadowColor: "#0f172a", shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  button: { minHeight: 46, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  buttonSmall: { minHeight: 40, paddingVertical: 6, paddingHorizontal: 12 },
  buttonText: { fontSize: 15, fontWeight: "600" },
  buttonSub: { fontSize: 12, marginTop: 2 },
  primaryDisabled: { backgroundColor: "#cbd5e1" },
  disabled: { opacity: 0.5 },
  alert: { borderWidth: 1, borderRadius: 10, padding: 12 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" },
  track: { height: 8, borderRadius: 999, backgroundColor: C.seriesLight, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  tile: { flexBasis: "47%", flexGrow: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12 },
  input: { minHeight: 46, borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 12, fontSize: 16, color: C.text, backgroundColor: "#fff" },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, minHeight: 48 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#94a3b8", alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.brand },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: "#94a3b8", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  footer: { borderTopWidth: 1, borderTopColor: C.line, backgroundColor: "rgba(255,255,255,0.97)", paddingHorizontal: 16, paddingTop: 12,
    shadowColor: "#0f172a", shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: { backgroundColor: "#fff", borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: "88%" },
  sheetHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
});
