import { pickContactsFile, uploadTo } from "../lib/upload";
import { configure } from "../lib/api";

const mockUpload = jest.fn();
const mockCopy = jest.fn(() => Promise.resolve());
const mockMove = jest.fn(() => Promise.resolve());
const mockDelete = jest.fn();
jest.mock("expo-constants", () => ({ expoConfig: { extra: { apiUrl: "https://importer.test" } } }));
const mockPick = jest.fn();
jest.mock("expo-document-picker", () => ({ getDocumentAsync: (...a: unknown[]) => mockPick(...a) }));
jest.mock("expo-file-system", () => ({
  UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  Paths: { cache: { uri: "file:///cache/" } },
  Directory: jest.fn().mockImplementation(() => ({ create: jest.fn(), delete: mockDelete })),
  File: jest.fn().mockImplementation((...parts: unknown[]) => ({ parts, exists: true, copy: mockCopy, move: mockMove, upload: mockUpload, delete: mockDelete })),
}));

const picked = { name: "contacts export.csv", size: 10, uri: "file:///cache/DocumentPicker/abc.csv", mimeType: "text/csv" };

beforeEach(() => { mockUpload.mockReset(); mockDelete.mockReset(); mockMove.mockClear(); mockCopy.mockClear(); configure("https://importer.test", "tok123"); });

test("on a phone the file is streamed by the native uploader, keeping its name, with the sign-in token", async () => {
  mockUpload.mockResolvedValue({ status: 200, body: '{"id": 42}', headers: {} });
  const progress = jest.fn();
  await expect(uploadTo(7, picked, { onProgress: progress })).resolves.toEqual({ id: 42 });
  const [url, opts] = mockUpload.mock.calls[0];
  expect(url).toBe("https://importer.test/api/projects/7/files");
  expect(opts).toMatchObject({ httpMethod: "POST", uploadType: 1, fieldName: "file", mimeType: "text/csv" });
  expect(opts.headers).toMatchObject({ Authorization: "Bearer tok123", "X-Requested-With": "importer" });
  expect(mockMove).toHaveBeenCalled();
  expect(mockCopy).not.toHaveBeenCalled();
  opts.onProgress({ bytesSent: 5, totalBytes: 10 });
  expect(progress).toHaveBeenCalledWith(0.5);
});

test("the server's reason is shown when it refuses the file", async () => {
  mockUpload.mockResolvedValue({ status: 422, body: '{"detail": "That file is empty."}', headers: {} });
  await expect(uploadTo(7, picked)).rejects.toThrow("That file is empty.");
});

test("a dropped connection says so", async () => {
  mockUpload.mockRejectedValue(new Error("socket closed"));
  await expect(uploadTo(7, picked)).rejects.toThrow("The upload didn't finish");
});

test("the picker's copy is moved (not copied), and nothing is left behind afterwards", async () => {
  mockUpload.mockResolvedValue({ status: 200, body: '{"id": 1}', headers: {} });
  await uploadTo(7, picked);
  expect(mockMove).toHaveBeenCalledTimes(1);
  expect(mockDelete).toHaveBeenCalled();
});

test("a file that can't be moved is copied instead", async () => {
  mockMove.mockRejectedValueOnce(new Error("different volume"));
  mockUpload.mockResolvedValue({ status: 200, body: '{"id": 2}', headers: {} });
  await expect(uploadTo(7, picked)).resolves.toEqual({ id: 2 });
  expect(mockCopy).toHaveBeenCalledTimes(1);
});

test("cancelling passes the signal to the uploader and reports a cancel, not a connection problem", async () => {
  const ctl = new AbortController();
  mockUpload.mockImplementation(() => { ctl.abort(); return Promise.reject(new Error("AbortError")); });
  await expect(uploadTo(7, picked, { signal: ctl.signal })).rejects.toThrow("Upload cancelled.");
  expect(mockUpload.mock.calls[0][1].signal).toBe(ctl.signal);
});

test("picking: cancelled, a file we can't read, a file that's too big, and a good one", async () => {
  mockPick.mockResolvedValueOnce({ canceled: true, assets: null });
  expect(await pickContactsFile()).toBeNull();
  mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ name: "photo.jpg", size: 10, uri: "u" }] });
  expect(await pickContactsFile()).toEqual({ error: expect.stringContaining("isn't a file we can read") });
  mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ name: "big.csv", size: 300 * 1024 * 1024, uri: "u" }] });
  expect(await pickContactsFile()).toEqual({ error: expect.stringContaining("over 200 MB") });
  mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ name: "c.xlsx", size: 5, uri: "u", mimeType: null }] });
  expect(await pickContactsFile()).toMatchObject({ name: "c.xlsx", size: 5, uri: "u", mimeType: "text/csv" });
});

test("a file the phone can't read is explained as that, not as a connection problem", async () => {
  mockMove.mockRejectedValueOnce(new Error("moving failed"));
  mockCopy.mockRejectedValueOnce(new Error("Permission denied"));
  await expect(uploadTo(7, picked)).rejects.toThrow("This phone couldn't read that file");
  expect(mockUpload).not.toHaveBeenCalled();
  mockUpload.mockRejectedValueOnce(new Error("File does not exist"));
  const e = await uploadTo(7, picked).catch((x) => x);
  expect(e.message).toMatch(/couldn't read that file/);
  expect(e.technical).toContain("File does not exist");   // shown under "Details", for support
});
