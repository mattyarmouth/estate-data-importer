import { useEffect, useRef } from "react";
import { AppState, Platform, Text, View } from "react-native";
import * as Updates from "expo-updates";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C } from "./ui";

const CHECK_EVERY_MS = 30 * 60_000;

/** Fetches app updates in the background (on start and when the app comes back, at most every half hour) and,
 *  once one is ready, offers a restart – instead of waiting for the app to be closed and opened twice. */
export function UpdateBanner() {
  const { isUpdatePending } = Updates.useUpdates();
  const insets = useSafeAreaInsets();
  const last = useRef(0);
  useEffect(() => {
    if (Platform.OS === "web" || !Updates.isEnabled || __DEV__) return;
    const check = async () => {
      if (Date.now() - last.current < CHECK_EVERY_MS) return;
      last.current = Date.now();
      try {
        if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
      } catch { /* offline or the update service is busy: try again later */ }
    };
    check();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") check(); });
    return () => sub.remove();
  }, []);
  if (!isUpdatePending) return null;
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.brandLight,
      borderBottomWidth: 1, borderBottomColor: C.brandLine, paddingHorizontal: 16, paddingTop: insets.top + 6, paddingBottom: 6 }}>
      <Text style={{ flex: 1, color: C.text, fontSize: 13 }}>An update to the app is ready.</Text>
      <Button title="Restart now" small variant="secondary" onPress={() => Updates.reloadAsync().catch(() => {})} />
    </View>
  );
}
