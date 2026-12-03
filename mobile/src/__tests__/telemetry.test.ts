import { Observe } from "expo-observe";
import { failed } from "../lib/telemetry";
import { ApiError } from "../lib/api";

jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));

beforeEach(() => (Observe.logEvent as jest.Mock).mockReset());

test("only the action and status are reported – never the server's message", () => {
  failed("decision", new ApiError(422, "We still can't read 'Mrs J Smith'"));
  expect(Observe.logEvent).toHaveBeenCalledWith("decision.failed", { severity: "warn", attributes: { status: 422 } });
  expect(JSON.stringify((Observe.logEvent as jest.Mock).mock.calls)).not.toContain("Smith");
  failed("upload", new Error("boom"));
  expect(Observe.logEvent).toHaveBeenLastCalledWith("upload.failed", { severity: "error", attributes: { status: -1 } });
});

test("something the person cancelled isn't a failure", () => {
  failed("download", new ApiError(0, "Download cancelled.", "cancelled by the user"));
  expect(Observe.logEvent).not.toHaveBeenCalled();
});
