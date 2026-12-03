import { useEffect, useRef, useState } from "react";
import { AppState, Platform, Text, View } from "react-native";
import * as Updates from "expo-updates";
import { Button, C } from "./ui";

const CHECK_EVERY_MS = 30 * 60_000;

/** Fetches app updates in the background: on start and when the app comes back, at most every half hour. */
export function UpdateChecker() {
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
  return null;
}

let dismissedThisSession = false;

/** Once an update has downloaded: a strip at the top of the screen offering a restart, instead of waiting for the
 *  app to be closed and opened twice. Sits with the offline banner, so it never covers buttons or messages. */
export function UpdateBanner() {
  const { isUpdatePending } = Updates.useUpdates();
  const [dismissed, setDismissed] = useState(dismissedThisSession);
  if (!isUpdatePending || dismissed) return null;
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.brandLight,
      borderBottomWidth: 1, borderBottomColor: C.brandLine, paddingLeft: 16, paddingRight: 8, paddingVertical: 4 }}>
      <Text style={{ flex: 1, color: C.text, fontSize: 13 }}>An update to the app is ready.</Text>
      <Button title="Later" small variant="ghost" onPress={() => { dismissedThisSession = true; setDismissed(true); }} />
      <Button title="Restart now" small onPress={() => Updates.reloadAsync().catch(() => {})} />
    </View>
  );
}
