import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import qrcode from "qrcode-generator";
import { api, PhoneApp } from "../api/client";
import { Alert, Button, Card, Spinner } from "../components/ui";
import { SignedInDevices } from "../components/SignedInDevices";


/** A QR code drawn as one SVG path, so a phone can open a link shown on a computer screen. */
function QrCode({ text, label }: { text: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return (
    <svg viewBox={`0 0 ${n + 4} ${n + 4}`} role="img" aria-label={label} className="h-40 w-40 rounded-lg bg-white ring-1 ring-slate-200" shapeRendering="crispEdges">
      <path d={d} fill="#0f172a" />
    </svg>
  );
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;
const isAndroid = /android/i.test(navigator.userAgent);
const isIphone = /iphone|ipad|ipod/i.test(navigator.userAgent);

export default function PhoneAppPage() {
  const info = useQuery({ queryKey: ["phone-app"], queryFn: () => api<PhoneApp>("/phone-app") });
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/phone-app`;
  const a = info.data?.android;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the link is shown anyway */ }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Phone app</h1>
        <p className="mt-1 max-w-2xl text-slate-600">
          The importer is also an app for your phone. It uses the same sign-in, projects and decisions as this website, so you can
          start a file here and finish the review on your phone.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className={isIphone ? "order-2" : ""}>
          <h2 className="text-lg font-semibold">Android</h2>
          {info.isLoading && <Spinner />}
          {info.data && !a && (
            <div className="mt-3">
              <Alert kind="info" title="The Android app isn't ready to download yet">
                It's being prepared. Check back soon, or use this website on your phone in the meantime – it works the same way.
              </Alert>
            </div>
          )}
          {a && (
            <div className="mt-3 space-y-4">
              <div className="flex flex-wrap items-start gap-5">
                <div className="space-y-3">
                  <a href="/api/phone-app/android" download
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
                <li>Open <strong>Data Importer</strong> and sign in with your usual email and password.</li>
              </ol>
              <p className="text-xs text-slate-500">When there's a new version, download it again here and install it over the old one. Your sign-in is kept.</p>
              {a.sha256 && (
                <p className="text-xs text-slate-500">
                  To check the download is genuine, its SHA-256 fingerprint is <code className="break-all">{a.sha256}</code>
                </p>
              )}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="text-lg font-semibold">iPhone and iPad</h2>
          <p className="mt-2 text-sm text-slate-700">
            Apple only lets apps be installed from the App Store or its TestFlight test app, so there's no download link for iPhone.
            Until it's there, put this website on your Home Screen – it opens full screen, like an app:
          </p>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
            <li>Open this website in <strong>Safari</strong> on your iPhone{!isIphone ? " (scan the QR code with the camera)" : ""}.</li>
            <li>Tap the <strong>Share</strong> button, then <strong>Add to Home Screen</strong>.</li>
            <li>Open <strong>Data Importer</strong> from your Home Screen and sign in.</li>
          </ol>
          {!isIphone && !a && (
            <div className="mt-4 flex items-center gap-3">
              <QrCode text={link} label="QR code that opens this page on your phone" />
              <p className="max-w-40 text-sm text-slate-600">Scan with your phone's camera to open this page there.</p>
            </div>
          )}
        </Card>
      </div>

      <SignedInDevices />

      <Card>
        <h2 className="text-lg font-semibold">Share it with a colleague</h2>
        <p className="mt-1 text-sm text-slate-600">Send them this link. They'll need their own sign-in for the importer – the app uses the same one.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="break-all rounded-lg bg-slate-100 px-3 py-2 text-sm">{link}</code>
          <Button variant="secondary" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</Button>
        </div>
      </Card>
    </div>
  );
}
