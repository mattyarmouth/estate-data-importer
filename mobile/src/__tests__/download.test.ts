import { clearDownloads, downloadAndShare } from "../lib/download";
import { configure, setUnauthorisedHandler } from "../lib/api";

const mockDownload = jest.fn();
const mockShare = jest.fn();
const mockCanShare = jest.fn();
jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: () => mockCanShare(), shareAsync: (...a: unknown[]) => mockShare(...a) }));
const mockDir = { exists: true, delete: jest.fn(), create: jest.fn() };
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache/" } },
  Directory: jest.fn().mockImplementation(() => mockDir),
  File: Object.assign(jest.fn().mockImplementation((_d: unknown, name: string) => ({ name })), {
    downloadFileAsync: (...a: unknown[]) => mockDownload(...a),
  }),
}));

let mockProbe: jest.Mock;
const mockOut = jest.fn();
beforeEach(() => {
  mockProbe = jest.fn().mockRejectedValue(new TypeError("offline"));
  global.fetch = mockProbe;
  mockOut.mockReset();
  [mockDownload, mockShare, mockCanShare, mockDir.delete, mockDir.create].forEach((m) => m.mockReset());
  mockCanShare.mockResolvedValue(true);
  configure("https://importer.test", "tok");
});

test("downloads with the sign-in token, reports progress, then opens the share sheet", async () => {
  mockDownload.mockResolvedValue({ uri: "file:///cache/import.csv" });
  const progress = jest.fn();
  await downloadAndShare(9, "import file.csv", { onProgress: progress });
  const [url, , opts] = mockDownload.mock.calls[0];
  expect(url).toBe("https://importer.test/api/exports/9/download/import%20file.csv");
  expect(opts.headers).toMatchObject({ Authorization: "Bearer tok" });
  opts.onProgress({ bytesWritten: 1, totalBytes: 4 });
  expect(progress).toHaveBeenCalledWith(0.25);
  expect(mockShare).toHaveBeenCalledWith("file:///cache/import.csv", expect.objectContaining({ mimeType: "text/csv" }));
});

test("a cancelled download says so rather than blaming the connection", async () => {
  const ctl = new AbortController();
  mockDownload.mockImplementation(() => { ctl.abort(); return Promise.reject(new Error("aborted")); });
  await expect(downloadAndShare(9, "a.csv", { signal: ctl.signal })).rejects.toThrow("Download cancelled.");
  expect(mockShare).not.toHaveBeenCalled();
});

test("a failed download and a phone that can't share are explained", async () => {
  mockDownload.mockRejectedValue(new Error("socket"));
  await expect(downloadAndShare(9, "a.csv")).rejects.toThrow("The download didn't finish");
  mockDownload.mockResolvedValue({ uri: "file:///x" });
  mockCanShare.mockResolvedValue(false);
  await expect(downloadAndShare(9, "report.html")).rejects.toThrow("Sharing isn't available");
});

test("files shared earlier are cleared before the next download, and when the app starts", async () => {
  mockDownload.mockResolvedValue({ uri: "file:///cache/downloads/a.csv" });
  await downloadAndShare(9, "a.csv");
  expect(mockDir.delete).toHaveBeenCalledTimes(1);
  expect(mockDir.create).toHaveBeenCalledWith({ intermediates: true, idempotent: true });
  clearDownloads();
  expect(mockDir.delete).toHaveBeenCalledTimes(2);
});

test("a failed download says why: signed out, file deleted, or a server problem", async () => {
  setUnauthorisedHandler(mockOut);
  mockDownload.mockRejectedValue(new Error("HTTP error"));
  mockProbe.mockResolvedValueOnce({ status: 401 });
  await expect(downloadAndShare(9, "a.csv")).rejects.toThrow("Your sign-in has ended");
  expect(mockOut).toHaveBeenCalled();
  expect(mockProbe.mock.calls[0][1].headers).toMatchObject({ Range: "bytes=0-0", Authorization: "Bearer tok" });
  mockProbe.mockResolvedValueOnce({ status: 410 });
  await expect(downloadAndShare(9, "a.csv")).rejects.toThrow("isn't available any more");
  mockProbe.mockResolvedValueOnce({ status: 503 });
  await expect(downloadAndShare(9, "a.csv")).rejects.toThrow("The server had a problem");
});
