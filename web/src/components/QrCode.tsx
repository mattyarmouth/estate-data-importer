import qrcode from "qrcode-generator";

/** A QR code drawn as one SVG path, so a phone can open a link shown on a computer screen. */
export function QrCode({ text, label }: { text: string; label: string }) {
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
