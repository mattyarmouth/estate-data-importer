import { Appearance, Platform, StyleSheet } from "react-native";

export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, Menlo, Consolas, monospace" });

/** The same palette as the website, so the two feel like one product. */
const LIGHT = {
  brand: "#0f6b6b", brandDark: "#0b5858", brandLight: "#eef6f6", brandLine: "#d5eaea", onBrand: "#ffffff",
  bg: "#f8fafc", card: "#ffffff", line: "#e2e8f0", lineSoft: "#f1f5f9", field: "#cbd5e1", icon: "#94a3b8",
  text: "#0f172a", body: "#334155", muted: "#475569", faint: "#62748e",
  amber: "#fef3c7", amberLine: "#fcd34d", amberText: "#78350f", amberSoft: "#fffbeb",
  green: "#ecfdf5", greenLine: "#a7f3d0", greenText: "#065f46", good: "#0aac23",
  red: "#fef2f2", redLine: "#fca5a5", redText: "#991b1b", danger: "#b91c1c", dangerPressed: "#991b1b",
  sky: "#f0f9ff", skyLine: "#bae6fd", skyText: "#0c4a6e",
  violet: "#f5f3ff", violetLine: "#ddd6fe", violetText: "#4c1d95", violetSoft: "#faf8ff",
  series: "#257de0", seriesLight: "#cce3fd", warning: "#fbb315", neutral: "#a3a3a3", bad: "#dc2626",
  toast: "#0f172a", toastText: "#ffffff", toastGood: "#34d399", toastBad: "#fca5a5", toastAction: "#fcd34d", footer: "rgba(255,255,255,0.97)", backdrop: "rgba(15,23,42,0.45)", shadow: "#0f172a",
};
type Palette = typeof LIGHT;

/** The same colours for the dark setting: dark surfaces, light text, the same meanings. */
const DARK: Palette = {
  brand: "#0f6b6b", brandDark: "#5eead4", brandLight: "#0f2e2e", brandLine: "#134e4a", onBrand: "#ffffff",
  bg: "#0b1220", card: "#151f30", line: "#2a3a52", lineSoft: "#1c2940", field: "#475569", icon: "#8193ab",
  text: "#f1f5f9", body: "#d5dee9", muted: "#a9b6c8", faint: "#97a6ba",
  amber: "#3a2a07", amberLine: "#a16207", amberText: "#fde68a", amberSoft: "#2a1f08",
  green: "#06291c", greenLine: "#166534", greenText: "#86efac", good: "#22c55e",
  red: "#3a1010", redLine: "#b91c1c", redText: "#fecaca", danger: "#dc2626", dangerPressed: "#b91c1c",
  sky: "#082f49", skyLine: "#0369a1", skyText: "#bae6fd",
  violet: "#24124a", violetLine: "#6d28d9", violetText: "#ddd6fe", violetSoft: "#1d1238",
  series: "#60a5fa", seriesLight: "#1e3a5f", warning: "#fbbf24", neutral: "#737373", bad: "#f87171",
  toast: "#e2e8f0", toastText: "#0f172a", toastGood: "#047857", toastBad: "#b91c1c", toastAction: "#92400e", footer: "rgba(21,31,48,0.97)", backdrop: "rgba(0,0,0,0.6)", shadow: "#000000",
};

let dark = Appearance.getColorScheme() === "dark";
/** The colours in use: follows the phone's light/dark setting, also when it changes while the app is open. */
export const C: Palette = { ...(dark ? DARK : LIGHT) };
export const isDark = () => dark;

const refreshers: (() => void)[] = [];
/** Styles worked out from the colours once, and refreshed in place when light/dark changes (so every module
 *  that holds them sees the new colours without being re-imported). */
type Styles = Parameters<typeof StyleSheet.create>[0];
export function themed<S extends Styles>(make: () => S & Styles): S {   // the same typing as StyleSheet.create
  return themedObject(make);
}
/** The same, for any other object of colour-dependent values (e.g. button looks). */
export function themedObject<O extends Record<string, object>>(make: () => O): O {
  const out = make();
  refreshers.push(() => {
    const next = make();
    for (const k of Object.keys(next) as (keyof O)[]) {
      const target = out[k] as Record<string, unknown>;
      for (const p of Object.keys(target)) delete target[p];
      Object.assign(target, next[k]);
    }
  });
  return out;
}

/** Switch to the phone's new setting. Returns true when the colours changed (the app then redraws). */
export function applyScheme(scheme: string | null | undefined): boolean {
  const next = scheme === "dark";
  if (next === dark) return false;
  dark = next;
  Object.assign(C, next ? DARK : LIGHT);
  refreshers.forEach((r) => r());
  return true;
}

export const T = themed(() => ({
  h1: { fontSize: 24, fontWeight: "700", color: C.text },
  h2: { fontSize: 18, fontWeight: "600", color: C.text },
  h3: { fontSize: 16, fontWeight: "600", color: C.text },
  body: { fontSize: 15, lineHeight: 21, color: C.body },
  small: { fontSize: 13, lineHeight: 18, color: C.muted },
  tiny: { fontSize: 12, lineHeight: 16, color: C.muted },
  label: { fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase", color: C.faint },
  strong: { fontWeight: "600", color: C.text },
  mono: { fontFamily: MONO, fontSize: 14 },
}));

