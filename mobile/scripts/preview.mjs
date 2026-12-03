// Serves the web build of the app and passes /api calls to a local importer server, so the app can be
// tried (and tested) in a browser at phone size. Usage: API=http://localhost:8000 node scripts/preview.mjs
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, request } from "node:http";
import { extname, join, normalize } from "node:path";

const API = new URL(process.env.API || "http://127.0.0.1:8000");
const PORT = Number(process.env.PORT || 8081);
const ROOT = join(import.meta.dirname, "..", "dist");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".ttf": "font/ttf" };

createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    const up = request({ host: API.hostname, port: API.port, path: req.url, method: req.method, headers: { ...req.headers, host: API.host } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on("error", () => { res.writeHead(502); res.end("API unreachable"); });
    req.pipe(up);
    return;
  }
  let file = normalize(join(ROOT, decodeURIComponent(req.url.split("?")[0])));
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, "index.html");
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`App preview on http://localhost:${PORT} (API ${API.origin})`));
