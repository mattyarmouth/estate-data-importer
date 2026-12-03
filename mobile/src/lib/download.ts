import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { ApiError, authHeaders, currentSession, notifyUnauthorised } from "./api";
import type { TransferOptions } from "./upload";

/** Downloaded import files are only kept until they've been shared: contact lists shouldn't pile up on the phone. */
const downloads = () => new Directory(Paths.cache, "downloads");
export function clearDownloads() {
  if (Platform.OS === "web") return;
  try { const d = downloads(); if (d.exists) d.delete(); } catch { /* the system clears the cache anyway */ }
}

/** Downloads one import file and opens the share sheet, so it can be saved to Files, emailed, or sent to a laptop. */
export async function downloadAndShare(exportId: number, name: string, { onProgress, signal }: TransferOptions = {}) {
  const url = `${currentSession().server}/api/exports/${exportId}/download/${encodeURIComponent(name)}`;
  const mimeType = name.endsWith(".html") ? "text/html" : "text/csv";
  if (Platform.OS === "web") {
    const res = await fetch(url, { headers: authHeaders(), signal });
    if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.detail ?? "The download failed.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob());
    a.download = name;
    a.click();
    return;
  }
  clearDownloads();   // anything shared earlier has been handed over by now
  const dir = downloads();
  dir.create({ intermediates: true, idempotent: true });
  let file: File;
  try {
    file = await File.downloadFileAsync(url, new File(dir, name), {
      headers: authHeaders(), idempotent: true, signal,
      onProgress: ({ bytesWritten, totalBytes }) => { if (totalBytes > 0) onProgress?.(bytesWritten / totalBytes); },
    });
  } catch (e) {
    if (signal?.aborted) throw new ApiError(0, "Download cancelled.", "cancelled by the user");
    throw await whyDownloadFailed(url, e);
  }
  if (!(await Sharing.isAvailableAsync())) throw new ApiError(0, "Sharing isn't available on this device.");
  await Sharing.shareAsync(file.uri, {
    mimeType, dialogTitle: name, UTI: name.endsWith(".html") ? "public.html" : "public.comma-separated-values-text",
  });
}

/** The native downloader doesn't say why it failed, so ask the server (for one byte) and explain properly. */
async function whyDownloadFailed(url: string, e: unknown): Promise<ApiError> {
  const technical = `download failed – ${e instanceof Error ? e.message : String(e)}`;
  let status = 0;
  try { status = (await fetch(url, { headers: { ...authHeaders(), Range: "bytes=0-0" } })).status; } catch { /* still offline */ }
  if (status === 401) {
    notifyUnauthorised();
    return new ApiError(401, "Your sign-in has ended. Please sign in again, then download the file.", technical);
  }
  if (status === 404 || status === 410) {
    return new ApiError(status, "This file isn't available any more. Files are deleted a while after a project is finished.", technical);
  }
  if (status >= 500) return new ApiError(status, "The server had a problem with this download. Please try again.", technical);
  return new ApiError(0, "The download didn't finish. Check your connection and try again.", technical);
}
