import { fireEvent, render, screen } from "@testing-library/react-native";
import { ErrorView } from "../components/ErrorView";
import { ApiError } from "../lib/api";

jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));

test("shows the plain reason, retries, and reveals the technical detail on request", async () => {
  const retry = jest.fn();
  await render(<ErrorView error={new ApiError(0, "Couldn't connect.", "GET /projects failed before a reply")} onRetry={retry} />);
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
  expect(screen.queryByText("GET /projects failed before a reply")).toBeNull();
  await fireEvent.press(screen.getByText("Try again"));
  expect(retry).toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Details"));
  expect(screen.getByText("GET /projects failed before a reply")).toBeTruthy();
});

test("a non-API failure uses the screen's own wording", async () => {
  await render(<ErrorView error={new Error("x")} fallback="We couldn't load the review." />);
  expect(screen.getByText("We couldn't load the review.")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});
