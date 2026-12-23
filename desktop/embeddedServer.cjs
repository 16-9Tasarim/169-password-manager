const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_EMBEDDED_PORT = 16948;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".gz": "application/octet-stream", // v1.2.23: on-device OCR language data
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://www.google.com https://*.gstatic.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://your-firebase-project.web.app https://pm.example.com https://api.pwnedpasswords.com https://photon.komoot.io https://nominatim.openstreetmap.org http://127.0.0.1:16945 http://localhost:16945",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://*.google.com https://apis.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

function securityHeaders(extra = {}) {
  return {
    "content-security-policy": STRICT_CSP,
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy": "same-origin-allow-popups",
    "cache-control": "no-store",
    ...extra,
  };
}

function isAllowedEmbeddedHost(hostHeader, port) {
  const h = String(hostHeader || "").trim().toLowerCase();
  return h === `localhost:${port}` || h === `127.0.0.1:${port}`;
}

function resolveSafeFile(resolvedRoot, rawPathname) {
  if (rawPathname.includes("\0")) return { error: 403 };
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { error: 400 };
  }
  if (decoded.includes("\0") || /(^|[\\/])\.\.([\\/]|$)/.test(decoded)) {
    return { error: 403 };
  }
  const relPath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const candidates = [
    path.resolve(resolvedRoot, relPath),
    path.resolve(resolvedRoot, relPath, "index.html"),
    path.resolve(resolvedRoot, `${relPath}.html`),
  ];
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;

  for (const candidate of candidates) {
    if (candidate !== resolvedRoot && !candidate.startsWith(rootPrefix)) {
      return { error: 403 };
    }
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) return { file: candidate };
    } catch {
      /* try next */
    }
  }
  // SPA fallback only for extensionless client routes
  if (!path.extname(relPath)) {
    const indexHtml = path.resolve(resolvedRoot, "index.html");
    if (fs.existsSync(indexHtml)) return { file: indexHtml };
  }
  return { error: 404 };
}

function startEmbeddedServer({ rootDir, port = DEFAULT_EMBEDDED_PORT, host = "127.0.0.1" }) {
  return new Promise((resolve, reject) => {
    if (!rootDir || !fs.existsSync(path.join(rootDir, "index.html"))) {
      reject(new Error("embedded_root_missing"));
      return;
    }
    const resolvedRoot = path.resolve(rootDir);
    const server = http.createServer((req, res) => {
      const addr = server.address();
      const activePort = typeof addr === "object" && addr ? addr.port : port;
      if (!isAllowedEmbeddedHost(req.headers.host, activePort)) {
        res.writeHead(403, securityHeaders({ "content-type": "text/plain; charset=utf-8" }));
        res.end("forbidden_host");
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, securityHeaders({ "content-type": "text/plain; charset=utf-8" }));
        res.end("method_not_allowed");
        return;
      }
      const rawUrl = String(req.url || "/");
      const rawPathname = rawUrl.split("?")[0] || "/";
      const resolved = resolveSafeFile(resolvedRoot, rawPathname);
      if (resolved.error) {
        res.writeHead(resolved.error, securityHeaders({ "content-type": "text/plain; charset=utf-8" }));
        res.end(resolved.error === 403 ? "forbidden" : "not_found");
        return;
      }
      const ext = path.extname(resolved.file).toLowerCase();
      const mime = MIME_TYPES[ext] || "application/octet-stream";
      res.writeHead(200, securityHeaders({ "content-type": mime }));
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(resolved.file).pipe(res);
    });

    const onListening = () => {
      const addr = server.address();
      const activePort = typeof addr === "object" && addr ? addr.port : port;
      resolve({
        server,
        port: activePort,
        url: `http://localhost:${activePort}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    };

    server.once("error", (err) => {
      if (err && err.code === "EADDRINUSE" && port !== 0) {
        server.listen(0, host, onListening);
      } else {
        reject(err);
      }
    });
    server.listen(port, host, onListening);
  });
}

module.exports = {
  DEFAULT_EMBEDDED_PORT,
  STRICT_CSP,
  securityHeaders,
  isAllowedEmbeddedHost,
  resolveSafeFile,
  startEmbeddedServer,
};
