import { b64, b64d } from "@/client/crypto";

export type SharePayload = {
  title: string;
  kind: string;
  username?: string;
  password?: string;
  url?: string;
  notes?: string;
  totp?: string;
  createdAt: string;
};

export type ShareDoc = {
  ciphertext: string;
  iv: string;
  expiresAt: string;
  maxViews: number;
  views: number;
  createdBy: string;
  createdAt: string;
};

export type ShareReadResult =
  | { ok: true; payload: SharePayload; remainingViews: number; expiresAt: string; oneTime: boolean }
  | { ok: false; reason: "not_found" | "expired" | "consumed" | "bad_key" | "error" };

export function b64UrlEncode(bytes: Uint8Array): string {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function b64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = b64d(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  out.set(raw);
  return out;
}

export function randomShareId(): string {
  return b64UrlEncode(crypto.getRandomValues(new Uint8Array(18)));
}

export async function encryptSharePayload(payload: SharePayload): Promise<{ iv: string; ciphertext: string; keyFragment: string }> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return {
    iv: b64(iv),
    ciphertext: b64(ct),
    keyFragment: b64UrlEncode(rawKey),
  };
}

export async function decryptSharePayload(iv: string, ciphertext: string, keyFragment: string): Promise<SharePayload> {
  const rawKey = b64UrlDecode(keyFragment.trim());
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(iv) }, key, b64d(ciphertext));
  return JSON.parse(new TextDecoder().decode(plain)) as SharePayload;
}

export function buildShareUrl(shareId: string, keyFragment: string, origin = "https://pm.example.com"): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}/share?id=${encodeURIComponent(shareId)}#${keyFragment}`;
}

export function isShareExpired(expiresAt: string, nowMs: number = Date.now()): boolean {
  const ts = Date.parse(expiresAt);
  return !Number.isFinite(ts) || ts <= nowMs;
}
