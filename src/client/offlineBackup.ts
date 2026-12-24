// Self-contained v2 Offline Encrypted Backup Envelope (100% offline unlock with PIN + Secret Key)
// Backed by 6-copy atomic GFS rotation in Electron (3 daily + 2 weekly + 1 monthly) or localStorage in web.

import { b64, b64d, randomB64, wipe } from "@/client/crypto";
import {
  aesGcmDecryptRaw,
  aesGcmEncryptRaw,
  deriveKekV2,
  importAes256Key,
  unwrapVaultKeyV2,
  wrapVaultKeyV2,
} from "@/client/cryptoV2";
import type { Box } from "@/client/types";

export const OFFLINE_BACKUP_FORMAT_VERSION = 2;

export type SelfContainedOfflineBackup = {
  formatVersion: 2;
  uid: string;
  email: string;
  cryptoVersion: 2;
  kdf: "pbkdf2-sha256";
  kdfIterations: 600000;
  kdfSalt: string;
  wrappedVaultKey: Box;
  /** v1.2.48: salt of the master password (not secret). Present = the backup opens with master password + Secret Key. */
  masterKdfSalt?: string;
  savedAt: string;
  slot: string;
  itemCount: number;
  iv: string;
  ct: string;
  aad: string;
};

export type RotatingBackupSlotInfo = {
  slot: string;
  tier: "daily" | "weekly" | "monthly";
  file: string;
  periodKey: string;
  savedAt: string;
  itemCount: number;
  sizeBytes: number;
};

export type RotatingBackupSummary = {
  totalCopies: number;
  maxCopies: number;
  dailyCount: number;
  weeklyCount: number;
  monthlyCount: number;
  slots: RotatingBackupSlotInfo[];
};

export function aadOfflineBackup(uid: string): string {
  return `pm2:${uid}:offline-backup:v2`;
}

/**
 * Creates a self-contained offline encrypted backup carrying its own kdfSalt + wrappedVaultKey
 * so the vault can be unlocked 100% offline using ONLY PIN + Secret Key.
 */
export async function createSelfContainedOfflineBackup<T>(params: {
  uid: string;
  email: string;
  pin?: string;
  secretKey?: string;
  kdfSalt?: string;
  wrappedVaultKey?: Box;
  masterKdfSalt?: string;
  vaultKeyRaw32: Uint8Array;
  payload: T;
  itemCount?: number;
  slot?: string;
}): Promise<SelfContainedOfflineBackup> {
  if (params.vaultKeyRaw32.length !== 32) {
    throw new Error("invalid_vault_key_length");
  }
  const salt = params.kdfSalt || randomB64(16);
  let wrappedVaultKey = params.wrappedVaultKey;
  if (!wrappedVaultKey) {
    if (!params.pin || !params.secretKey) {
      throw new Error("pin_and_secret_key_required");
    }
    const kek = await deriveKekV2(params.pin, params.secretKey, salt);
    wrappedVaultKey = await wrapVaultKeyV2(kek, params.vaultKeyRaw32, params.uid);
  }
  const vk = await importAes256Key(params.vaultKeyRaw32);
  const aad = aadOfflineBackup(params.uid);
  const plainBytes = new TextEncoder().encode(JSON.stringify(params.payload));
  const box = await aesGcmEncryptRaw(vk, plainBytes, aad);
  return {
    formatVersion: OFFLINE_BACKUP_FORMAT_VERSION,
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    cryptoVersion: 2,
    kdf: "pbkdf2-sha256",
    kdfIterations: 600000,
    kdfSalt: salt,
    wrappedVaultKey,
    ...(params.masterKdfSalt ? { masterKdfSalt: params.masterKdfSalt } : {}),
    savedAt: new Date().toISOString(),
    slot: params.slot || "daily-0",
    itemCount: Number(params.itemCount || 0),
    iv: box.iv,
    ct: box.ct,
    aad,
  };
}

/**
 * Unlocks a self-contained offline encrypted backup 100% offline using ONLY PIN + Secret Key.
 */
export async function unlockSelfContainedOfflineBackup<T>(params: {
  backup: SelfContainedOfflineBackup;
  pin: string;
  secretKey: string;
}): Promise<{ payload: T; vaultKeyRaw32: Uint8Array }> {
  const { backup, pin, secretKey } = params;
  if (!backup || backup.formatVersion !== 2 || backup.cryptoVersion !== 2) {
    throw new Error("unsupported_backup_format");
  }
  const kek = await deriveKekV2(pin, secretKey, backup.kdfSalt);
  const unwrapped = await unwrapVaultKeyV2(kek, backup.wrappedVaultKey, backup.uid);
  const vaultKeyRaw32 = unwrapped.raw;
  try {
    const vk = unwrapped.key;
    const expectedAad = aadOfflineBackup(backup.uid);
    if (backup.aad && backup.aad !== expectedAad) {
      throw new Error("backup_aad_mismatch");
    }
    const plainBytes = await aesGcmDecryptRaw(vk, { iv: backup.iv, ct: backup.ct }, expectedAad);
    const payload = JSON.parse(new TextDecoder().decode(plainBytes)) as T;
    return { payload, vaultKeyRaw32 };
  } catch (err) {
    wipe(vaultKeyRaw32);
    throw err;
  }
}

/**
 * v1.2.48: opens a backup made with the master password: the master password is turned into the same vault key the
 * app uses (PBKDF2-SHA256, 600,000 rounds, the salt saved in the backup), which then unlocks it with the Secret Key.
 */
export async function unlockOfflineBackupWithMaster<T>(params: {
  backup: SelfContainedOfflineBackup;
  masterPassword: string;
  secretKey: string;
}): Promise<{ payload: T; vaultKeyRaw32: Uint8Array }> {
  if (!params.backup?.masterKdfSalt) throw new Error("backup_needs_pin");
  const { deriveKeys } = await import("@/client/crypto");
  const keys = await deriveKeys(params.masterPassword, params.backup.masterKdfSalt);
  return unlockSelfContainedOfflineBackup<T>({ backup: params.backup, pin: keys.vault, secretKey: params.secretKey });
}

/**
 * v1.2.48: the offline unlock path. Backups from 1.2.48 on are opened with the master password (masterKdfSalt set);
 * older envelopes keep the PIN path they were made with.
 */
export async function openOfflineBackupForUnlock<T>(backup: SelfContainedOfflineBackup, password: string, secretKey: string) {
  if (backup.masterKdfSalt) return unlockOfflineBackupWithMaster<T>({ backup, masterPassword: password, secretKey });
  // v1.2.52: backups before 1.2.48 were locked with this fixed word, which anyone can read in the source.
  if (password === "local-snapshot") throw new Error("backup_needs_pin");
  return unlockSelfContainedOfflineBackup<T>({ backup, pin: password, secretKey });
}

type DesktopBackupApi = {
  backupSave?: (accountId: string, envelope: SelfContainedOfflineBackup) => Promise<RotatingBackupSummary>;
  backupList?: (accountId: string) => Promise<RotatingBackupSummary>;
  backupRead?: (accountId: string, slot?: string) => Promise<SelfContainedOfflineBackup | null>;
  backupClear?: (accountId: string) => Promise<boolean>;
};

function getDesktopBackupApi(): DesktopBackupApi | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { pm169Desktop?: DesktopBackupApi; desktopBridge?: DesktopBackupApi };
  return w.pm169Desktop || w.desktopBridge || null;
}

function webBackupKey(email: string): string {
  return `pm169:offline-backup-v2:${email.trim().toLowerCase()}`;
}

export async function saveOfflineBackup(email: string, envelope: SelfContainedOfflineBackup): Promise<RotatingBackupSummary> {
  const desk = getDesktopBackupApi();
  if (desk?.backupSave) {
    return await desk.backupSave(email.trim().toLowerCase(), envelope);
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(webBackupKey(email), JSON.stringify(envelope));
    }
  } catch { /* ignore quota */ }
  return {
    totalCopies: 1,
    maxCopies: 6,
    dailyCount: 1,
    weeklyCount: 0,
    monthlyCount: 0,
    slots: [
      {
        slot: "daily-0",
        tier: "daily",
        file: "localStorage",
        periodKey: envelope.savedAt.slice(0, 10),
        savedAt: envelope.savedAt,
        itemCount: envelope.itemCount,
        sizeBytes: JSON.stringify(envelope).length,
      },
    ],
  };
}

export async function listOfflineBackups(email: string): Promise<RotatingBackupSummary> {
  const desk = getDesktopBackupApi();
  if (desk?.backupList) {
    return await desk.backupList(email.trim().toLowerCase());
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(webBackupKey(email));
      if (raw) {
        const parsed = JSON.parse(raw) as SelfContainedOfflineBackup;
        return {
          totalCopies: 1,
          maxCopies: 6,
          dailyCount: 1,
          weeklyCount: 0,
          monthlyCount: 0,
          slots: [
            {
              slot: "daily-0",
              tier: "daily",
              file: "localStorage",
              periodKey: parsed.savedAt.slice(0, 10),
              savedAt: parsed.savedAt,
              itemCount: parsed.itemCount,
              sizeBytes: raw.length,
            },
          ],
        };
      }
    }
  } catch { /* ignore */ }
  return { totalCopies: 0, maxCopies: 6, dailyCount: 0, weeklyCount: 0, monthlyCount: 0, slots: [] };
}

export async function readOfflineBackup(email: string, slot?: string): Promise<SelfContainedOfflineBackup | null> {
  const desk = getDesktopBackupApi();
  if (desk?.backupRead) {
    return await desk.backupRead(email.trim().toLowerCase(), slot);
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(webBackupKey(email));
      return raw ? (JSON.parse(raw) as SelfContainedOfflineBackup) : null;
    }
  } catch { /* ignore */ }
  return null;
}
