import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "@/lib/auth";
import { C, Loading } from "@/components/ui";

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

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <StatusBar style="dark" />
          <Navigator />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
