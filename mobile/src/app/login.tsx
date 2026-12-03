import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "@/lib/auth";
import { DEFAULT_SERVER, errorText } from "@/lib/api";
import { Alert, Button, C, Field, T } from "@/components/ui";
import { ObserveInteractiveMarker } from "expo-observe";

export default function Login() {
  const { signIn, email: lastEmail, server: lastServer } = useAuth();
  const [email, setEmail] = useState(lastEmail ?? "");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState(lastServer || DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(!DEFAULT_SERVER);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(server, email, password);
    } catch (e) {
      setError(errorText(e, "We couldn't sign you in. Please try again."));
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 24 }} keyboardShouldPersistTaps="handled">
          <ObserveInteractiveMarker />
          <View style={{ alignItems: "center", gap: 12 }}>
            <View style={{ width: 56, height: 56, borderRadius: 14, backgroundColor: C.brand, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: "#fff", fontSize: 28, fontWeight: "700" }} accessibilityElementsHidden>⇧</Text>
            </View>
            <Text style={T.h1} accessibilityRole="header">Data Importer</Text>
            <Text style={[T.body, { textAlign: "center" }]}>Sign in to check and tidy your customers' contacts.</Text>
          </View>
          <View style={{ gap: 16, backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 20 }}>
            <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" testID="email" />
            <Field label="Password" value={password} onChangeText={setPassword} secure autoComplete="current-password" onSubmit={submit} testID="password" />
            {showServer && (
              <Field label="Server" value={server} onChangeText={setServer} keyboardType="url" autoComplete="url"
                hint="The web address of your importer, e.g. importer.yourcompany.co.uk" />
            )}
            {error && <Alert kind="error">{error}</Alert>}
            <Button title={busy ? "Signing in…" : "Sign in"} onPress={submit} disabled={busy || !email.trim() || !password} full testID="sign-in" />
          </View>
          {!showServer && (
            <Pressable onPress={() => setShowServer(true)} accessibilityRole="button" style={{ alignSelf: "center", padding: 12 }}>
              <Text style={[T.small, { color: C.brandDark, fontWeight: "600" }]}>Use a different server</Text>
            </Pressable>
          )}
        </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}
