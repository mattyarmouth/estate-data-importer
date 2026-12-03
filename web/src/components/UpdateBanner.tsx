import { useEffect, useState } from "react";

const SCRIPT = /\/assets\/index-[\w-]+\.js/;
const CHECK_EVERY = 5 * 60 * 1000;

/** Tells people when a newer version of the app has been deployed, so nobody works on an old copy. */
export default function UpdateBanner() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const mine = Array.from(document.scripts).map((s) => s.src.match(SCRIPT)?.[0]).find(Boolean);
    if (!mine) return;  // the dev server, or tests
    let stopped = false;
    const check = async () => {
      try {
        const html = await (await fetch("/", { cache: "no-store" })).text();
        const live = html.match(SCRIPT)?.[0];
        if (!stopped && live && live !== mine) setStale(true);
      } catch { /* offline: try again later */ }
    };
    const onFocus = () => { if (document.visibilityState === "visible") check(); };
    const timer = window.setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", onFocus);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onFocus); };
  }, []);
  if (!stale) return null;
  return (
    <div role="status" className="border-b border-sky-200 bg-sky-50">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm text-sky-950">
        <span>A newer version of the importer is available. Your work is saved.</span>
        <button onClick={() => window.location.reload()} className="min-h-11 rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white hover:bg-sky-800 sm:min-h-0">Refresh</button>
      </div>
    </div>
  );
}
