import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { api } from "./api";

export const MAX_UPLOAD_MB = 200; // matches the server limit
const OK = /\.(csv|tsv|txt|xlsx|xlsm)$/i;

export type Picked = { name: string; size: number | null; append: (form: FormData) => void };

/** Let the person pick a contacts file from Files, iCloud Drive, Google Drive, email attachments… */
export async function pickContactsFile(): Promise<Picked | null | { error: string }> {
  const r = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false, base64: false });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0];
  if (!OK.test(a.name)) return { error: `"${a.name}" isn't a file we can read. Choose a CSV or Excel (.xlsx) file.` };
  if (a.size && a.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return { error: `This file is over ${MAX_UPLOAD_MB} MB, which is more than the importer accepts. Ask the customer to export it in parts (for example, by year).` };
  }
  return {
    name: a.name, size: a.size ?? null,
    append: (form) => {
      if (Platform.OS === "web" && a.file) form.append("file", a.file);
      // React Native's fetch streams the file from disk when given its uri.
      else form.append("file", { uri: a.uri, name: a.name, type: a.mimeType || "text/csv" } as unknown as Blob);
    },
  };
}

export async function uploadTo(projectId: number | string, file: Picked) {
  const form = new FormData();
  file.append(form);
  return api<{ id: number }>(`/projects/${projectId}/files`, { method: "POST", form });
}
