import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState, Platform, Text, View } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, C, T } from "@/components/ui";
import { useAuth } from "./auth";
import { storage } from "./storage";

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

/**
 * Optional: ask for the phone's fingerprint, face or passcode when the app opens, and when it comes back
 * after more than a minute away – customer contact lists shouldn't be one tap away on a lost phone.
 */
export function LockProvider({ children }: { children: ReactNode }) {
  const { signedIn, signOut } = useAuth();
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(Platform.OS === "web");
  const leftAt = useRef<number | null>(null);

  const tryUnlock = useCallback(async () => { if (await unlock("Unlock Data Importer")) setLocked(false); }, []);
  const lockNow = useCallback(() => { setLocked(true); tryUnlock(); }, [tryUnlock]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    (async () => {
      const [hw, enrolled, saved] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync(), storage.get(K_LOCK)]);
      const can = hw && enrolled;
      setAvailable(can);
      setEnabledState(can && saved === "1");
      setReady(true);
      if (can && saved === "1" && (await storage.get("importer.token"))) lockNow();
    })().catch(() => setReady(true));
  }, [lockNow]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") leftAt.current = Date.now();
      if (state === "active" && enabled && signedIn && leftAt.current && Date.now() - leftAt.current > RELOCK_AFTER_MS) lockNow();
    });
    return () => sub.remove();
  }, [enabled, signedIn, lockNow]);

  const setEnabled = async (on: boolean) => {
    // confirm it's really them before changing it, either way
    if (!(await unlock(on ? "Confirm to turn on the lock" : "Confirm to turn off the lock"))) return "It wasn't confirmed, so nothing changed.";
    await storage.set(K_LOCK, on ? "1" : null);
    setEnabledState(on);
    return null;
  };

  if (!ready) return null;
  return (
    <LockCtx.Provider value={{ available, enabled, setEnabled }}>
      {children}
      {locked && signedIn && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg }} accessibilityViewIsModal>
          <SafeAreaView style={{ flex: 1, padding: 24, justifyContent: "center", gap: 16 }}>
            <Text style={T.h1} accessibilityRole="header">Data Importer is locked</Text>
            <Text style={T.body}>Use your fingerprint, face or phone passcode to carry on.</Text>
            <Button title="Unlock" onPress={tryUnlock} full />
            <Button title="Sign out instead" variant="ghost" onPress={async () => { setLocked(false); await signOut(); }} full />
          </SafeAreaView>
        </View>
      )}
    </LockCtx.Provider>
  );
}
