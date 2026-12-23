import type { Box, EntryData } from "@/client/types";
import { normalizeEntry } from "@/client/types";

const ITERATIONS = 600_000;

export function b64(data: ArrayBuffer | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw);
}

export function b64d(value: string) {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function randomB64(bytes = 16) {
  return b64(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function wipe(bytes: Uint8Array) {
  bytes.fill(0);
}

export function freshIv96(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(12));
}

async function deriveOnThread(password: string, saltB64: string, purpose: "master" | "recovery") {
  const enc = new TextEncoder();
  const salt = b64d(saltB64);
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const contexts = purpose === "recovery" ? ["16:9-recovery-auth-v1", "16:9-recovery-vault-v1"] : ["16:9-auth-v1", "16:9-vault-v1"];
  const [auth, vault] = await Promise.all(
    contexts.map(async (label) => {
      const info = enc.encode(label);
      const mixed = new Uint8Array(salt.length + info.length);
      mixed.set(salt, 0);
      mixed.set(info, salt.length);
      const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: mixed, iterations: ITERATIONS }, baseKey, 256);
      return b64(bits);
    }),
  );
  return { auth, vault };
}

export async function deriveKeys(password: string, saltB64: string, purpose: "master" | "recovery" = "master") {
  const effectivePassword = password;
  if (typeof Worker === "undefined") return deriveOnThread(effectivePassword, saltB64, purpose);
  try {
    const workerUrl = new URL("crypto-worker.js", window.location.href).href;
    const worker = new Worker(workerUrl);
    const id = crypto.randomUUID();
    const result = await new Promise<{ auth: string; vault: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("kdf_failed")), 30000);
      worker.onmessage = (event) => {
        if (event.data?.id !== id) return;
        window.clearTimeout(timer);
        if (!event.data.ok) reject(new Error(event.data.error || "kdf_failed"));
        else resolve({ auth: event.data.auth, vault: event.data.vault });
      };
      worker.onerror = () => reject(new Error("kdf_failed"));
      worker.postMessage({ id, password: effectivePassword, saltB64, iterations: ITERATIONS, purpose });
    });
    worker.terminate();
    return result;
  } catch {
    return await Promise.race([
      deriveOnThread(effectivePassword, saltB64, purpose),
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("kdf_failed")), 30000)),
    ]);
  }
}

export async function aesFromRaw(rawB64: string) {
  return crypto.subtle.importKey("raw", b64d(rawB64), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptJson(key: CryptoKey, value: unknown, aad?: string): Promise<Box> {
  const iv = freshIv96();
  const algo: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }
    : { name: "AES-GCM", iv };
  const ct = await crypto.subtle.encrypt(algo, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: b64(iv), ct: b64(ct) };
}

export async function decryptJson<T>(key: CryptoKey, box: Box, aad?: string): Promise<T> {
  const iv = b64d(box.iv);
  const ct = b64d(box.ct);
  let plain: ArrayBuffer;
  if (aad) {
    try {
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }, key, ct);
    } catch {
      // Backward compatibility for v1 boxes encrypted without AAD
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    }
  } else {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  }
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

export async function generateRsa() {
  return crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["wrapKey", "unwrapKey", "encrypt", "decrypt"],
  );
}

export async function exportPublic(key: CryptoKey) {
  return b64(await crypto.subtle.exportKey("spki", key));
}

export async function wrapPrivate(privateKey: CryptoKey, vaultRaw: string): Promise<Box> {
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", privateKey);
  const key = await aesFromRaw(vaultRaw);
  const iv = freshIv96();
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pkcs8);
  new Uint8Array(pkcs8).fill(0);
  return { iv: b64(iv), ct: b64(ct) };
}

export async function unwrapPrivate(box: Box, vaultRaw: string) {
  const key = await aesFromRaw(vaultRaw);
  const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv) }, key, b64d(box.ct));
  const privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["unwrapKey", "decrypt"]);
  new Uint8Array(pkcs8).fill(0);
  return privateKey;
}

async function importPublic(spki: string) {
  return crypto.subtle.importKey("spki", b64d(spki), { name: "RSA-OAEP", hash: "SHA-256" }, true, ["wrapKey"]);
}

export function ekipPayload(data: EntryData) {
  const login = data.logins[0];
  return {
    name: data.name,
    url: data.url || "",
    user: login?.user || data.fields.user || "",
    pass: login?.pass || data.fields.pass || "",
    note: data.note || data.body || "",
    totp: login?.totp || data.fields.totp || "",
    extra: data,
  };
}

export async function sealItem(data: EntryData, recipients: { email: string; publicKey: string }[], existing?: CryptoKey, aad?: string) {
  const aes = existing ?? (await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]));
  const iv = freshIv96();
  const algo: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }
    : { name: "AES-GCM", iv };
  const ct = await crypto.subtle.encrypt(algo, aes, new TextEncoder().encode(JSON.stringify(ekipPayload(data))));
  const wraps: Record<string, string> = {};
  for (const recipient of recipients) {
    const pub = await importPublic(recipient.publicKey);
    wraps[recipient.email] = b64(await crypto.subtle.wrapKey("raw", aes, pub, { name: "RSA-OAEP" }));
  }
  return { iv: b64(iv), ct: b64(ct), wraps, aesKey: aes, v: aad ? 2 : 1 };
}

export async function openItem(iv: string, ct: string, wraps: Record<string, string>, email: string, privateKey: CryptoKey, aad?: string) {
  const wrapped = wraps[email];
  if (!wrapped) throw new Error("no_wrap");
  const aes = await crypto.subtle.unwrapKey(
    "raw",
    b64d(wrapped),
    privateKey,
    { name: "RSA-OAEP" },
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  const ivBytes = b64d(iv);
  const ctBytes = b64d(ct);
  let plain: ArrayBuffer;
  if (aad) {
    try {
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBytes, additionalData: new TextEncoder().encode(aad) }, aes, ctBytes);
    } catch {
      // Backward compatibility for v1 items encrypted without AAD
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBytes }, aes, ctBytes);
    }
  } else {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBytes }, aes, ctBytes);
  }
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as Record<string, unknown>;
  const extra = (parsed.extra && typeof parsed.extra === "object" ? parsed.extra : parsed) as Partial<EntryData>;
  const data = normalizeEntry({
    ...extra,
    name: String(extra.name || parsed.name || ""),
    url: String(extra.url || parsed.url || ""),
    note: String(extra.note || parsed.note || ""),
    user: String(parsed.user || ""),
    pass: String(parsed.pass || ""),
    totp: String(parsed.totp || ""),
  });
  return { data, aesKey: aes };
}

export async function wrapKeyFor(aes: CryptoKey, publicKey: string) {
  const pub = await importPublic(publicKey);
  return b64(await crypto.subtle.wrapKey("raw", aes, pub, { name: "RSA-OAEP" }));
}

export function generateRecoveryCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    if (i && i % 4 === 0) out += "-";
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function totpCode(secret: string, now = Date.now()) {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  let base = trimmed;
  let period = 30;
  let digits = 6;
  if (trimmed.toLowerCase().startsWith("otpauth://")) {
    const url = new URL(trimmed);
    base = url.searchParams.get("secret") || "";
    period = Number(url.searchParams.get("period") || 30) || 30;
    digits = Number(url.searchParams.get("digits") || 6) || 6;
  }
  const keyBytes = base32Decode(base);
  if (!keyBytes.length) return null;
  const counter = Math.floor(now / 1000 / period);
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setUint32(0, Math.floor(counter / 2 ** 32), false);
  view.setUint32(4, counter >>> 0, false);
  const hmacKey = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, buf));
  const offset = sig[sig.length - 1] & 0xf;
  const bin = ((sig[offset] & 0x7f) << 24) | (sig[offset + 1] << 16) | (sig[offset + 2] << 8) | sig[offset + 3];
  const mod = 10 ** digits;
  const code = (bin % mod).toString().padStart(digits, "0");
  const remain = period - (Math.floor(now / 1000) % period);
  return { code, remain, period };
}

function base32Decode(input: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const idx = alphabet.indexOf(char);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function randomBase32(length = 32) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => alphabet[b % 32]).join("");
}
