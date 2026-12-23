// Safe Round-Trip Verified v1 -> v2 Migration
// Exact 5-step sequence:
//   Step 1: Take encrypted local v1 backup first (abort if backup fails)
//   Step 2: Generate fresh 128-bit Secret Key, 256-bit VaultKey, Recovery Code & require Emergency Kit confirmation
//   Step 3: Write v2 envelope to vaultUsers/{uid} (NEVER writing Secret Key or raw VaultKey)
//   Step 4: From-scratch round-trip verification using ONLY vaultUsers/{uid} + newPin + SecretKey (zero cached keys)
//   Step 5: Delete old users/{email}/private/recovery ONLY after Step 4 passes 100%

import { randomB64, wipe } from "@/client/crypto";
import {
  KDF_V2_ALGO,
  KDF_V2_ITERATIONS,
  deriveKekV2,
  generateRecoveryCodeV2,
  generateVaultKeyV2,
  openItemV2,
  sealItemV2,
  unwrapPrivateKeyV2,
  unwrapVaultKeyRecoveryV2,
  unwrapVaultKeyV2,
  wrapPrivateKeyV2,
  wrapVaultKeyRecoveryV2,
  wrapVaultKeyV2,
  type AdminRecoveryWrap,
  type VaultUserV2Doc,
} from "@/client/cryptoV2";
import { wrapVaultKeyForAdmin, type EmergencyKitData } from "@/client/emergencyKit";
import { idbSet } from "@/client/idb";
import { generateSecretKey, saveLocalSecretKey } from "@/client/secretKey";
import { emptyEntry, emptyLogin } from "@/client/types";

export type PreparedV2Upgrade = {
  uid: string;
  email: string;
  secretKey: string;
  recoveryCode: string;
  kdfSalt: string;
  recSalt: string;
  vaultKeyRaw: Uint8Array;
  vaultKey: CryptoKey;
  adminRecoveryWrap: AdminRecoveryWrap | null;
  kit: EmergencyKitData;
};

export type MigrationV2Adapters = {
  saveLocalV1Backup: (backupId: string, payload: unknown) => Promise<void>;
  writeVaultUserV2: (uid: string, doc: VaultUserV2Doc) => Promise<void>;
  readVaultUserV2: (uid: string) => Promise<VaultUserV2Doc | null>;
  deleteOldEmailRecovery: (email: string) => Promise<void>;
  saveLocalSecretKey?: (email: string, secretKey: string, rememberDevice: boolean) => Promise<void>;
};

export type MigrationV2Result =
  | {
      ok: true;
      uid: string;
      email: string;
      cryptoVersion: 2;
      backupId: string;
      doc: VaultUserV2Doc;
    }
  | {
      ok: false;
      stage: "backup" | "confirmation" | "write" | "round_trip_verification" | "cleanup";
      error: string;
      oldRecoveryDeleted: false;
    };

/**
 * Prepares fresh v2 key material and Emergency Kit data BEFORE anything is written to Firestore.
 */
export async function prepareV2Upgrade(params: {
  uid: string;
  email: string;
  adminPublicKeySpki?: string | null;
  adminPinnedFingerprint?: string | null;
}): Promise<PreparedV2Upgrade> {
  const email = params.email.trim().toLowerCase();
  const { formatted: secretKey, raw: skRaw } = await generateSecretKey();
  wipe(skRaw);
  const { key: vaultKey, raw: vaultKeyRaw } = await generateVaultKeyV2();
  const recoveryCode = generateRecoveryCodeV2();
  const kdfSalt = randomB64(16);
  const recSalt = randomB64(16);

  let adminRecoveryWrap: AdminRecoveryWrap | null = null;
  if (params.adminPublicKeySpki && params.adminPinnedFingerprint) {
    adminRecoveryWrap = await wrapVaultKeyForAdmin(
      vaultKeyRaw,
      params.adminPublicKeySpki,
      params.adminPinnedFingerprint
    );
  }

  const createdAt = new Date().toISOString();
  const kit: EmergencyKitData = {
    email,
    uid: params.uid,
    secretKey,
    recoveryCode,
    createdAt,
    adminFingerprint: adminRecoveryWrap?.adminFingerprint || null,
  };

  return {
    uid: params.uid,
    email,
    secretKey,
    recoveryCode,
    kdfSalt,
    recSalt,
    vaultKeyRaw,
    vaultKey,
    adminRecoveryWrap,
    kit,
  };
}

/**
 * From-scratch round-trip verification using ONLY the written vaultUsers/{uid} document + newPin + SecretKey.
 * Zero cached keys are used.
 */
export async function verifyV2RoundTripFromScratch(params: {
  doc: VaultUserV2Doc;
  uid: string;
  newPin: string;
  secretKey: string;
  recoveryCode: string;
}): Promise<boolean> {
  const { doc, uid, newPin, secretKey, recoveryCode } = params;
  // Security invariant: secretKey or raw vaultKey MUST NEVER exist in the stored document
  const rawRecord = doc as unknown as Record<string, unknown>;
  if ("secretKey" in rawRecord || "vaultKey" in rawRecord || "vaultKeyRaw" in rawRecord) {
    throw new Error("forbidden_secret_field_in_firestore_doc");
  }
  if (doc.cryptoVersion !== 2 || doc.kdf !== KDF_V2_ALGO || doc.kdfIterations !== KDF_V2_ITERATIONS) {
    throw new Error("invalid_v2_kdf_metadata");
  }

  // 1. Derive KEK from scratch using PIN + SecretKey + stored kdfSalt
  const freshKek = await deriveKekV2(newPin, secretKey, doc.kdfSalt, doc.kdfIterations);

  // 2. Unwrap VaultKey from scratch
  const unwrappedVk = await unwrapVaultKeyV2(freshKek, doc.wrappedVaultKey, uid);
  // 3. Unwrap VaultKey from Recovery Code and confirm exact 32-byte equality
  const unwrappedRecVk = await unwrapVaultKeyRecoveryV2(
    recoveryCode,
    doc.recSalt,
    doc.wrappedVaultKeyRecovery,
    uid
  );
  try {
    let diff = 0;
    for (let i = 0; i < 32; i++) {
      diff |= unwrappedVk.raw[i] ^ unwrappedRecVk.raw[i];
    }
    if (diff !== 0) {
      throw new Error("recovery_vault_key_mismatch");
    }

    // 4. Unwrap RSA private key using unwrapped VaultKey
    const priv = await unwrapPrivateKeyV2(unwrappedVk.key, doc.encPrivV2, uid);
    if (!priv || priv.type !== "private") {
      throw new Error("private_key_unwrap_failed");
    }

    // 5. Round-trip seal & open a verification item with wrappedItemKey + AAD
    const probeEntry = {
      ...emptyEntry("web"),
      name: "pm2-roundtrip-probe",
      url: "https://your-firebase-project.web.app",
      logins: [{ ...emptyLogin(), id: "probe", description: "probe", user: doc.email, pass: "probe-verify-ok" }],
      note: "roundtrip",
    };
    const sealed = await sealItemV2(unwrappedVk.key, uid, "roundtrip-probe-1", 1, probeEntry);
    const opened = await openItemV2(
      unwrappedVk.key,
      uid,
      "roundtrip-probe-1",
      1,
      sealed.wrappedItemKey,
      sealed.iv,
      sealed.ct
    );
    if (opened.data.name !== "pm2-roundtrip-probe" || opened.data.logins[0]?.pass !== "probe-verify-ok") {
      throw new Error("item_roundtrip_mismatch");
    }
    return true;
  } finally {
    wipe(unwrappedVk.raw);
    wipe(unwrappedRecVk.raw);
  }
}

/**
 * Executes the safe 5-step v1 -> v2 migration.
 */
export async function executeSafeV1ToV2Migration(params: {
  prepared: PreparedV2Upgrade;
  newPin: string;
  rsaPrivateKey: CryptoKey;
  publicKeySpki: string;
  v1BackupSnapshot: unknown;
  emergencyKitConfirmed: boolean;
  rememberDevice?: boolean;
  adapters: MigrationV2Adapters;
}): Promise<MigrationV2Result> {
  const { prepared, newPin, rsaPrivateKey, publicKeySpki, v1BackupSnapshot, emergencyKitConfirmed, adapters } = params;
  const backupId = `v1-pre-v2-backup:${prepared.email}:${Date.now()}`;

  if (!emergencyKitConfirmed) {
    return {
      ok: false,
      stage: "confirmation",
      error: "emergency_kit_not_confirmed",
      oldRecoveryDeleted: false,
    };
  }

  // Step 1: Take encrypted local v1 backup FIRST (abort if backup fails)
  try {
    await adapters.saveLocalV1Backup(backupId, v1BackupSnapshot);
  } catch (err) {
    return {
      ok: false,
      stage: "backup",
      error: err instanceof Error ? err.message : "v1_backup_failed",
      oldRecoveryDeleted: false,
    };
  }

  // Step 2 & 3: Build v2 envelope and write to vaultUsers/{uid}
  let v2Doc: VaultUserV2Doc;
  try {
    const kek = await deriveKekV2(newPin, prepared.secretKey, prepared.kdfSalt);
    const wrappedVaultKey = await wrapVaultKeyV2(kek, prepared.vaultKeyRaw, prepared.uid);
    const wrappedVaultKeyRecovery = await wrapVaultKeyRecoveryV2(
      prepared.recoveryCode,
      prepared.recSalt,
      prepared.vaultKeyRaw,
      prepared.uid
    );
    const encPrivV2 = await wrapPrivateKeyV2(prepared.vaultKey, rsaPrivateKey, prepared.uid);

    v2Doc = {
      uid: prepared.uid,
      email: prepared.email,
      cryptoVersion: 2,
      kdf: KDF_V2_ALGO,
      kdfIterations: KDF_V2_ITERATIONS,
      kdfSalt: prepared.kdfSalt,
      recSalt: prepared.recSalt,
      wrappedVaultKey,
      wrappedVaultKeyRecovery,
      adminRecoveryWrap: prepared.adminRecoveryWrap,
      encPrivV2,
      publicKey: publicKeySpki,
      emailRecoveryEnabled: false,
      updatedAt: new Date().toISOString(),
    };

    await adapters.writeVaultUserV2(prepared.uid, v2Doc);
  } catch (err) {
    return {
      ok: false,
      stage: "write",
      error: err instanceof Error ? err.message : "v2_write_failed",
      oldRecoveryDeleted: false,
    };
  }

  // Step 4: From-scratch round-trip verification reading back vaultUsers/{uid}
  try {
    const storedDoc = await adapters.readVaultUserV2(prepared.uid);
    if (!storedDoc) {
      throw new Error("v2_doc_readback_missing");
    }
    await verifyV2RoundTripFromScratch({
      doc: storedDoc,
      uid: prepared.uid,
      newPin,
      secretKey: prepared.secretKey,
      recoveryCode: prepared.recoveryCode,
    });
  } catch (err) {
    // CRITICAL: Do NOT delete old private/recovery when round-trip fails!
    return {
      ok: false,
      stage: "round_trip_verification",
      error: err instanceof Error ? err.message : "round_trip_failed",
      oldRecoveryDeleted: false,
    };
  }

  // Step 5: ONLY after Step 4 passes 100%, delete old users/{email}/private/recovery and save Secret Key locally
  try {
    await adapters.deleteOldEmailRecovery(prepared.email);
    const remember = Boolean(params.rememberDevice);
    if (adapters.saveLocalSecretKey) {
      await adapters.saveLocalSecretKey(prepared.email, prepared.secretKey, remember);
    } else {
      await saveLocalSecretKey(prepared.email, prepared.secretKey, { rememberDevice: remember });
    }
  } catch (err) {
    return {
      ok: false,
      stage: "cleanup",
      error: err instanceof Error ? err.message : "cleanup_failed",
      oldRecoveryDeleted: false,
    };
  } finally {
    wipe(prepared.vaultKeyRaw);
  }

  return {
    ok: true,
    uid: prepared.uid,
    email: prepared.email,
    cryptoVersion: 2,
    backupId,
    doc: v2Doc,
  };
}

/**
 * Default local v1 backup writer using IndexedDB.
 */
export async function defaultSaveLocalV1Backup(backupId: string, payload: unknown): Promise<void> {
  await idbSet("cache", backupId, {
    backupId,
    createdAt: new Date().toISOString(),
    payload,
  });
}
