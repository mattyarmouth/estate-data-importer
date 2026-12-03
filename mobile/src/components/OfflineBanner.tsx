import { Text, View } from "react-native";
import { useNetworkState } from "expo-network";
import { C } from "./theme";

/** A thin strip at the top while the phone is offline. What's already on screen stays readable. */
export function OfflineBanner() {
  const net = useNetworkState();
  const offline = net.isConnected === false || net.isInternetReachable === false;
  if (!offline) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: C.amber, paddingVertical: 6, paddingHorizontal: 16 }}>
      <Text style={{ color: C.amberText, fontSize: 13, fontWeight: "600", textAlign: "center" }}>
        You're offline. What's on screen is from your last connection – changes will work again once you're back online.
      </Text>
    </View>
  );
}
