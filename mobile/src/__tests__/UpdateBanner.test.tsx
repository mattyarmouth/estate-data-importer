import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as Updates from "expo-updates";
import { UpdateBanner } from "../components/UpdateBanner";

jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const show = () => render(<SafeAreaProvider initialMetrics={metrics}><UpdateBanner /></SafeAreaProvider>);

test("nothing shows until an update has downloaded", async () => {
  await show();
  expect(screen.queryByText("An update to the app is ready.")).toBeNull();
});

test("a downloaded update offers a restart", async () => {
  jest.spyOn(Updates, "useUpdates").mockReturnValue({ isUpdatePending: true } as ReturnType<typeof Updates.useUpdates>);
  await show();
  await fireEvent.press(screen.getByText("Restart now"));
  expect(Updates.reloadAsync).toHaveBeenCalled();
});
