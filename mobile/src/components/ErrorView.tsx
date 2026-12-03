import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { errorDetails, errorText } from "@/lib/api";
import { Button, C, T } from "./ui";

/** A failure the person can act on: what went wrong in plain words, a Retry, and (tucked away) exactly
 *  what failed, so a screenshot is enough for support to diagnose it. */
export function ErrorView({ error, title, onRetry, fallback }: { error: unknown; title?: string; onRetry?: () => void; fallback?: string }) {
  const [open, setOpen] = useState(false);
  const details = errorDetails(error);
  return (
    <View accessibilityRole="alert" style={{ borderWidth: 1, borderColor: C.redLine, backgroundColor: C.red, borderRadius: 10, padding: 12, gap: 8 }}>
      {title && <Text style={[T.body, { fontWeight: "600", color: C.redText }]}>{title}</Text>}
      <Text style={[T.body, { color: C.redText }]}>{errorText(error, fallback)}</Text>
      {onRetry && <Button title="Try again" variant="secondary" small onPress={onRetry} style={{ alignSelf: "flex-start" }} />}
      {details && (
        <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8}>
          <Text style={[T.tiny, { color: C.redText, textDecorationLine: "underline" }]}>{open ? "Hide details" : "Details"}</Text>
        </Pressable>
      )}
      {open && details && <Text selectable style={[T.tiny, { color: C.redText }]}>{details}</Text>}
    </View>
  );
}
