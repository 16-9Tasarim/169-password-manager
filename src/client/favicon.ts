const NON_WEB_SCHEMES = /^(android|ios|chrome|edge|about|file|javascript|data|mailto|tel|ftp|ssh):/i;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Extracts a clean public web hostname suitable for online favicon lookup.
 * Returns null for non-web schemes (android://, ios://), localhost, IPs,
 * sample/local domains, or malformed URLs.
 */
export function extractFaviconHost(rawUrl: string | null | undefined): string | null {
  const input = String(rawUrl || "").trim();
  if (!input || NON_WEB_SCHEMES.test(input)) return null;
  let host = "";
  try {
    const withScheme = HAS_SCHEME_RE.test(input) ? input : `https://${input}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
  if (!host || !host.includes(".")) return null;
  if (host === "localhost" || host.endsWith(".localhost")) return null;
  if (host.endsWith(".local") || host.endsWith(".example") || host.endsWith(".test") || host.endsWith(".internal") || host.endsWith(".lan")) return null;
  if (IPV4_RE.test(host) || host.includes(":")) return null;
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  return host;
}

/**
 * Returns the Google S2 favicon URL (64px) for a valid public web URL, or null.
 */
export function faviconUrlFor(rawUrl: string | null | undefined): string | null {
  const host = extractFaviconHost(rawUrl);
  if (!host) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
}
