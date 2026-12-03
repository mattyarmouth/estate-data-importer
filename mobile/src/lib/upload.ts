import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths, UploadType } from "expo-file-system";
import { api, ApiError, authHeaders, currentSession, notifyUnauthorised } from "./api";

export const MAX_UPLOAD_MB = 200; // matches the server limit
const OK = /\.(csv|tsv|txt|xlsx|xlsm)$/i;

export type Picked = { name: string; size: number | null; uri: string; mimeType: string; webFile?: globalThis.File };

/** Let the person pick a contacts file from Files, iCloud Drive, Google Drive, email attachments… */
export async function pickContactsFile(): Promise<Picked | null | { error: string }> {
  const r = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false, base64: false });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0];
  if (!OK.test(a.name)) return { error: `"${a.name}" isn't a file we can read. Choose a CSV or Excel (.xlsx) file.` };
  if (a.size && a.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return { error: `This file is over ${MAX_UPLOAD_MB} MB, which is more than the importer accepts. Ask the customer to export it in parts (for example, by year).` };
  }
  return { name: a.name, size: a.size ?? null, uri: a.uri, mimeType: a.mimeType || "text/csv", webFile: a.file };
}

/**
 * Sends the file to the project. On phones the file is streamed from disk by the native uploader
 * (Expo's fetch can't send React Native's `{ uri }` form parts, and reading a big file into memory
 * first would be slow). The copy is named after the original, because the server shows that name.
 */
export async function uploadTo(projectId: number | string, file: Picked, onProgress?: (fraction: number) => void) {
  const path = `/projects/${projectId}/files`;
  if (Platform.OS === "web") {
    const form = new FormData();
    form.append("file", file.webFile!);
    return api<{ id: number }>(path, { method: "POST", form });
  }

  const dir = new Directory(Paths.cache, `upload-${Date.now()}`);
  try {
    dir.create({ intermediates: true });
    const named = new File(dir, file.name);
    new File(file.uri).copy(named);
    let res;
    try {
      res = await named.upload(`${currentSession().server}/api${path}`, {
        httpMethod: "POST", uploadType: UploadType.MULTIPART, fieldName: "file", mimeType: file.mimeType,
        headers: authHeaders(),
        onProgress: ({ bytesSent, totalBytes }) => { if (totalBytes > 0) onProgress?.(bytesSent / totalBytes); },
      });
    } catch {
      throw new ApiError(0, "The upload didn't finish. Check your connection and try again.");
    }
    let data: any = null;
    try { data = JSON.parse(res.body); } catch { /* not JSON */ }
    if (res.status === 401) notifyUnauthorised();
    if (res.status < 200 || res.status >= 300) throw new ApiError(res.status, data?.detail ?? "The upload failed. Please try again.");
    return data as { id: number };
  } finally {
    try { dir.delete(); } catch { /* the cache is cleared by the system anyway */ }
  }
}
