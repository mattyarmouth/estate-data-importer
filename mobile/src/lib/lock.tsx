import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as ScreenCapture from "expo-screen-capture";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, C, T } from "@/components/ui";
import { useAuth } from "./auth";
import { storage } from "./storage";
import { LockedCtx } from "./lockState";

const K_LOCK = "importer.lock";
/** Away for longer than this and the app asks for a fingerprint or face again. */
export const RELOCK_AFTER_MS = 60_000;

type Lock = {
  /** this phone can use a fingerprint or face (hardware present and one is set up) */
  available: boolean;
  enabled: boolean;
  setEnabled: (on: boolean) => Promise<string | null>;
};
const LockCtx = createContext<Lock>({ available: false, enabled: false, setEnabled: async () => null });
export const useLock = () => useContext(LockCtx);

const unlock = (promptMessage: string) =>
  LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: "Not now" }).then((r) => r.success).catch(() => false);

/** While the lock is on: no screenshots or screen recording (Android also hides the app in the recent-apps view),
 *  and iOS blurs the app in the app switcher. */
async function protectScreen(on: boolean) {
  if (Platform.OS === "web") return;
  try {
    if (on) {
      await ScreenCapture.preventScreenCaptureAsync("lock");
      if (Platform.OS === "ios") await ScreenCapture.enableAppSwitcherProtectionAsync(1);
    } else {
      await ScreenCapture.allowScreenCaptureAsync("lock");
      if (Platform.OS === "ios") await ScreenCapture.disableAppSwitcherProtectionAsync();
    }
  } catch { /* not supported on this phone: the lock itself still works */ }
}

/**
 * Optional: ask for the phone's fingerprint, face or passcode when the app opens, and when it comes back
 * after more than a minute away – customer contact lists shouldn't be one tap away on a lost phone.
 * The lock covers the whole app; sheets close while it shows (on iPhone nothing can be shown on top of an open
 * sheet, so the lock is never hidden behind one), and the review list is an ordinary screen, not a modal one.
 */
export function LockProvider({ children }: { children: ReactNode }) {
  const { signedIn, signOut } = useAuth();
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(Platform.OS === "web");
  const leftAt = useRef<number | null>(null);

  const tryUnlock = useCallback(async () => { if (await unlock("Unlock Data Importer")) setLocked(false); }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;
    (async () => {
      const [hw, enrolled, saved, token] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync(), storage.get(K_LOCK), storage.get("importer.token")]);
      const can = hw && enrolled;
      const on = can && saved === "1";
      setAvailable(can);
      setEnabledState(on);
      if (on && token) setLocked(true);      // locked before anything is shown
      setReady(true);
      if (on) protectScreen(true);
      if (on && token) tryUnlock();
    })().catch(() => setReady(true));
  }, [tryUnlock]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") leftAt.current = Date.now();
      if (state === "active" && enabled && signedIn && leftAt.current && Date.now() - leftAt.current > RELOCK_AFTER_MS) {
        setLocked(true);
        tryUnlock();
      }
    });
    return () => sub.remove();
  }, [enabled, signedIn, tryUnlock]);

  const setEnabled = async (on: boolean) => {
    // confirm it's really them before changing it, either way
    if (!(await unlock(on ? "Confirm to turn on the lock" : "Confirm to turn off the lock"))) return "It wasn't confirmed, so nothing changed.";
    await storage.set(K_LOCK, on ? "1" : null);
    setEnabledState(on);
    await protectScreen(on);
    return null;
  };

  if (!ready) return null;
  return (
    <LockCtx.Provider value={{ available, enabled, setEnabled }}>
      <LockedCtx.Provider value={locked && signedIn}>
        {/* the app stays where it was underneath, but hidden from screen readers while locked */}
        <View style={{ flex: 1 }} importantForAccessibility={locked && signedIn ? "no-hide-descendants" : "auto"}
          accessibilityElementsHidden={locked && signedIn}>
          {children}
        </View>
        {locked && signedIn && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg }]} accessibilityViewIsModal>
            <SafeAreaView style={{ flex: 1, padding: 24, justifyContent: "center", gap: 16 }}>
              <Text style={T.h1} accessibilityRole="header">Data Importer is locked</Text>
              <Text style={T.body}>Use your fingerprint, face or phone passcode to carry on.</Text>
              <Button title="Unlock" onPress={tryUnlock} full />
              <Button title="Sign out instead" variant="ghost" onPress={async () => { setLocked(false); await signOut(); }} full />
            </SafeAreaView>
          </View>
        )}
      </LockedCtx.Provider>
    </LockCtx.Provider>
  );
}
