import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { ApiError, authHeaders, currentSession } from "./api";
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
    throw new ApiError(0, "The download didn't finish. Check your connection and try again.", `download failed – ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!(await Sharing.isAvailableAsync())) throw new ApiError(0, "Sharing isn't available on this device.");
  await Sharing.shareAsync(file.uri, {
    mimeType, dialogTitle: name, UTI: name.endsWith(".html") ? "public.html" : "public.comma-separated-values-text",
  });
}
