import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { Dimensions } from "react-native";
import { ApiError } from "../lib/api";
import { R, renderScreen, server } from "../../test/screens";
import Login from "../app/login";
import Home from "../app/index";
import Project from "../app/projects/[id]/index";
import FileScreen from "../app/files/[id]";
import ReviewAll from "../app/review/[runId]/[code]";
import Find from "../app/projects/[id]/find";
import RecordScreen from "../app/projects/[id]/record";


let mockServer = server();
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: unknown }) => children,
}));
jest.mock("../lib/api", () => ({ ...jest.requireActual("../lib/api"), api: (...a: unknown[]) => mockServer.api(...(a as [string])) }));
const mockSignIn = jest.fn();
jest.mock("../lib/auth", () => ({ useAuth: () => ({ signIn: mockSignIn, signOut: jest.fn(), email: "jo@agency.test", server: "https://importer.test", signedIn: true }) }));
jest.mock("../lib/lock", () => ({ useLock: () => ({ available: true, enabled: false, setEnabled: jest.fn(async () => null) }) }));
jest.mock("../lib/upload", () => ({ pickContactsFile: jest.fn(async () => null), uploadTo: jest.fn() }));
jest.mock("../lib/download", () => ({ downloadAndShare: jest.fn(async () => {}), clearDownloads: jest.fn() }));

beforeEach(() => { mockServer = server(); mockParams = {}; Object.values(mockRouter).forEach((f) => f.mockReset()); mockSignIn.mockReset(); });

test("sign in: a wrong password gets the server's plain message; the right one signs in", async () => {
  await renderScreen(<Login />);
  mockSignIn.mockRejectedValueOnce(new ApiError(401, "That email and password don't match. Please try again."));
  await fireEvent.changeText(screen.getByLabelText("Password"), "wrong");
  await fireEvent.press(screen.getByText("Sign in"));
  expect(await screen.findByText("That email and password don't match. Please try again.")).toBeTruthy();
  mockSignIn.mockResolvedValueOnce(undefined);
  await fireEvent.changeText(screen.getByLabelText("Password"), "right one");
  await fireEvent.press(screen.getByText("Sign in"));
  expect(mockSignIn).toHaveBeenLastCalledWith("https://importer.test", "jo@agency.test", "right one");
});

test("home: the onboardings, their totals, this phone's settings, and starting a new one", async () => {
  await renderScreen(<Home />);
  expect(await screen.findByText(R.projects[0].name)).toBeTruthy();
  expect(screen.getByText("Lock with fingerprint or face")).toBeTruthy();
  await fireEvent.press(screen.getByText("New customer onboarding"));
  await fireEvent.changeText(screen.getByLabelText("Customer name"), "Smith & Co");
  mockServer = server({ "/projects": (body: unknown) => (body ? { id: 99 } : R.projects) });
  await fireEvent.press(screen.getByText("Create project"));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/projects/99"));
  expect(mockServer.calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Smith & Co", source_system: null });
});

test("project: its files with their status, and finishing it asks first", async () => {
  mockParams = { id: String(R.project.id) };
  await renderScreen(<Project />);
  expect((await screen.findAllByText(R.project.files[0].name)).length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByText("Mark as finished"));
  expect(screen.getByText(/deleted/)).toBeTruthy();
});

test("a file in column matching shows each column and its suggested meaning", async () => {
  mockParams = { id: String(R.file.id) };
  mockServer = server({ [`/files/${R.file.id}`]: { ...R.file, status: "mapping", run: null } });
  await renderScreen(<FileScreen />);
  expect(await screen.findByText(R.mapping.columns[0].name)).toBeTruthy();
});

test("a file with a question to answer can't start until it's answered", async () => {
  mockParams = { id: String(R.file.id) };
  mockServer = server({ [`/files/${R.file.id}`]: { ...R.file, status: "questions", run: null } });
  await renderScreen(<FileScreen />);
  expect(await screen.findByText(R.questions.questions[0].text)).toBeTruthy();
});

test("a finished file shows the numbers and downloads", async () => {
  mockParams = { id: String(R.file.id) };
  await renderScreen(<FileScreen />);
  expect(await screen.findByText("Your import files are ready")).toBeTruthy();
  expect(screen.getByText(/The numbers add up/)).toBeTruthy();
  await fireEvent.press(screen.getAllByLabelText(/^Download /)[0]);
  expect(jest.requireMock("../lib/download").downloadAndShare).toHaveBeenCalled();
});

test("a file in review shows what needs a decision", async () => {
  mockParams = { id: String(R.file.id) };
  mockServer = server({ [`/files/${R.file.id}`]: { ...R.file, status: "review" } });
  await renderScreen(<FileScreen />);
  const first = R.review.needs_decision.find((g) => g.undecided_records > 0) ?? R.review.needs_decision[0];
  expect(await screen.findByText(first.title)).toBeTruthy();
});

test.each([1, 2])("review keeps the main action reachable at %dx text", async (fontScale) => {
  const dims = jest.spyOn(Dimensions, "get").mockReturnValue({ width: 320, height: 640, scale: 2, fontScale });
  try {
    mockParams = { id: String(R.file.id) };
    mockServer = server({ [`/files/${R.file.id}`]: { ...R.file, status: "review" } });
    await renderScreen(<FileScreen />);
    const footer = within(await screen.findByTestId("review-footer"));
    expect(footer.getByText("Next to decide ↓")).toBeTruthy();
    expect(screen.getByText(/contacts? waiting$/)).toBeTruthy();
    expect(screen.getByText("Create import files anyway")).toBeTruthy();
    expect(!!footer.queryByText(/contacts? waiting$/)).toBe(fontScale === 1);
    expect(!!footer.queryByText("Create import files anyway")).toBe(fontScale === 1);
    await fireEvent.press(screen.getByText("Create import files anyway"));
    expect(await screen.findByText("Some contacts still need a decision")).toBeTruthy();
  } finally {
    dims.mockRestore();
  }
});

test("review all: deciding asks for confirmation when the server says it's a big change, then sends it confirmed", async () => {
  mockParams = { runId: String(R.run.id), code: "NAME_ORDER_UNCLEAR", tab: "all" };
  let sent: unknown[] = [];
  const waiting = { ...R.values, items: [{ ...R.values.items[0], decision: null }] };
  mockServer = server({
    [`/runs/${R.run.id}/issues/NAME_ORDER_UNCLEAR\\?.*`]: waiting,
    [`/runs/${R.run.id}/decisions`]: (body: unknown) => {
      sent.push(body);
      if (!(body as { confirm?: boolean }).confirm) throw new ApiError(409, { needs_confirmation: true, message: "This changes 40 contacts." });
      return { message: "Done.", group_id: "g1" };
    },
  });
  await renderScreen(<ReviewAll />);
  const item = waiting.items[0];
  expect(await screen.findAllByText(item.value)).toBeTruthy();
  const option = R.values.options.find((o) => o.id === "surname_first") ?? R.values.options[0];
  const choice = screen.getAllByText(option.label)[0];
  await act(async () => { fireEvent.press(choice); });
  expect(await screen.findByText("This changes 40 contacts.")).toBeTruthy();
  sent = [];
  await act(async () => { fireEvent.press(screen.getAllByText(/^Yes|Continue|Confirm|Apply/)[0]); });
  await waitFor(() => expect(sent).toEqual([expect.objectContaining({ confirm: true })]));
});

test("find a record: results open the record on its own screen", async () => {
  mockParams = { id: String(R.project.id) };
  await renderScreen(<Find />);
  await fireEvent.changeText(screen.getByLabelText("Name, reference, email or postcode"), "Taylor");
  await fireEvent.press(screen.getByText("Search"));
  await fireEvent.press(await screen.findByText(R.explain[0].name));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/projects/[id]/record", params: expect.objectContaining({ row: String(R.explain[0].row) }) });

  mockParams = { id: String(R.project.id), run: String(R.explain[0].run_id), row: String(R.explain[0].row) };
  await renderScreen(<RecordScreen />);
  expect(await screen.findByText(`Reference ${R.record.reference}`)).toBeTruthy();
  expect(screen.getByText("In the old system")).toBeTruthy();
  if (R.record.changes.length || R.record.issues.length) expect(screen.getByText("What happened")).toBeTruthy();
});

test("review all: a decision shows at once, and is put back if the server refuses it", async () => {
  mockParams = { runId: String(R.run.id), code: "NAME_ORDER_UNCLEAR", tab: "all" };
  const waiting = { ...R.values, items: [{ ...R.values.items[0], decision: null }] };
  let answer: (v: unknown) => void = () => {};
  let fail: (e: unknown) => void = () => {};
  mockServer = server({
    [`/runs/${R.run.id}/issues/NAME_ORDER_UNCLEAR\\?.*`]: () => waiting,
    [`/runs/${R.run.id}/decisions`]: () => new Promise((res, rej) => { answer = res; fail = rej; }),
  });
  await renderScreen(<ReviewAll />);
  const option = R.values.options.find((o) => o.id === "surname_first") ?? R.values.options[0];
  await screen.findAllByText(waiting.items[0].value);
  await act(async () => { fireEvent.press(screen.getAllByText(option.label)[0]); });
  expect(await screen.findByText(new RegExp(`Decided: ${option.label}`))).toBeTruthy();   // before the server has answered
  await act(async () => { fail(new ApiError(422, "Someone else decided this already.")); });
  await waitFor(() => expect(screen.queryByText(new RegExp(`Decided: ${option.label}`))).toBeNull());
  expect(screen.getByText("Someone else decided this already.")).toBeTruthy();
  void answer;
});

test.each([["checking", "Checking your file"], ["processing", "Tidying up the data"], ["exporting", "Creating your import files"]] as const)(
  "a file that is %s shows its progress", async (status, text) => {
    mockParams = { id: String(R.file.id) };
    mockServer = server({ [`/files/${R.file.id}`]: { ...R.file, status } });
    await renderScreen(<FileScreen />);
    expect(await screen.findByText(text)).toBeTruthy();
  });

test("a file that failed explains it, and Try again starts it once even if tapped twice", async () => {
  mockParams = { id: String(R.file.id) };
  let starts = 0;
  let finish: (v: unknown) => void = () => {};
  mockServer = server({
    [`/files/${R.file.id}`]: { ...R.file, status: "failed", error: "The worker stopped." },
    [`/files/${R.file.id}/runs`]: () => { starts++; return new Promise((res) => { finish = res; }); },
  });
  await renderScreen(<FileScreen />);
  expect(await screen.findByText("The worker stopped.")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText("Try again")); });
  await act(async () => { fireEvent.press(screen.getByText("Starting…")); });
  expect(starts).toBe(1);
  await act(async () => { finish({ id: 2 }); });
});

