import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
import * as Device from "expo-device";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, configure, LoginReply, currentSession, DEFAULT_SERVER, normaliseServer, setUnauthorisedHandler } from "./api";
import { storage } from "./storage";
import { clearDownloads } from "./download";

type Auth = {
  ready: boolean; signedIn: boolean; email: string | null; server: string;
  signIn: (server: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};
const AuthCtx = createContext<Auth | null>(null);
export const useAuth = () => useContext(AuthCtx)!;

const K_TOKEN = "importer.token", K_SERVER = "importer.server", K_EMAIL = "importer.email";

/** What the website's "Where you're signed in" list calls this phone: its own name if it has one ("Jo's Pixel"). */
export function thisDeviceName(): string {
  if (Platform.OS === "web") return "Phone app (web preview)";
  return (Device.deviceName || [Device.manufacturer, Device.modelName].filter(Boolean).join(" ") || "A phone").slice(0, 100);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [server, setServer] = useState(DEFAULT_SERVER);

  const forget = useCallback(async () => {
    configure(currentSession().server, null);
    await storage.set(K_TOKEN, null);
    clearDownloads();   // no customer files left behind once signed out
    setSignedIn(false);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorisedHandler(() => { forget(); });
    (async () => {
      const [token, saved, savedEmail] = await Promise.all([storage.get(K_TOKEN), storage.get(K_SERVER), storage.get(K_EMAIL)]);
      const srv = saved || DEFAULT_SERVER;
      setServer(srv);
      setEmail(savedEmail);
      configure(srv, token);
      if (token) {
        try {
          await api("/auth/me", { timeoutMs: 8000 });
          setSignedIn(true);
        } catch (e) {
          // Expired (401): the handler has already cleared it. Anything else – offline, a slow or briefly broken
          // server – isn't a reason to sign out: stay signed in and let the screens show what's wrong.
          if (!(e instanceof ApiError && e.status === 401)) setSignedIn(true);
        }
      }
      setReady(true);
    })();
  }, [forget]);

  const signIn = async (srv: string, mail: string, password: string) => {
    const s = normaliseServer(srv || DEFAULT_SERVER);
    configure(s, null);
    const r = await api<LoginReply>("/auth/login", { method: "POST", body: { email: mail.trim(), password, app: true, device_name: thisDeviceName() } });
    if (!r.token) throw new ApiError(500, "The server didn't give this app a sign-in. Is it the right address?", "login reply had no token");
    configure(s, r.token);
    await Promise.all([storage.set(K_TOKEN, r.token), storage.set(K_SERVER, s), storage.set(K_EMAIL, mail.trim())]);
    setServer(s);
    setEmail(mail.trim());
    setSignedIn(true);
  };

  const signOut = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    await forget();
  };

  return <AuthCtx.Provider value={{ ready, signedIn, email, server, signIn, signOut }}>{children}</AuthCtx.Provider>;
}
