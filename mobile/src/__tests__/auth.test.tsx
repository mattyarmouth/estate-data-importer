import { act, render, screen, waitFor } from "@testing-library/react-native";
import { useEffect } from "react";
import { Text } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "../lib/auth";
import { ApiError } from "../lib/api";

jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));
const mockStore: Record<string, string | null> = {};
jest.mock("../lib/storage", () => ({
  storage: { get: async (k: string) => mockStore[k] ?? null, set: async (k: string, v: string | null) => { mockStore[k] = v; } },
}));
const mockApi = jest.fn();
const mockClear = jest.fn();
jest.mock("../lib/download", () => ({ clearDownloads: () => mockClear() }));
jest.mock("../lib/api", () => ({ ...jest.requireActual("../lib/api"), api: (...a: unknown[]) => mockApi(...a) }));

const seen: { auth?: ReturnType<typeof useAuth> } = {};
function Who({ onAuth }: { onAuth: (a: ReturnType<typeof useAuth>) => void }) {
  const a = useAuth();
  useEffect(() => onAuth(a));
  return <Text>{a.ready ? (a.signedIn ? `in as ${a.email} on ${a.server}` : "out") : "starting"}</Text>;
}
const start = () => render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Who onAuth={(a) => { seen.auth = a; }} /></AuthProvider></QueryClientProvider>);

beforeEach(() => { mockApi.mockReset(); mockStore["importer.token"] = "tok"; });

test("opening the app offline keeps the person signed in", async () => {
  mockApi.mockRejectedValue(new ApiError(0, "offline"));
  await start();
  await waitFor(() => expect(screen.getByText(/^in as/)).toBeTruthy());
});

test("an expired sign-in goes back to the sign-in screen", async () => {
  mockApi.mockRejectedValue(new ApiError(401, "Please sign in again."));
  await start();
  await waitFor(() => expect(screen.getByText("out")).toBeTruthy());
});

test("with no saved sign-in, the person is asked to sign in", async () => {
  mockStore["importer.token"] = null;
  await start();
  await waitFor(() => expect(screen.getByText("out")).toBeTruthy());
  expect(mockApi).not.toHaveBeenCalled();
});

test("signing in keeps the token, server and email; signing out forgets the token", async () => {
  mockStore["importer.token"] = null;
  await start();
  await waitFor(() => expect(screen.getByText("out")).toBeTruthy());
  mockApi.mockResolvedValueOnce({ token: "new-token" });
  await act(() => seen.auth!.signIn("importer.example ", " jo@agency.test ", "pw"));
  expect(mockApi).toHaveBeenCalledWith("/auth/login", { method: "POST", body: { email: "jo@agency.test", password: "pw", app: true, device_name: expect.any(String) } });
  expect(mockStore["importer.token"]).toBe("new-token");
  expect(mockStore["importer.server"]).toBe("https://importer.example");
  expect(screen.getByText("in as jo@agency.test on https://importer.example")).toBeTruthy();
  mockApi.mockResolvedValueOnce(null);
  await act(() => seen.auth!.signOut());
  expect(mockStore["importer.token"]).toBeNull();
  expect(screen.getByText("out")).toBeTruthy();
});

test("a server problem when the app opens doesn't sign the person out", async () => {
  mockApi.mockRejectedValue(new ApiError(503, "Down for a moment"));
  await start();
  await waitFor(() => expect(screen.getByText(/^in as/)).toBeTruthy());
});

test("signing out deletes downloaded files from the phone", async () => {
  mockApi.mockResolvedValue({ email: "jo@agency.test" });
  await start();
  await waitFor(() => expect(screen.getByText(/^in as/)).toBeTruthy());
  mockClear.mockReset();
  await act(() => seen.auth!.signOut());
  expect(mockClear).toHaveBeenCalled();
});
