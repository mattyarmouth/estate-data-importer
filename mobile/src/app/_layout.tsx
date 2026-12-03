import { useEffect, useRef, useState } from "react";
import { Appearance, ScrollView, Text, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { ErrorBoundaryProps, Href, Stack, usePathname, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Observe, ObserveRoot } from "expo-observe";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { connectQueriesToDevice } from "@/lib/lifecycle";
import { clearDownloads } from "@/lib/download";
import { LockProvider } from "@/lib/lock";
import { screenFor } from "@/lib/deepLink";
import { reportCrash } from "@/lib/telemetry";
import { UpdateChecker } from "@/components/UpdateBanner";
import { Button, C, Loading, T } from "@/components/ui";
import { applyScheme, isDark } from "@/components/theme";

// Startup and per-screen timings, and crashes, go to the Expo project's Observe dashboard. No customer data:
// only screen patterns (/files/[id]) and record numbers, never names or values.
Observe.configure({ integrations: { "expo-router": true } });

// A promise that fails with nobody handling it is a bug: report it too (Hermes tracks these; ignore if not available).
type Tracker = { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void }) => void };
(globalThis as { HermesInternal?: Tracker }).HermesInternal?.enablePromiseRejectionTracker?.({
  allRejections: true,
  onUnhandled: (_id, e) => { if (!__DEV__) reportCrash(e); },
});

const queryClient = new QueryClient({ defaultOptions: { queries: {
  // one more try for a dropped connection or a server hiccup; an answer like "not found" won't change
  retry: (count, e) => count < 1 && !(e instanceof ApiError && e.status >= 400 && e.status < 500),
  staleTime: 5_000,
} } });

/** A link to a file or project that arrives before sign-in is opened once signed in, instead of being lost. */
function useOpenLinkAfterSignIn(signedIn: boolean) {
  const url = Linking.useLinkingURL();
  const router = useRouter();
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (!signedIn) pending.current = screenFor(url) ?? pending.current;
  }, [url, signedIn]);
  useEffect(() => {
    if (!signedIn || !pending.current) return;
    const to = pending.current as Href;
    pending.current = null;
    const t = setTimeout(() => router.push(to), 0);   // once the signed-in screens exist
    return () => clearTimeout(t);
  }, [signedIn, router]);
}

/** Where the person was, so the app can come back there after redrawing for light/dark. */
let lastPath = "/";
function useComeBackAfterRedraw(redrawn: boolean) {
  const path = usePathname();
  const router = useRouter();
  const back = useRef(redrawn ? lastPath : null);
  useEffect(() => { lastPath = path; }, [path]);
  useEffect(() => {
    const to = back.current;
    back.current = null;
    if (!to || to === "/") return;
    const t = setTimeout(() => router.push(to as Href), 0);
    return () => clearTimeout(t);
  }, [router]);
}

function Navigator({ redrawn }: { redrawn: boolean }) {
  const { ready, signedIn } = useAuth();
  useOpenLinkAfterSignIn(signedIn);
  useComeBackAfterRedraw(redrawn);
  if (!ready) return <Loading label="Starting…" />;
  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: C.card }, headerTintColor: C.brandDark, headerTitleStyle: { color: C.text, fontWeight: "600" },
      headerBackButtonDisplayMode: "minimal", contentStyle: { backgroundColor: C.bg },
    }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" options={{ title: "Onboardings" }} />
        <Stack.Screen name="projects/[id]/index" options={{ title: "Project" }} />
        <Stack.Screen name="projects/[id]/find" options={{ title: "Find a record" }} />
        <Stack.Screen name="projects/[id]/record" options={{ title: "Record" }} />
        <Stack.Screen name="files/[id]" options={{ title: "File" }} />
        <Stack.Screen name="review/[runId]/[code]" options={{ title: "Review" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

/** If any screen crashes, show this instead of a blank screen: a way back in, and what happened. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportCrash(error), [error]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: "center" }}>
        <Text style={T.h1} accessibilityRole="header">Something went wrong</Text>
        <Text style={T.body}>This screen ran into a problem. Your work is saved on the server – nothing has been lost.</Text>
        <Button title="Try again" onPress={retry} full />
        <View style={{ backgroundColor: C.lineSoft, borderRadius: 8, padding: 10 }}>
          <Text style={T.tiny} selectable>Details for support: {error.name}: {error.message}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function RootLayout() {
  // light/dark changed while open: new colours, then the screens are drawn again (and return to where you were)
  const [redraws, setRedraws] = useState(0);
  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => { if (applyScheme(colorScheme)) setRedraws((n) => n + 1); });
    return () => sub.remove();
  }, []);
  useEffect(() => connectQueriesToDevice(), []);
  useEffect(() => clearDownloads(), []);
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LockProvider>
            <StatusBar style={isDark() ? "light" : "dark"} />
            <Navigator key={redraws} redrawn={redraws > 0} />
            <UpdateChecker />
          </LockProvider>
        </AuthProvider>
      </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

export default ObserveRoot.wrap(RootLayout);
