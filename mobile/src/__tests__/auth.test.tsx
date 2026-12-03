import { act, render, screen, waitFor } from "@testing-library/react-native";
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
jest.mock("../lib/api", () => ({ ...jest.requireActual("../lib/api"), api: (...a: unknown[]) => mockApi(...a) }));

let auth: ReturnType<typeof useAuth>;
function Who() {
  auth = useAuth();
  return <Text>{auth.ready ? (auth.signedIn ? `in as ${auth.email} on ${auth.server}` : "out") : "starting"}</Text>;
}
const start = () => render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Who /></AuthProvider></QueryClientProvider>);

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
  await act(() => auth.signIn("importer.example ", " jo@agency.test ", "pw"));
  expect(mockApi).toHaveBeenCalledWith("/auth/login", { method: "POST", body: { email: "jo@agency.test", password: "pw", app: true } });
  expect(mockStore["importer.token"]).toBe("new-token");
  expect(mockStore["importer.server"]).toBe("https://importer.example");
  expect(screen.getByText("in as jo@agency.test on https://importer.example")).toBeTruthy();
  mockApi.mockResolvedValueOnce(null);
  await act(() => auth.signOut());
  expect(mockStore["importer.token"]).toBeNull();
  expect(screen.getByText("out")).toBeTruthy();
});
