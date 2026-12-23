// True 128-bit Secret Key (Crypto v2)
// Format: PM2-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
// - 28 Crockford Base32 characters (0123456789ABCDEFGHJKMNPQRSTVWXYZ, no I/L/O/U)
// - First 26 Base32 chars = exact 128-bit (16-byte) payload (26*5 = 130 bits; top 2 padding bits MUST be 0)
// - Last 2 Base32 chars (10 bits) = deterministic SHA-256 checksum over the 16 raw bytes
// - KDF input material: utf8(pinOrPassword) || 0x00 || rawSecretKey16Bytes
// - Secret Key is NEVER written to Firestore.

import { idbDel, idbGet, idbSet } from "@/client/idb";

export const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SECRET_KEY_PREFIX = "PM2";
export const SECRET_KEY_PAYLOAD_CHARS = 26;
export const SECRET_KEY_CHECKSUM_CHARS = 2;
export const SECRET_KEY_TOTAL_CHARS = SECRET_KEY_PAYLOAD_CHARS + SECRET_KEY_CHECKSUM_CHARS; // 28

const ALPHABET_MAP: Record<string, number> = Object.fromEntries(
  Array.from(CROCKFORD_ALPHABET).map((ch, idx) => [ch, idx])
);

const memorySecretKeys = new Map<string, string>();

function normalizeAccountKey(accountKey: string): string {
  return String(accountKey || "").trim().toLowerCase();
}

function idbKey(accountKey: string): string {
  return `pm2-secret-key:${normalizeAccountKey(accountKey)}`;
}

function rememberPrefKey(accountKey: string): string {
  return `pm2-remember-device:${normalizeAccountKey(accountKey)}`;
}

function encode128BitsToBase32(raw16: Uint8Array): string {
  if (raw16.length !== 16) {
    throw new Error("secret_key_invalid_length");
  }
  let val = 0n;
  for (let i = 0; i < 16; i++) {
    val = (val << 8n) | BigInt(raw16[i]);
  }
  // 26 Base32 chars = 130 bits. Since val < 2^128, the top 2 padding bits (bits 129..128) are guaranteed 0.
  let out = "";
  for (let i = SECRET_KEY_PAYLOAD_CHARS - 1; i >= 0; i--) {
    const idx = Number((val >> BigInt(i * 5)) & 31n);
    out += CROCKFORD_ALPHABET[idx];
  }
  return out;
}

function decodeBase32To128Bits(payload26: string): Uint8Array {
  if (payload26.length !== SECRET_KEY_PAYLOAD_CHARS) {
    throw new Error("invalid_secret_key_format");
  }
  let val = 0n;
  for (let i = 0; i < SECRET_KEY_PAYLOAD_CHARS; i++) {
    const digit = ALPHABET_MAP[payload26[i]];
    if (digit === undefined) {
      throw new Error("invalid_secret_key_char");
    }
    val = (val << 5n) | BigInt(digit);
  }
  // Strictly validate top 2 padding bits are 0
  if ((val >> 128n) !== 0n) {
    throw new Error("invalid_secret_key_padding");
  }
  const out = new Uint8Array(16);
  for (let i = 15; i >= 0; i--) {
    out[i] = Number(val & 0xffn);
    val >>= 8n;
  }
  return out;
}

async function computeChecksum2Chars(raw16: Uint8Array): Promise<string> {
  const copy = new Uint8Array(raw16);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
  // First 10 bits of SHA-256(raw16)
  const chk10 = ((digest[0] << 2) | (digest[1] >>> 6)) & 0x3ff;
  return CROCKFORD_ALPHABET[(chk10 >>> 5) & 31] + CROCKFORD_ALPHABET[chk10 & 31];
}

export function formatSecretKeyBody(body28: string): string {
  const clean = body28.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (clean.length !== SECRET_KEY_TOTAL_CHARS) {
    throw new Error("invalid_secret_key_format");
  }
  const groups: string[] = [];
  for (let i = 0; i < SECRET_KEY_TOTAL_CHARS; i += 4) {
    groups.push(clean.slice(i, i + 4));
  }
  return `${SECRET_KEY_PREFIX}-${groups.join("-")}`;
}

export function extractSecretKeyBody(input: string): string {
  const compact = String(input || "").trim().toUpperCase().replace(/[\s-]+/g, "");
  if (!compact) throw new Error("invalid_secret_key_format");
  const body = compact.startsWith(SECRET_KEY_PREFIX)
    ? compact.slice(SECRET_KEY_PREFIX.length)
    : compact;
  if (body.length !== SECRET_KEY_TOTAL_CHARS) {
    throw new Error("invalid_secret_key_format");
  }
  for (let i = 0; i < body.length; i++) {
    if (ALPHABET_MAP[body[i]] === undefined) {
      throw new Error("invalid_secret_key_char");
    }
  }
  return body;
}

/**
 * Encodes a 16-byte (128-bit) key into PM2-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX.
 */
export async function encodeSecretKey(raw16: Uint8Array): Promise<string> {
  const payload26 = encode128BitsToBase32(raw16);
  const checksum2 = await computeChecksum2Chars(raw16);
  return formatSecretKeyBody(payload26 + checksum2);
}

/**
 * Generates a cryptographically random 128-bit Secret Key.
 */
export async function generateSecretKey(): Promise<{ formatted: string; raw: Uint8Array }> {
  const raw = crypto.getRandomValues(new Uint8Array(16));
  const formatted = await encodeSecretKey(raw);
  return { formatted, raw };
}

/**
 * Parses and strictly validates a PM2 Secret Key (alphabet, length, top-2 padding bits, SHA-256 checksum).
 */
export async function parseSecretKey(input: string): Promise<{ formatted: string; raw: Uint8Array }> {
  const body = extractSecretKeyBody(input);
  const payload26 = body.slice(0, SECRET_KEY_PAYLOAD_CHARS);
  const providedChecksum = body.slice(SECRET_KEY_PAYLOAD_CHARS);
  const raw = decodeBase32To128Bits(payload26);
  const expectedChecksum = await computeChecksum2Chars(raw);
  let diff = 0;
  for (let i = 0; i < SECRET_KEY_CHECKSUM_CHARS; i++) {
    diff |= providedChecksum.charCodeAt(i) ^ expectedChecksum.charCodeAt(i);
  }
  if (diff !== 0) {
    raw.fill(0);
    throw new Error("invalid_secret_key_checksum");
  }
  return { formatted: formatSecretKeyBody(body), raw };
}

export async function isValidSecretKey(input: string): Promise<boolean> {
  try {
    const parsed = await parseSecretKey(input);
    parsed.raw.fill(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds exact KDF input material: utf8(pinOrPassword) || 0x00 || rawSecretKey16Bytes.
 * Never concatenates as plain strings without the 0x00 separator byte.
 */
export function buildKdfInputMaterial(pinOrPassword: string, rawSecretKey16: Uint8Array): Uint8Array {
  if (!(rawSecretKey16 instanceof Uint8Array) || rawSecretKey16.length !== 16) {
    throw new Error("secret_key_invalid_length");
  }
  const pinBytes = new TextEncoder().encode(pinOrPassword);
  const combined = new Uint8Array(pinBytes.length + 1 + 16);
  combined.set(pinBytes, 0);
  combined[pinBytes.length] = 0x00;
  combined.set(rawSecretKey16, pinBytes.length + 1);
  pinBytes.fill(0);
  return combined;
}

export function isDesktopEnvironment(): boolean {
  return typeof window !== "undefined" && Boolean(window.desktopBridge?.secretKeySave);
}

/**
 * Web-only "Bu cihazı hatırla" preference (defaults to false on web).
 */
export function getRememberDevicePreference(accountKey: string): boolean {
  if (isDesktopEnvironment()) return true;
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(rememberPrefKey(accountKey)) === "1";
  } catch {
    return false;
  }
}

export function setRememberDevicePreference(accountKey: string, remember: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (remember) {
      window.localStorage.setItem(rememberPrefKey(accountKey), "1");
    } else {
      window.localStorage.removeItem(rememberPrefKey(accountKey));
    }
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Stores Secret Key locally.
 * - Electron desktop: DPAPI safeStorage via preload bridge.
 * - Web browser: IndexedDB ONLY when rememberDevice === true; otherwise memory-only for the current session.
 */
export async function saveLocalSecretKey(
  accountKey: string,
  secretKeyFormatted: string,
  opts: { rememberDevice?: boolean } = {}
): Promise<void> {
  const norm = normalizeAccountKey(accountKey);
  if (!norm) return;
  const parsed = await parseSecretKey(secretKeyFormatted);
  parsed.raw.fill(0);
  memorySecretKeys.set(norm, parsed.formatted);

  if (typeof window !== "undefined" && window.desktopBridge?.secretKeySave) {
    await window.desktopBridge.secretKeySave(norm, parsed.formatted).catch(() => false);
    return;
  }

  const remember = opts.rememberDevice ?? getRememberDevicePreference(norm);
  setRememberDevicePreference(norm, remember);
  if (remember) {
    await idbSet("cache", idbKey(norm), parsed.formatted).catch(() => undefined);
  } else {
    await idbDel("cache", idbKey(norm)).catch(() => undefined);
  }
}

export async function readLocalSecretKey(accountKey: string): Promise<string | null> {
  const norm = normalizeAccountKey(accountKey);
  if (!norm) return null;

  const mem = memorySecretKeys.get(norm);
  if (mem) return mem;

  if (typeof window !== "undefined" && window.desktopBridge?.secretKeyRead) {
    try {
      const fromDesk = await window.desktopBridge.secretKeyRead(norm);
      if (fromDesk && (await isValidSecretKey(fromDesk))) {
        memorySecretKeys.set(norm, fromDesk);
        return fromDesk;
      }
    } catch {
      /* fall through */
    }
  }

  if (getRememberDevicePreference(norm)) {
    const stored = await idbGet<string>("cache", idbKey(norm)).catch(() => null);
    if (stored && (await isValidSecretKey(stored))) {
      memorySecretKeys.set(norm, stored);
      return stored;
    }
  }
  return null;
}

export async function clearLocalSecretKey(accountKey: string): Promise<void> {
  const norm = normalizeAccountKey(accountKey);
  if (!norm) return;
  memorySecretKeys.delete(norm);
  setRememberDevicePreference(norm, false);
  if (typeof window !== "undefined" && window.desktopBridge?.secretKeyClear) {
    await window.desktopBridge.secretKeyClear(norm).catch(() => false);
  }
  await idbDel("cache", idbKey(norm)).catch(() => undefined);
}

export function clearSessionSecretKeyMemory(accountKey?: string): void {
  if (accountKey) {
    memorySecretKeys.delete(normalizeAccountKey(accountKey));
  } else {
    memorySecretKeys.clear();
  }
}
