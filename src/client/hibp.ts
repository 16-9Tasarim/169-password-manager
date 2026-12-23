/**
 * Free zero-knowledge breach scan using Have I Been Pwned "Pwned Passwords" range API (k-Anonymity).
 *
 * Privacy: each password is SHA-1 hashed locally with Web Crypto. Only the first 5 hex characters of
 * that hash are sent to https://api.pwnedpasswords.com/range/{prefix}. The remaining 35 characters are
 * matched on this device. Plaintext passwords and full hashes never leave the device. No API key needed.
 */

export const HIBP_RANGE_URL = "https://api.pwnedpasswords.com/range/";

export type PrefixFetcher = (prefix: string) => Promise<string>;

export async function sha1HexUpper(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function splitHash(hash: string): { prefix: string; suffix: string } {
  const upper = hash.toUpperCase();
  return { prefix: upper.slice(0, 5), suffix: upper.slice(5) };
}

/**
 * Parses a Pwned Passwords range response ("SUFFIX:COUNT" per line).
 * Returns the breach count for the given 35-char suffix, or 0 when absent.
 * Padding rows (count 0, added by "Add-Padding: true") are treated as not breached.
 */
export function parseRangeForSuffix(body: string, suffix: string): number {
  const want = suffix.toUpperCase();
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    if (line.slice(0, colon).trim().toUpperCase() !== want) continue;
    const count = Number.parseInt(line.slice(colon + 1).trim(), 10);
    return Number.isFinite(count) && count > 0 ? count : 0;
  }
  return 0;
}

export const fetchHibpPrefix: PrefixFetcher = async (prefix) => {
  const res = await fetch(HIBP_RANGE_URL + encodeURIComponent(prefix), {
    method: "GET",
    headers: { "Add-Padding": "true" },
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error(`hibp_${res.status}`);
  return res.text();
};

export type ScanOptions = {
  concurrency?: number;
  delayMs?: number;
  fetcher?: PrefixFetcher;
  onProgress?: (done: number, total: number) => void;
  signal?: { cancelled: boolean };
};

export type ScanResult = {
  counts: Map<string, number>;
  failed: number;
  prefixes: number;
};

/**
 * Scans a list of passwords. Identical passwords are hashed once; identical prefixes are requested once.
 * Returns a map password -> breachedCount (0 = not found).
 */
export async function scanPasswords(passwords: string[], opts: ScanOptions = {}): Promise<ScanResult> {
  const concurrency = Math.max(1, Math.min(8, opts.concurrency ?? 4));
  const delayMs = opts.delayMs ?? 60;
  const fetcher = opts.fetcher ?? fetchHibpPrefix;
  const unique = [...new Set(passwords.filter((p) => typeof p === "string" && p.length > 0))];
  const total = unique.length;
  const counts = new Map<string, number>();
  const hashed: { password: string; prefix: string; suffix: string }[] = [];
  for (const password of unique) {
    const { prefix, suffix } = splitHash(await sha1HexUpper(password));
    hashed.push({ password, prefix, suffix });
  }
  const byPrefix = new Map<string, typeof hashed>();
  for (const row of hashed) {
    const list = byPrefix.get(row.prefix) || [];
    list.push(row);
    byPrefix.set(row.prefix, list);
  }
  const prefixes = [...byPrefix.keys()];
  let done = 0;
  let failed = 0;
  opts.onProgress?.(0, total);
  let cursor = 0;
  async function worker() {
    for (;;) {
      if (opts.signal?.cancelled) return;
      const index = cursor++;
      if (index >= prefixes.length) return;
      const prefix = prefixes[index];
      const rows = byPrefix.get(prefix) || [];
      let body: string | null = null;
      for (let attempt = 0; attempt < 3 && body === null; attempt++) {
        try {
          body = await fetcher(prefix);
        } catch {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
      }
      for (const row of rows) {
        if (body === null) {
          failed++;
        } else {
          counts.set(row.password, parseRangeForSuffix(body, row.suffix));
        }
        done++;
      }
      opts.onProgress?.(done, total);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, prefixes.length) }, () => worker()));
  return { counts, failed, prefixes: prefixes.length };
}
