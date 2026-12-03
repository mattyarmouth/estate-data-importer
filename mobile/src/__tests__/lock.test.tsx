import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useEffect } from "react";
import { AppState, Text } from "react-native";
import { LockProvider, RELOCK_AFTER_MS, useLock } from "../lib/lock";
import { Sheet } from "../components/ui";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockAuth = jest.fn();
const mockStore: Record<string, string | null> = {};
const mockSignOut = jest.fn();
jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));
jest.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => mockStore.enrolled !== "no",
  authenticateAsync: (...a: unknown[]) => mockAuth(...a),
}));
jest.mock("../lib/storage", () => ({
  storage: { get: async (k: string) => mockStore[k] ?? null, set: async (k: string, v: string | null) => { mockStore[k] = v; } },
}));
jest.mock("../lib/auth", () => ({ useAuth: () => ({ signedIn: true, signOut: mockSignOut }) }));

let appState: (s: string) => void = () => {};
jest.spyOn(AppState, "addEventListener").mockImplementation((_e, fn) => { appState = fn as (s: string) => void; return { remove: jest.fn() }; });

const seen: { lock?: ReturnType<typeof useLock> } = {};
function Probe({ onLock }: { onLock: (l: ReturnType<typeof useLock>) => void }) {
  const l = useLock();
  useEffect(() => onLock(l));
  return <Text>{`lock ${l.enabled ? "on" : "off"}`}</Text>;
}
const start = () => render(<LockProvider><Probe onLock={(l) => { seen.lock = l; }} /></LockProvider>);

beforeEach(() => {
  mockAuth.mockReset(); mockSignOut.mockReset();
  for (const k of Object.keys(mockStore)) delete mockStore[k];
  mockStore["importer.token"] = "tok";
});

test("off by default: no prompt", async () => {
  await start();
  await waitFor(() => expect(screen.getByText("lock off")).toBeTruthy());
  expect(seen.lock!.available).toBe(true);
  expect(mockAuth).not.toHaveBeenCalled();
});

test("turning it on needs a fingerprint first; then opening the app asks for one", async () => {
  mockAuth.mockResolvedValueOnce({ success: false });
  await start();
  await waitFor(() => expect(screen.getByText("lock off")).toBeTruthy());
  let note: string | null = null;
  await act(async () => { note = await seen.lock!.setEnabled(true); });
  expect(note).toMatch(/nothing changed/);
  expect(mockStore["importer.lock"]).toBeUndefined();
  mockAuth.mockResolvedValueOnce({ success: true });
  await act(async () => { note = await seen.lock!.setEnabled(true); });
  expect(note).toBeNull();
  expect(mockStore["importer.lock"]).toBe("1");
  // while it's on, no screenshots and a blurred app switcher
  expect(jest.requireMock("expo-screen-capture").preventScreenCaptureAsync).toHaveBeenCalledWith("lock");
});

test("when on, the app opens locked until unlocked, and locks again after a minute away", async () => {
  mockStore["importer.lock"] = "1";
  mockAuth.mockResolvedValueOnce({ success: false });
  await start();
  await waitFor(() => expect(screen.getByText("Data Importer is locked")).toBeTruthy());
  mockAuth.mockResolvedValueOnce({ success: true });
  await fireEvent.press(screen.getByText("Unlock"));
  await waitFor(() => expect(screen.queryByText("Data Importer is locked")).toBeNull());

  const clock = jest.spyOn(Date, "now");
  try {
    clock.mockReturnValue(1_000_000);
    await act(async () => appState("background"));
    clock.mockReturnValue(1_010_000);
    await act(async () => appState("active"));
    expect(screen.queryByText("Data Importer is locked")).toBeNull();          // back quickly: no prompt
    await act(async () => appState("background"));
    clock.mockReturnValue(1_020_000 + RELOCK_AFTER_MS);
    mockAuth.mockResolvedValueOnce({ success: false });
    await act(async () => appState("active"));
  } finally {
    clock.mockRestore();
  }
  expect(screen.getByText("Data Importer is locked")).toBeTruthy();
  await fireEvent.press(screen.getByText("Sign out instead"));
  expect(mockSignOut).toHaveBeenCalled();
});

test("a phone with no fingerprint or face set up doesn't offer it", async () => {
  mockStore.enrolled = "no";
  mockStore["importer.lock"] = "1";
  await start();
  await waitFor(() => expect(screen.getByText("lock off")).toBeTruthy());
  expect(seen.lock!.available).toBe(false);
  expect(mockAuth).not.toHaveBeenCalled();
});

test("an open sheet closes while the app is locked, so nothing can sit on top of the lock", async () => {
  mockStore["importer.lock"] = "1";
  mockAuth.mockResolvedValue({ success: false });
  const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LockProvider><Sheet open title="Customer details" onClose={() => {}}><Text>Mrs Jane Doe, 07700 900111</Text></Sheet></LockProvider>
    </SafeAreaProvider>,
  );
  await waitFor(() => expect(screen.getByText("Data Importer is locked")).toBeTruthy());
  expect(screen.queryByText("Mrs Jane Doe, 07700 900111")).toBeNull();
  mockAuth.mockResolvedValueOnce({ success: true });
  await fireEvent.press(screen.getByText("Unlock"));
  await waitFor(() => expect(screen.getByText("Mrs Jane Doe, 07700 900111")).toBeTruthy());
});
