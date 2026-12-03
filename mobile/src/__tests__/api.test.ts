import { api, ApiError, configure, errorDetails, errorText, OFFLINE_TEXT, setUnauthorisedHandler } from "../lib/api";

jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));

const json = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, headers: { get: () => "application/json" }, json: async () => body }) as unknown as Response;

/** Resolves to the error a call fails with (and fails the test if it succeeds). */
const failure = (p: Promise<unknown>): Promise<ApiError> => p.then(() => { throw new Error("expected the call to fail"); }, (x: ApiError) => x);

let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock;
  configure("https://importer.test", "tok");
});
afterEach(() => jest.useRealTimers());

test("sends JSON with the token and returns the reply", async () => {
  fetchMock.mockResolvedValue(json(200, { ok: true }));
  await expect(api("/things", { method: "POST", body: { a: 1 } })).resolves.toEqual({ ok: true });
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("https://importer.test/api/things");
  expect(init.headers).toMatchObject({ Authorization: "Bearer tok", "Content-Type": "application/json" });
  expect(init.body).toBe('{"a":1}');
});

test("the server's own reason is shown, with what failed kept for support", async () => {
  fetchMock.mockResolvedValue(json(422, { detail: "That file is empty." }));
  const e = await failure(api("/files/3"));
  expect(e).toBeInstanceOf(ApiError);
  expect(errorText(e)).toBe("That file is empty.");
  expect(errorDetails(e)).toBe("GET /files/3 → HTTP 422");
  expect(e.unreachable).toBe(false);
});

test("no connection says so in plain words and is marked unreachable", async () => {
  fetchMock.mockRejectedValue(new TypeError("Network request failed"));
  const e = await failure(api("/projects"));
  expect(e.message).toBe(OFFLINE_TEXT);
  expect(e.unreachable).toBe(true);
  expect(errorDetails(e)).toContain("GET /projects failed before a reply – TypeError: Network request failed");
});

test("a slow server times out instead of spinning for ever", async () => {
  jest.useFakeTimers();
  fetchMock.mockImplementation((_u, init: RequestInit) => new Promise((_, reject) => {
    init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
  }));
  const p = failure(api("/slow", { timeoutMs: 1000 }));
  jest.advanceTimersByTime(1001);
  const e = await p;
  expect(e.message).toMatch(/took too long/);
  expect(errorDetails(e)).toBe("GET /slow timed out");
});

test("an expired sign-in tells the app, but a wrong password at sign-in doesn't", async () => {
  const onOut = jest.fn();
  setUnauthorisedHandler(onOut);
  fetchMock.mockResolvedValue(json(401, { detail: "Please sign in again." }));
  await api("/auth/login", { method: "POST", body: {} }).catch(() => {});
  expect(onOut).not.toHaveBeenCalled();
  await api("/projects").catch(() => {});
  expect(onOut).toHaveBeenCalledTimes(1);
});

test("unknown errors fall back to a friendly message", () => {
  expect(errorText(new Error("boom"), "Nope.")).toBe("Nope.");
  expect(errorDetails(new Error("boom"))).toBe("Error: boom");
});
