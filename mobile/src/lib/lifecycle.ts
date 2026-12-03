import { AppState, Platform } from "react-native";
import { focusManager, onlineManager } from "@tanstack/react-query";
import * as Network from "expo-network";

/** Wire React Query to the phone: refresh what's on screen when the app comes back to the foreground,
 *  and pause requests while offline (they resume, and stale screens refresh, when the connection returns). */
export function connectQueriesToDevice(): () => void {
  if (Platform.OS === "web") return () => {};   // the browser build uses React Query's own window listeners
  const app = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
  onlineManager.setEventListener((setOnline) => {
    const sub = Network.addNetworkStateListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false));
    return () => sub.remove();
  });
  return () => app.remove();
}
