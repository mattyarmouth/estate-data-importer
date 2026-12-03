import { Platform, StyleSheet } from "react-native";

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

