// Crypto v2 — Envelope Encryption (PBKDF2-SHA256 600,000 + 128-bit Secret Key + Random 256-bit VaultKey + ItemKey + AAD + Fresh 96-bit IV)
// Zero WASM/CSP dependency; native WebCrypto only.

import { b64, b64d, freshIv96, wipe } from "@/client/crypto";
import { buildKdfInputMaterial, parseSecretKey } from "@/client/secretKey";
import type { Box, EntryData } from "@/client/types";
import { normalizeEntry } from "@/client/types";

export const KDF_V2_ALGO = "pbkdf2-sha256" as const;
export const KDF_V2_ITERATIONS = 600_000 as const;

export type SealedItemV2 = {
  v: 2;
  rev: number;
  wrappedItemKey: Box;
  iv: string;
  ct: string;
};

export type AdminRecoveryWrap = {
  wrappedKeyB64: string;
  adminFingerprint: string;
  algorithm: "RSA-OAEP-SHA256";
  createdAt: string;
};

export type VaultUserV2Doc = {
  uid: string;
  email: string;
  cryptoVersion: 2;
  kdf: typeof KDF_V2_ALGO;
  kdfIterations: typeof KDF_V2_ITERATIONS;
  kdfSalt: string;
  recSalt: string;
  wrappedVaultKey: Box;
  wrappedVaultKeyRecovery: Box;
  adminRecoveryWrap?: AdminRecoveryWrap | null;
  encPrivV2: Box;
  publicKey: string;
  emailRecoveryEnabled: boolean;
  updatedAt: string;
};

// Exact AAD specifications
export function aadVaultKey(uid: string): string {
  return `pm2:${uid}:vk:v2`;
}

export function aadRecoveryKey(uid: string): string {
  return `pm2:${uid}:rk:v2`;
}

export function aadPrivateKey(uid: string): string {
  return `pm2:${uid}:priv:v2`;
}

export function aadItemKey(uid: string, itemId: string, rev: number): string {
  return `pm2:${uid}:${itemId}:ik:v${rev}`;
}

export function aadItemPayload(uid: string, itemId: string, rev: number): string {
  return `pm2:${uid}:${itemId}:v${rev}`;
}

export function aadAdminTransfer(uid: string): string {
  return `pm2:${uid}:admin-transfer:v2`;
}

function encodeAad(aad: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(aad);
}

/**
 * Derives 256-bit AES-GCM KEK from:
 * PBKDF2-SHA256(utf8(pinOrPassword) || 0x00 || rawSecretKey16, kdfSalt, 600_000)
 */
export async function deriveKekV2(
  pinOrPassword: string,
  secretKeyFormattedOrRaw: string | Uint8Array,
  kdfSaltB64: string,
  iterations = KDF_V2_ITERATIONS
): Promise<CryptoKey> {
  if (iterations !== KDF_V2_ITERATIONS) {
    throw new Error("kdf_downgrade");
  }
  const raw16 =
    typeof secretKeyFormattedOrRaw === "string"
      ? (await parseSecretKey(secretKeyFormattedOrRaw)).raw
      : new Uint8Array(secretKeyFormattedOrRaw);
  const material = buildKdfInputMaterial(pinOrPassword, raw16);
  try {
    const baseKey = await crypto.subtle.importKey("raw", new Uint8Array(material), "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: b64d(kdfSaltB64),
        iterations,
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  } finally {
    wipe(material);
    wipe(raw16);
  }
}

/**
 * Derives 256-bit AES-GCM key from a high-entropy recovery or one-time transfer code.
 */
export async function deriveRecoveryKeyV2(
  recoveryCode: string,
  saltB64: string,
  iterations = KDF_V2_ITERATIONS
): Promise<CryptoKey> {
  if (iterations !== KDF_V2_ITERATIONS) {
    throw new Error("kdf_downgrade");
  }
  const normalized = String(recoveryCode || "").trim().toUpperCase().replace(/\s+/g, "");
  if (normalized.length < 16) {
    throw new Error("invalid_recovery_code");
  }
  const raw = new TextEncoder().encode(normalized);
  try {
    const baseKey = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: b64d(saltB64),
        iterations,
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  } finally {
    wipe(raw);
  }
}

/**
 * Generates a fresh random 256-bit VaultKey (VK).
 */
export async function generateVaultKeyV2(): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await importAes256Key(raw);
  return { key, raw };
}

export async function importAes256Key(raw32: Uint8Array): Promise<CryptoKey> {
  if (raw32.length !== 32) {
    throw new Error("invalid_aes_key_length");
  }
  return crypto.subtle.importKey("raw", new Uint8Array(raw32), { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function aesGcmEncryptRaw(key: CryptoKey, plaintext: Uint8Array, aad: string): Promise<Box> {
  const iv = freshIv96();
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encodeAad(aad) },
    key,
    new Uint8Array(plaintext)
  );
  return { iv: b64(iv), ct: b64(ct) };
}

export async function aesGcmDecryptRaw(key: CryptoKey, box: Box, aad: string): Promise<Uint8Array> {
  const iv = b64d(box.iv);
  if (iv.length !== 12) {
    throw new Error("invalid_iv_length");
  }
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: encodeAad(aad) },
    key,
    b64d(box.ct)
  );
  return new Uint8Array(plain);
}

/**
 * wrappedVaultKey = AES-256-GCM(KEK, VK_raw32, iv=fresh96, aad="pm2:<uid>:vk:v2")
 */
export async function wrapVaultKeyV2(kek: CryptoKey, vaultKeyRaw32: Uint8Array, uid: string): Promise<Box> {
  if (vaultKeyRaw32.length !== 32) throw new Error("invalid_vault_key_length");
  return aesGcmEncryptRaw(kek, vaultKeyRaw32, aadVaultKey(uid));
}

export async function unwrapVaultKeyV2(
  kek: CryptoKey,
  wrappedVaultKey: Box,
  uid: string
): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  const raw = await aesGcmDecryptRaw(kek, wrappedVaultKey, aadVaultKey(uid));
  if (raw.length !== 32) {
    wipe(raw);
    throw new Error("invalid_vault_key_length");
  }
  const key = await importAes256Key(raw);
  return { key, raw };
}

/**
 * wrappedVaultKeyRecovery = AES-256-GCM(KDF(recoveryCode, recSalt, 600000), VK_raw32, iv=fresh96, aad="pm2:<uid>:rk:v2")
 */
export async function wrapVaultKeyRecoveryV2(
  recoveryCode: string,
  recSaltB64: string,
  vaultKeyRaw32: Uint8Array,
  uid: string
): Promise<Box> {
  if (vaultKeyRaw32.length !== 32) throw new Error("invalid_vault_key_length");
  const recKey = await deriveRecoveryKeyV2(recoveryCode, recSaltB64);
  return aesGcmEncryptRaw(recKey, vaultKeyRaw32, aadRecoveryKey(uid));
}

export async function unwrapVaultKeyRecoveryV2(
  recoveryCode: string,
  recSaltB64: string,
  wrappedVaultKeyRecovery: Box,
  uid: string
): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  const recKey = await deriveRecoveryKeyV2(recoveryCode, recSaltB64);
  const raw = await aesGcmDecryptRaw(recKey, wrappedVaultKeyRecovery, aadRecoveryKey(uid));
  if (raw.length !== 32) {
    wipe(raw);
    throw new Error("invalid_vault_key_length");
  }
  const key = await importAes256Key(raw);
  return { key, raw };
}

/**
 * encPrivV2 = AES-256-GCM(VK, rsaPrivatePkcs8, iv=fresh96, aad="pm2:<uid>:priv:v2")
 */
export async function wrapPrivateKeyV2(vaultKey: CryptoKey, rsaPrivateKey: CryptoKey, uid: string): Promise<Box> {
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", rsaPrivateKey));
  try {
    return await aesGcmEncryptRaw(vaultKey, pkcs8, aadPrivateKey(uid));
  } finally {
    wipe(pkcs8);
  }
}

export async function unwrapPrivateKeyV2(vaultKey: CryptoKey, encPrivV2: Box, uid: string): Promise<CryptoKey> {
  const pkcs8 = await aesGcmDecryptRaw(vaultKey, encPrivV2, aadPrivateKey(uid));
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      new Uint8Array(pkcs8),
      { name: "RSA-OAEP", hash: "SHA-256" },
      true,
      ["unwrapKey", "decrypt"]
    );
  } finally {
    wipe(pkcs8);
  }
}

/**
 * Item-level envelope encryption:
 * - wrappedItemKey = AES-256-GCM(VK, itemKeyRaw32, iv=fresh96, aad="pm2:<uid>:<itemId>:ik:v<rev>")
 * - item ciphertext = AES-256-GCM(ItemKey, utf8(json), iv=fresh96, aad="pm2:<uid>:<itemId>:v<rev>")
 */
export async function sealItemV2(
  vaultKey: CryptoKey,
  uid: string,
  itemId: string,
  rev: number,
  data: EntryData
): Promise<SealedItemV2> {
  const itemKeyRaw = crypto.getRandomValues(new Uint8Array(32));
  try {
    const itemKey = await importAes256Key(itemKeyRaw);
    const wrappedItemKey = await aesGcmEncryptRaw(vaultKey, itemKeyRaw, aadItemKey(uid, itemId, rev));
    const payloadBytes = new TextEncoder().encode(JSON.stringify(data));
    const sealed = await aesGcmEncryptRaw(itemKey, payloadBytes, aadItemPayload(uid, itemId, rev));
    return {
      v: 2,
      rev,
      wrappedItemKey,
      iv: sealed.iv,
      ct: sealed.ct,
    };
  } finally {
    wipe(itemKeyRaw);
  }
}

export async function openItemV2(
  vaultKey: CryptoKey,
  uid: string,
  itemId: string,
  rev: number,
  wrappedItemKey: Box,
  iv: string,
  ct: string
): Promise<{ data: EntryData; itemKey: CryptoKey }> {
  const itemKeyRaw = await aesGcmDecryptRaw(vaultKey, wrappedItemKey, aadItemKey(uid, itemId, rev));
  try {
    const itemKey = await importAes256Key(itemKeyRaw);
    const plainBytes = await aesGcmDecryptRaw(itemKey, { iv, ct }, aadItemPayload(uid, itemId, rev));
    const parsed = JSON.parse(new TextDecoder().decode(plainBytes));
    return { data: normalizeEntry(parsed), itemKey };
  } finally {
    wipe(itemKeyRaw);
  }
}

/**
 * Generates a high-entropy 128-bit Recovery Code (Crockford Base32).
 */
export function generateRecoveryCodeV2(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let val = 0n;
  for (const b of bytes) val = (val << 8n) | BigInt(b);
  let chars = "";
  for (let i = 25; i >= 0; i--) {
    chars += alphabet[Number((val >> BigInt(i * 5)) & 31n)];
  }
  return `RC2-${chars.slice(0, 5)}-${chars.slice(5, 10)}-${chars.slice(10, 15)}-${chars.slice(15, 20)}-${chars.slice(20, 26)}`;
}
