// Admin-Approved Asymmetric Recovery (RSA-OAEP + SHA-256 Fingerprint Pinning + Ephemeral One-Time Transfer)
// + Printable / PDF Emergency Kit (Acil Durum Kiti)

import { b64, b64d, randomB64, wipe } from "@/client/crypto";
import {
  aadAdminTransfer,
  aesGcmDecryptRaw,
  aesGcmEncryptRaw,
  deriveRecoveryKeyV2,
  importAes256Key,
  type AdminRecoveryWrap,
} from "@/client/cryptoV2";
import type { Box } from "@/client/types";

export const EMERGENCY_KIT_WARNING_TR =
  "UYARI: Bu Acil Durum Kitini buluta, Google Drive'a, iCloud'a veya e-postaya KAYDETMEYİN. Yalnızca kağıt çıktı alarak veya çevrimdışı güvenli bir ortamda fiziksel olarak saklayın.";

export const EMERGENCY_KIT_WARNING_EN =
  "WARNING: Do NOT save this Emergency Kit to the cloud, Google Drive, iCloud, or email. Keep it physically printed on paper or in an offline secure safe only.";

export const DEFAULT_ADMIN_EMAIL = "owner@example.com";

/**
 * Exact SHA-256 fingerprint of the live RSA-OAEP SPKI public key stored in
 * your-firebase-project Firestore at publicKeys/owner@example.com.
 */
export const PINNED_ADMIN_FINGERPRINT =
  "BBF7B5D7:3CBC8449:7AECF24A:8705B1DB:42F2FE97:12D6F7C5:87F9223E:E90AC94E";

const TRUSTED_ADMIN_PIN_KEY = "pm169:trusted-admin-fp:v2";

export function getTrustedAdminFingerprint(): string {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem(TRUSTED_ADMIN_PIN_KEY);
      if (saved && normalizeFingerprint(saved).length === 64) return saved;
    }
  } catch { /* ignore */ }
  return PINNED_ADMIN_FINGERPRINT;
}

export function saveTrustedAdminFingerprint(fingerprint: string): void {
  if (normalizeFingerprint(fingerprint).length !== 64) {
    throw new Error("invalid_fingerprint");
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(TRUSTED_ADMIN_PIN_KEY, fingerprint);
    }
  } catch { /* ignore */ }
}

export async function verifyAdminPublicKeyPin(spkiB64: string): Promise<{
  matched: boolean;
  actualFingerprint: string;
  pinnedFingerprint: string;
}> {
  const actualFingerprint = await computePublicKeyFingerprint(spkiB64);
  const pinnedFingerprint = getTrustedAdminFingerprint();
  return {
    matched: normalizeFingerprint(actualFingerprint) === normalizeFingerprint(pinnedFingerprint),
    actualFingerprint,
    pinnedFingerprint,
  };
}

export type AdminTransferEnvelope = {
  iv: string;
  ct: string;
  salt: string;
  uid: string;
  expiresAt: string;
  aad: string;
};

export type EmergencyKitData = {
  email: string;
  uid: string;
  secretKey: string;
  recoveryCode: string;
  createdAt: string;
  adminFingerprint?: string | null;
};

export function normalizeFingerprint(fp: string): string {
  return String(fp || "")
    .toUpperCase()
    .replace(/[^0-9A-F]/g, "");
}

/**
 * Computes SHA-256 fingerprint of an RSA-OAEP SPKI public key (formatted in 8-hex-char groups).
 */
export async function computePublicKeyFingerprint(spkiB64: string): Promise<string> {
  const spkiBytes = b64d(spkiB64);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(spkiBytes)));
  const hex = Array.from(digest)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join("");
  const groups: string[] = [];
  for (let i = 0; i < hex.length; i += 8) {
    groups.push(hex.slice(i, i + 8));
  }
  return groups.join(":");
}

/**
 * Wraps the member's 32-byte VaultKey under the Admin's RSA-OAEP (2048/3072-bit) SHA-256 public key
 * AFTER strictly verifying the pinned SHA-256 public key fingerprint.
 */
export async function wrapVaultKeyForAdmin(
  vaultKeyRaw32: Uint8Array,
  adminSpkiB64: string,
  expectedPinnedFingerprint: string
): Promise<AdminRecoveryWrap> {
  if (vaultKeyRaw32.length !== 32) {
    throw new Error("invalid_vault_key_length");
  }
  const actualFingerprint = await computePublicKeyFingerprint(adminSpkiB64);
  const expectedNorm = normalizeFingerprint(expectedPinnedFingerprint);
  const actualNorm = normalizeFingerprint(actualFingerprint);
  if (!expectedNorm || expectedNorm.length !== 64 || expectedNorm !== actualNorm) {
    throw new Error("admin_fingerprint_mismatch");
  }

  const pubKey = await crypto.subtle.importKey(
    "spki",
    b64d(adminSpkiB64),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"]
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    pubKey,
    new Uint8Array(vaultKeyRaw32)
  );
  return {
    wrappedKeyB64: b64(encrypted),
    adminFingerprint: actualFingerprint,
    algorithm: "RSA-OAEP-SHA256",
    createdAt: new Date().toISOString(),
  };
}

function generateOneTimeTransferCode(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let val = 0n;
  for (const b of bytes) val = (val << 8n) | BigInt(b);
  let chars = "";
  for (let i = 25; i >= 0; i--) {
    chars += alphabet[Number((val >> BigInt(i * 5)) & 31n)];
  }
  return `TRF-${chars.slice(0, 5)}-${chars.slice(5, 10)}-${chars.slice(10, 15)}-${chars.slice(15, 20)}-${chars.slice(20, 26)}`;
}

async function ensureDecryptableRsaPrivateKey(privateKey: CryptoKey): Promise<CryptoKey> {
  if (privateKey.usages.includes("decrypt")) {
    return privateKey;
  }
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey));
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      new Uint8Array(pkcs8),
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["decrypt"]
    );
  } finally {
    wipe(pkcs8);
  }
}

/**
 * Admin approves member recovery:
 * 1. Decrypts member's adminRecoveryWrap locally with Admin's RSA-OAEP private key.
 * 2. Generates a high-entropy one-time transfer code (shown once to Admin).
 * 3. Wraps VaultKey in an expiring AES-256-GCM envelope keyed by PBKDF2-SHA256(oneTimeCode).
 * VaultKey is NEVER stored or transferred in plaintext.
 */
export async function adminApproveRecoveryTransfer(
  adminPrivateKey: CryptoKey,
  adminRecoveryWrapB64: string,
  memberUid: string,
  ttlMinutes = 15
): Promise<{ oneTimeCode: string; transferEnvelope: AdminTransferEnvelope }> {
  const decryptKey = await ensureDecryptableRsaPrivateKey(adminPrivateKey);
  const vkRaw = new Uint8Array(
    await crypto.subtle.decrypt({ name: "RSA-OAEP" }, decryptKey, b64d(adminRecoveryWrapB64))
  );
  try {
    if (vkRaw.length !== 32) {
      throw new Error("invalid_vault_key_length");
    }
    const oneTimeCode = generateOneTimeTransferCode();
    const salt = randomB64(16);
    const ephemeralKey = await deriveRecoveryKeyV2(oneTimeCode, salt);
    const aad = aadAdminTransfer(memberUid);
    const box: Box = await aesGcmEncryptRaw(ephemeralKey, vkRaw, aad);
    const expiresAt = new Date(Date.now() + Math.max(1, ttlMinutes) * 60_000).toISOString();
    return {
      oneTimeCode,
      transferEnvelope: {
        iv: box.iv,
        ct: box.ct,
        salt,
        uid: memberUid,
        expiresAt,
        aad,
      },
    };
  } finally {
    wipe(vkRaw);
  }
}

/**
 * Member claims the Admin-approved recovery transfer using the one-time transfer code.
 */
export async function memberClaimAdminTransfer(
  transferEnvelope: AdminTransferEnvelope,
  oneTimeCode: string,
  memberUid: string,
  nowMs = Date.now()
): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  if (transferEnvelope.uid !== memberUid) {
    throw new Error("transfer_uid_mismatch");
  }
  const expiresMs = Date.parse(transferEnvelope.expiresAt);
  if (!Number.isFinite(expiresMs) || nowMs > expiresMs) {
    throw new Error("transfer_expired");
  }
  const ephemeralKey = await deriveRecoveryKeyV2(oneTimeCode, transferEnvelope.salt);
  const expectedAad = aadAdminTransfer(memberUid);
  const raw = await aesGcmDecryptRaw(
    ephemeralKey,
    { iv: transferEnvelope.iv, ct: transferEnvelope.ct },
    expectedAad
  );
  if (raw.length !== 32) {
    wipe(raw);
    throw new Error("invalid_vault_key_length");
  }
  const key = await importAes256Key(raw);
  return { key, raw };
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Generates a crisp, self-contained printable/PDF HTML Emergency Kit document.
 */
export function buildEmergencyKitHtml(kit: EmergencyKitData, lang: "tr" | "en" = "tr"): string {
  const en = lang === "en";
  const warning = en ? EMERGENCY_KIT_WARNING_EN : EMERGENCY_KIT_WARNING_TR;
  return `<!doctype html>
<html lang="${en ? "en" : "tr"}">
<head>
<meta charset="utf-8" />
<title>169 Password Manager — ${en ? "Emergency Kit" : "Acil Durum Kiti"}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #ffffff; margin: 0; padding: 24px; }
  .sheet { max-width: 720px; margin: 0 auto; border: 2px solid #0f172a; border-radius: 14px; padding: 28px; }
  .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 20px; }
  .brand { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; color: #0f172a; }
  .badge { font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: #0f172a; color: #ffffff; }
  .warning { background: #fef2f2; border: 2px solid #dc2626; color: #991b1b; border-radius: 10px; padding: 14px 16px; font-weight: 700; font-size: 13px; line-height: 1.5; margin-bottom: 20px; }
  .row { margin-bottom: 16px; }
  .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #475569; font-weight: 700; margin-bottom: 6px; }
  .value { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 15px; font-weight: 700; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; word-break: break-all; color: #0f172a; }
  .secret { font-size: 16px; letter-spacing: 0.04em; background: #fffbeb; border-color: #d97706; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .pin-box { margin-top: 18px; border: 1px dashed #94a3b8; border-radius: 8px; padding: 14px; }
  .foot { margin-top: 20px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
  @media print { body { padding: 0; } .sheet { border-width: 1.5px; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div class="brand">169 Password Manager — ${en ? "Emergency Kit" : "Acil Durum Kiti"}</div>
      <span class="badge">CRYPTO v2 · ZERO-KNOWLEDGE</span>
    </div>
    <div class="warning">${escapeHtml(warning)}</div>
    <div class="meta-grid">
      <div class="row">
        <div class="label">${en ? "Account Email" : "Hesap E-postası"}</div>
        <div class="value">${escapeHtml(kit.email)}</div>
      </div>
      <div class="row">
        <div class="label">${en ? "Account UID" : "Hesap Kimliği (UID)"}</div>
        <div class="value">${escapeHtml(kit.uid)}</div>
      </div>
    </div>
    <div class="row">
      <div class="label">128-bit Secret Key (${en ? "Required on new devices" : "Yeni cihazlarda gerekli"})</div>
      <div class="value secret">${escapeHtml(kit.secretKey)}</div>
    </div>
    <div class="row">
      <div class="label">${en ? "Zero-Knowledge Recovery Code" : "Sıfır-Bilgi Kurtarma Kodu"}</div>
      <div class="value secret">${escapeHtml(kit.recoveryCode)}</div>
    </div>
    ${kit.adminFingerprint ? `<div class="row">
      <div class="label">${en ? "Pinned Admin Recovery Key Fingerprint (SHA-256)" : "Doğrulanmış Yönetici Kurtarma Anahtarı Parmak İzi (SHA-256)"}</div>
      <div class="value" style="font-size:12px;">${escapeHtml(kit.adminFingerprint)}</div>
    </div>` : ""}
    <div class="pin-box">
      <div class="label">${en ? "Master PIN / Password (write by hand on paper only)" : "Ana Kasa Şifresi / PIN (yalnızca kağıda el yazısıyla not alın)"}</div>
      <div style="height:28px;border-bottom:1px solid #cbd5e1;"></div>
    </div>
    <div class="foot">
      <span>${en ? "Created:" : "Oluşturulma:"} ${escapeHtml(kit.createdAt)}</span>
      <span>169 Password Manager · PBKDF2-SHA256 (600,000) + AES-256-GCM</span>
    </div>
  </div>
</body>
</html>`;
}

export function printEmergencyKit(kit: EmergencyKitData, lang: "tr" | "en" = "tr"): void {
  const html = buildEmergencyKitHtml(kit, lang);
  const win = window.open("", "_blank", "noopener,noreferrer,width=820,height=920");
  if (!win) {
    downloadEmergencyKitHtml(kit, lang);
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      /* ignore print dialog errors */
    }
  }, 250);
}

export function downloadEmergencyKitHtml(kit: EmergencyKitData, lang: "tr" | "en" = "tr"): void {
  const html = buildEmergencyKitHtml(kit, lang);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `169-PM-Acil-Durum-Kiti-${kit.email.replace(/[^a-z0-9@._-]/gi, "_")}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
