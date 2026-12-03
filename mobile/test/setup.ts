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
