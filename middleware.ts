import { NextResponse, type NextRequest } from "next/server";

function makeNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw);
}

export function middleware(request: NextRequest) {
  const nonce = makeNonce();
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval' https://accounts.google.com${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://icons.duckduckgo.com https://www.google.com https://*.gstatic.com",
    "font-src 'self'",
    `connect-src 'self' https://api.pwnedpasswords.com https://photon.komoot.io https://nominatim.openstreetmap.org https://openlibrary.org https://covers.openlibrary.org https://archive.org https://*.archive.org https://*.googleapis.com https://accounts.google.com https://*.firebaseio.com https://*.firebaseapp.com https://firestore.googleapis.com wss://*.firebaseio.com${dev ? " ws: wss: http://127.0.0.1:* http://localhost:*" : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'self' https://your-team-firebase-project.firebaseapp.com https://accounts.google.com https://*.google.com https://*.firebaseapp.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-DNS-Prefetch-Control", "off");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  if (!dev) response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|sw.js|manifest.json|crypto-worker.js).*)"],
};
