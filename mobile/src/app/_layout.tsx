import { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorBoundaryProps, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Observe, ObserveRoot } from "expo-observe";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "@/lib/auth";
import { connectQueriesToDevice } from "@/lib/lifecycle";
import { clearDownloads } from "@/lib/download";
import { LockProvider } from "@/lib/lock";
import { Button, C, Loading, T } from "@/components/ui";

// Startup and per-screen timings, and crashes, go to the Expo project's Observe dashboard. No customer data:
// only screen patterns (/files/[id]) and record numbers, never names or values.
Observe.configure({ integrations: { "expo-router": true } });

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000 } } });

function Navigator() {
  const { ready, signedIn } = useAuth();
  if (!ready) return <Loading label="Starting…" />;
  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: "#fff" }, headerTintColor: C.brandDark, headerTitleStyle: { color: C.text, fontWeight: "600" },
      headerBackButtonDisplayMode: "minimal", contentStyle: { backgroundColor: C.bg },
    }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" options={{ title: "Onboardings" }} />
        <Stack.Screen name="projects/[id]/index" options={{ title: "Project" }} />
        <Stack.Screen name="projects/[id]/find" options={{ title: "Find a record" }} />
        <Stack.Screen name="files/[id]" options={{ title: "File" }} />
        <Stack.Screen name="review/[runId]/[code]" options={{ title: "Review", presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

/** If any screen crashes, show this instead of a blank screen: a way back in, and what happened. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => Observe.reportError(error), [error]);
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
  useEffect(() => connectQueriesToDevice(), []);
  useEffect(() => clearDownloads(), []);
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LockProvider>
            <StatusBar style="dark" />
            <Navigator />
          </LockProvider>
        </AuthProvider>
      </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

export default ObserveRoot.wrap(RootLayout);
