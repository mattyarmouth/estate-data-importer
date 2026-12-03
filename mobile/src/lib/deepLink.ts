import * as Linking from "expo-linking";

/** Screens a link may open. Anything else is ignored rather than guessed at. */
const OPENABLE = /^\/(projects\/\d+(\/find)?|files\/\d+)$/;

/** dataimporter://files/12 (or a web address ending /files/12) → "/files/12", or null if it isn't one we open. */
export function screenFor(url: string | null | undefined): string | null {
  if (!url) return null;
  const { hostname, path } = Linking.parse(url);
  // custom-scheme links put the first segment in the "host": dataimporter://files/12 → host "files", path "12"
  const full = "/" + [url.startsWith("dataimporter:") ? hostname : null, path].filter(Boolean).join("/").replace(/^\/+/, "");
  return OPENABLE.test(full) ? full : null;
}
