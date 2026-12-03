import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

/** A small tap when a decision is saved, and a different buzz when it isn't – so you know without looking. */
export const feel = {
  saved: () => { if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); },
  failed: () => { if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}); },
};
