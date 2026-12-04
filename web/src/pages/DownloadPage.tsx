import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, PhoneApp } from "../api/client";
import { Alert, Card, Spinner } from "../components/ui";
import { QrCode } from "../components/QrCode";

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;
const isAndroid = /android/i.test(navigator.userAgent);
const isIphone = /iphone|ipad|ipod/i.test(navigator.userAgent);

/** Public page (no sign-in): download the Android app. The app itself still needs a login to use. */
export default function DownloadPage() {
  const info = useQuery({ queryKey: ["public-phone-app"], queryFn: () => api<PhoneApp>("/public/phone-app") });
  const a = info.data?.android;
  const link = `${window.location.origin}/download`;
  return (
    <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:py-12">
      <div className="flex items-center gap-3 text-2xl font-bold text-brand-800">
        <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white">⇪</span>
        Data Importer
      </div>
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Get the phone app</h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          Turn estate agents' messy contact exports into clean, import-ready files – upload, check and decide on the go.
          Built with React Native; there's also a web version for the desktop.
        </p>
      </div>

      <Card>
        <h2 className="text-lg font-semibold">Android</h2>
        {info.isLoading && <Spinner />}
        {info.isError && <div className="mt-3"><Alert kind="error" title="Couldn't load the download">Please refresh the page to try again.</Alert></div>}
        {info.data && !a && (
          <div className="mt-3"><Alert kind="info" title="The Android app isn't ready to download yet">Please check back soon.</Alert></div>
        )}
        {a && (
          <div className="mt-3 space-y-4">
            <div className="flex flex-wrap items-start gap-5">
              <div className="space-y-3">
                <a href="/api/public/phone-app/android" download
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700 max-sm:w-full">
                  Download for Android
                </a>
                <p className="text-sm text-slate-600">
                  {a.version ? `Version ${a.version} · ` : ""}{mb(a.size)} · updated {new Date(a.built_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
                </p>
              </div>
              {!isAndroid && (
                <div className="flex items-center gap-3">
                  <QrCode text={link} label="QR code that opens this page on your phone" />
                  <p className="max-w-40 text-sm text-slate-600">On a computer? Scan this with your Android phone's camera to download it there.</p>
                </div>
              )}
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
              <li>Tap <strong>Download for Android</strong> on your phone, then open the file when it's finished.</li>
              <li>If your phone asks, allow your browser to <strong>install unknown apps</strong>. This is normal for apps that aren't from Google Play.</li>
              <li>Open <strong>Data Importer</strong> and sign in with the email and password you were given.</li>
            </ol>
            {a.sha256 && (
              <p className="text-xs text-slate-500">To check the download is genuine, its SHA-256 fingerprint is <code className="break-all">{a.sha256}</code></p>
            )}
          </div>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">iPhone and iPad</h2>
        <p className="mt-2 text-sm text-slate-700">
          Apple only allows apps from the App Store or TestFlight, so there's no download for iPhone yet. The website works on iPhone too:
          open it in <strong>Safari</strong>{!isIphone ? " (scan the QR code)" : ""}, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
        </p>
      </Card>

      <p className="text-sm text-slate-600">
        Built by <a href="https://github.com/mattyarmouth/estate-data-importer" className="font-semibold text-brand-700 underline underline-offset-2">Matthew Clark</a> · React Native and React.
      </p>
      <p className="text-sm text-slate-600">
        Already have a login? <Link to="/login" className="font-semibold text-brand-700 underline underline-offset-2">Sign in to the website</Link>
      </p>
    </main>
  );
}
