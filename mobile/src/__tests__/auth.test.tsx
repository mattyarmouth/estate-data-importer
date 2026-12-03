import { render, screen, waitFor } from "@testing-library/react-native";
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

function Who() {
  const a = useAuth();
  return <Text>{a.ready ? (a.signedIn ? "in" : "out") : "starting"}</Text>;
}
const start = () => render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Who /></AuthProvider></QueryClientProvider>);

beforeEach(() => { mockApi.mockReset(); mockStore["importer.token"] = "tok"; });

test("opening the app offline keeps the person signed in", async () => {
  mockApi.mockRejectedValue(new ApiError(0, "offline"));
  await start();
  await waitFor(() => expect(screen.getByText("in")).toBeTruthy());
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
