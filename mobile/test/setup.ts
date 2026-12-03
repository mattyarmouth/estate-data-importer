// Native modules that have no JavaScript fallback in tests.
jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
jest.mock("expo-observe", () => ({
  Observe: { configure: jest.fn(), reportError: jest.fn(), logEvent: jest.fn() },
  ObserveRoot: { wrap: (c: unknown) => c },
  ObserveInteractiveMarker: () => null,
  useObserve: () => ({ markInteractive: jest.fn() }),
}));
jest.mock("expo-haptics", () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: "success", Error: "error" },
}));
jest.mock("expo-screen-capture", () => ({
  preventScreenCaptureAsync: jest.fn(() => Promise.resolve()),
  allowScreenCaptureAsync: jest.fn(() => Promise.resolve()),
  enableAppSwitcherProtectionAsync: jest.fn(() => Promise.resolve()),
  disableAppSwitcherProtectionAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock("expo-network", () => ({
  useNetworkState: () => ({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.mock("expo-updates", () => ({
  isEnabled: false,
  useUpdates: () => ({ isUpdatePending: false }),
  checkForUpdateAsync: jest.fn(async () => ({ isAvailable: false })),
  fetchUpdateAsync: jest.fn(async () => ({})),
  reloadAsync: jest.fn(async () => {}),
}));
