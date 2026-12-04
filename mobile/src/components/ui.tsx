import { ComponentProps, ReactNode, useState } from "react";
import {
  ActivityIndicator, KeyboardTypeOptions, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet,
  Text, TextInput, TextStyle, View, ViewStyle,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useIsLocked } from "@/lib/lockState";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { OfflineBanner } from "./OfflineBanner";

import { C, MONO, T, themed, themedObject } from "./theme";
import { UpdateBanner } from "./UpdateBanner";

export { C, MONO, T };

/** A scrolling page with pull-to-refresh and an optional bar pinned to the bottom (within thumb reach). */
export function Screen({ children, onRefresh, refreshing = false, footer, scroll = true }: {
  children: ReactNode; onRefresh?: () => void; refreshing?: boolean; footer?: ReactNode; scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <OfflineBanner />
      <UpdateBanner />
      {scroll ? (
        // Keyboard-aware: a focused text box is always scrolled clear of the keyboard.
        <KeyboardAwareScrollView bottomOffset={24} focusable={Platform.OS === "web"}
          contentContainerStyle={{ padding: 16, paddingBottom: footer ? 24 : 24 + insets.bottom, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.brand} /> : undefined}>
          {children}
        </KeyboardAwareScrollView>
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
      aria-disabled={!!disabled}
      style={({ pressed }) => [
        s.button, small && s.buttonSmall, v.box, full && { alignSelf: "stretch" },
        sub ? { alignItems: "flex-start" } : null,
        pressed && !disabled && v.pressed, disabled && (variant === "primary" ? s.primaryDisabled : s.disabled), style,
      ]}>
      <Text style={[s.buttonText, v.text, disabled && variant === "primary" && { color: C.muted }]}>{title}</Text>
      {sub ? (
        <Text style={[s.buttonSub, variant === "primary" ? { color: C.onBrand, opacity: 0.88 } : { color: subTone === "ai" ? C.violetText : C.muted }]}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}
const VARIANTS = themedObject((): Record<Variant, { box: ViewStyle; text: TextStyle; pressed: ViewStyle }> => ({
  primary: { box: { backgroundColor: C.brand }, text: { color: C.onBrand }, pressed: { backgroundColor: C.brand, opacity: 0.85 } },
  secondary: { box: { backgroundColor: C.card, borderWidth: 1, borderColor: C.field }, text: { color: C.text }, pressed: { backgroundColor: C.lineSoft } },
  ghost: { box: { backgroundColor: "transparent" }, text: { color: C.brandDark }, pressed: { backgroundColor: C.brandLight } },
  danger: { box: { backgroundColor: C.danger }, text: { color: C.onBrand }, pressed: { backgroundColor: C.dangerPressed } },
}));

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
  const k = { grey: [C.lineSoft, C.body], amber: [C.amber, C.amberText], green: [C.green, C.greenText], red: [C.red, C.redText], violet: [C.violet, C.violetText] }[tone];
  return <View style={[s.pill, { backgroundColor: k[0] }]}><Text style={{ fontSize: 12, fontWeight: "600", color: k[1] }}>{text}</Text></View>;
}

/** A decorative icon (always hidden from screen readers: the text next to it says what it means). */
export function Icon({ name, size = 18, color = C.muted }: { name: ComponentProps<typeof Ionicons>["name"]; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} aria-hidden accessibilityElementsHidden importantForAccessibility="no" />;
}

/** The shape of what's coming (tiles, then a list), so the screen doesn't jump when it arrives. */
export function Skeleton({ tiles = 0, rows = 3, label = "Loading" }: { tiles?: number; rows?: number; label?: string }) {
  const bar = (w: ViewStyle["width"], h = 12) => <View style={{ width: w, height: h, borderRadius: 6, backgroundColor: C.lineSoft }} />;
  return (
    <View style={{ gap: 12 }} accessibilityRole="progressbar" accessibilityLabel={label}>
      {tiles > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {Array.from({ length: tiles }, (_, i) => (
            <View key={i} style={[s.tile, { gap: 10 }]}>{bar("50%", 10)}{bar("35%", 22)}</View>
          ))}
        </View>
      )}
      <View style={{ backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line }}>
        {Array.from({ length: rows }, (_, i) => (
          <View key={i} style={[{ padding: 16, gap: 8 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }]}>{bar("60%", 14)}{bar("40%")}</View>
        ))}
      </View>
    </View>
  );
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
          <View key={p.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessible role="group" accessibilityLabel={`${p.label}: ${p.value.toLocaleString("en-GB")}`}>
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
    <View style={[s.tile, tone === "amber" && { borderColor: C.amberLine }, tone === "green" && { borderColor: C.greenLine }]} accessible role="group" accessibilityLabel={`${label}: ${value}${sub ? `. ${sub}` : ""}`}>
      <Text style={T.small}>{label}</Text>
      <Text style={{ fontSize: 24, fontWeight: "700", color: C.text, marginTop: 2 }}>{value}</Text>
      {sub && <Text style={T.tiny}>{sub}</Text>}
    </View>
  );
}

export function Field({ label, value, onChangeText, secure, keyboardType, placeholder, autoCapitalize = "none", hint, onSubmit, autoFocus, testID, autoComplete }: {
  label: string; value: string; onChangeText: (v: string) => void; secure?: boolean; keyboardType?: KeyboardTypeOptions;
  placeholder?: string; autoCapitalize?: "none" | "words" | "sentences"; hint?: string; onSubmit?: () => void; autoFocus?: boolean; testID?: string;
  autoComplete?: "email" | "current-password" | "off" | "url";
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={[T.small, { fontWeight: "600", color: C.text }]} nativeID={`${label}-label`}>{label}</Text>
      <TextInput
        value={value} onChangeText={onChangeText} secureTextEntry={secure} keyboardType={keyboardType} placeholder={placeholder}
        placeholderTextColor={C.icon} autoCapitalize={autoCapitalize} autoCorrect={false} onSubmitEditing={onSubmit} autoFocus={autoFocus}
        accessibilityLabel={label} testID={testID} autoComplete={autoComplete}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[s.input, focus && { borderColor: C.brand }]} />
      {hint && <Text style={T.tiny}>{hint}</Text>}
    </View>
  );
}

export function Radio({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" aria-checked={selected} accessibilityLabel={label}
      style={[s.choice, selected && { borderColor: C.brand, backgroundColor: C.brandLight }]}>
      <View style={[s.radio, selected && { borderColor: C.brand }]}>{selected && <View style={s.radioDot} />}</View>
      <Text style={[T.body, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

export function Checkbox({ label, checked, onChange, hideLabel }: { label: string; checked: boolean; onChange: (v: boolean) => void; hideLabel?: boolean }) {
  return (
    <Pressable onPress={() => onChange(!checked)} accessibilityRole="checkbox" aria-checked={checked} accessibilityLabel={label}
      hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
      <View style={[s.box, checked && { backgroundColor: C.brand, borderColor: C.brand }]}>
        {checked && <Icon name="checkmark" size={16} color={C.onBrand} />}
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
        <Text style={[T.body, !current && { color: C.icon }]} numberOfLines={1}>{current?.label ?? placeholder}</Text>
        <Icon name="chevron-down" />
      </Pressable>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        {/* a short list: on iPhone the sheet scrolls it; elsewhere it scrolls by itself (no list inside a list) */}
        {(() => {
          const rows = options.map((item) => (
            <Pressable key={item.id} onPress={() => { onChange(item.id); setOpen(false); }} accessibilityRole="radio" aria-checked={item.id === value}
              style={({ pressed }) => [s.option, pressed && { backgroundColor: C.lineSoft }]}>
              <Text style={[T.body, item.id === value && { fontWeight: "600", color: C.brandDark }]}>{item.label}</Text>
              {item.id === value && <Icon name="checkmark" color={C.brand} />}
            </Pressable>
          ));
          return Platform.OS === "ios" ? rows : <ScrollView style={{ maxHeight: 480 }}>{rows}</ScrollView>;
        })()}
      </Sheet>
    </>
  );
}

/** A panel that slides up from the bottom of the screen. */
/** Names the dialog for screen readers in the web build (phones announce the sheet's heading instead). */
const dialogName = (title: string) => (Platform.OS === "web" ? { "aria-label": title } : {});

export function Sheet({ open: wanted, title, onClose, children, compact }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode;
  /** a short yes/no question: a small sheet from the bottom, not a full card */
  compact?: boolean;
}) {
  const locked = useIsLocked();
  const open = wanted && !locked;
  if (Platform.OS === "ios" && !compact) {
    // iPhone: the system's own card sheet – swipe down to close, the screen behind steps back
    return (
      <Modal visible={open} presentationStyle="pageSheet" animationType={locked ? "none" : "slide"} onRequestClose={onClose}>
        <View style={{ flex: 1, backgroundColor: C.card }}>
          <View style={s.grabber} />
          <View style={s.sheetHead}>
            <Text style={[T.h3, { flex: 1 }]} accessibilityRole="header">{title}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={s.close}><Icon name="close" size={22} /></Pressable>
          </View>
          <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
            {children}
          </KeyboardAwareScrollView>
        </View>
      </Modal>
    );
  }
  return (
    <Modal visible={open} transparent animationType={locked ? "none" : "slide"} onRequestClose={onClose} {...dialogName(title)}>
      {/* tapping outside closes it too; screen readers use the ✕ button instead of a second "Close" */}
      <Pressable style={s.backdrop} onPress={onClose} accessible={false} importantForAccessibility="no" />
      <SafeAreaView edges={["bottom"]} style={s.sheet}>
        <View style={s.sheetHead}>
          <Text style={[T.h3, { flex: 1 }]} accessibilityRole="header">{title}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={s.close}><Icon name="close" size={22} /></Pressable>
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
    <Sheet open={open} title={title} onClose={onCancel} compact>
      {typeof message === "string" ? <Text style={T.body}>{message}</Text> : message}
      <View style={{ gap: 8, marginTop: 8 }}>
        <Button title={confirmLabel} variant={danger ? "danger" : "primary"} onPress={onConfirm} full testID="confirm-yes" />
        <Button title={cancelLabel} variant="secondary" onPress={onCancel} full />
      </View>
    </Sheet>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.line }} />;
}

const s = themed(() => ({
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, padding: 16, gap: 10,
    shadowColor: C.shadow, shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  button: { minHeight: 46, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  buttonSmall: { minHeight: 44, paddingVertical: 6, paddingHorizontal: 12 },
  buttonText: { fontSize: 15, fontWeight: "600" },
  buttonSub: { fontSize: 12, marginTop: 2 },
  primaryDisabled: { backgroundColor: C.field },
  disabled: { opacity: 0.5 },
  alert: { borderWidth: 1, borderRadius: 10, padding: 12 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" },
  track: { height: 8, borderRadius: 999, backgroundColor: C.seriesLight, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  tile: { flexBasis: "47%", flexGrow: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12 },
  input: { minHeight: 46, borderWidth: 1, borderColor: C.field, borderRadius: 10, paddingHorizontal: 12, fontSize: 16, color: C.text, backgroundColor: C.card },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, minHeight: 48 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.icon, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.brand },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: C.icon, alignItems: "center", justifyContent: "center", backgroundColor: C.card },
  footer: { borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.footer, paddingHorizontal: 16, paddingTop: 12,
    shadowColor: C.shadow, shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  backdrop: { flex: 1, backgroundColor: C.backdrop },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: "88%" },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: C.line, marginTop: 8 },
  sheetHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
}));
