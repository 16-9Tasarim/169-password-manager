import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

import { b64d, exportPublic, generateRsa, randomB64 } from "../src/client/crypto";
import {
  CROCKFORD_ALPHABET,
  buildKdfInputMaterial,
  encodeSecretKey,
  generateSecretKey,
  isValidSecretKey,
  parseSecretKey,
} from "../src/client/secretKey";
import {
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
  type VaultUserV2Doc,
} from "../src/client/cryptoV2";
import {
  EMERGENCY_KIT_WARNING_TR,
  adminApproveRecoveryTransfer,
  buildEmergencyKitHtml,
  computePublicKeyFingerprint,
  memberClaimAdminTransfer,
  wrapVaultKeyForAdmin,
} from "../src/client/emergencyKit";
import {
  executeSafeV1ToV2Migration,
  prepareV2Upgrade,
} from "../src/client/migrationV2";
import { emptyEntry, emptyLogin, type EntryData } from "../src/client/types";

const require = createRequire(import.meta.url);
const { createPinAttemptStore } = require("../desktop/pinAttempts.cjs");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

async function run() {
  console.log("Running Crypto v2 + Secret Key + Emergency Kit + Migration v2 unit tests...");

  // 1. 28-char Crockford Base32 128-bit Secret Key
  await test("1a. Secret Key format is PM2-XXXX-... (28 Crockford Base32 chars) and round-trips 128 bits exactly", async () => {
    const { formatted, raw } = await generateSecretKey();
    assert.match(formatted, /^PM2-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){6}$/);
    const body = formatted.replace(/^PM2-/, "").replace(/-/g, "");
    assert.equal(body.length, 28);
    assert.equal(raw.length, 16);
    assert.equal(await isValidSecretKey(formatted), true);

    const parsed = await parseSecretKey(formatted.toLowerCase().replace(/-/g, " "));
    assert.equal(parsed.formatted, formatted);
    assert.deepEqual(parsed.raw, raw);

    // Deterministic re-encode of known 16 bytes (all 0xFF tests top 2 padding bits = 0)
    const allOnes = new Uint8Array(16).fill(0xff);
    const encOnes = await encodeSecretKey(allOnes);
    const decOnes = await parseSecretKey(encOnes);
    assert.deepEqual(decOnes.raw, allOnes);
  });

  await test("1b. Secret Key rejects 1-char tamper via SHA-256 checksum", async () => {
    const { formatted } = await generateSecretKey();
    const chars = formatted.split("");
    // Tamper a character in the payload (index 6)
    const orig = chars[6];
    const nextIdx = (CROCKFORD_ALPHABET.indexOf(orig) + 1) % CROCKFORD_ALPHABET.length;
    chars[6] = CROCKFORD_ALPHABET[nextIdx];
    const tampered = chars.join("");
    await assert.rejects(() => parseSecretKey(tampered), /invalid_secret_key_checksum|invalid_secret_key_padding/);
    assert.equal(await isValidSecretKey(tampered), false);
  });

  await test("1c. Secret Key strictly validates top 2 padding bits == 0 on decode", async () => {
    const { formatted } = await generateSecretKey();
    // First Base32 char after PM2- is at index 4. Valid 128-bit payload always has index 0..7 (top 2 bits = 00).
    // Setting it to 'Z' (value 31 = 0b11111) sets top 2 padding bits != 0.
    const badPadding = "PM2-Z" + formatted.slice(5);
    await assert.rejects(() => parseSecretKey(badPadding), /invalid_secret_key_padding/);
  });

  // 2. Exact utf8(pin) || 0x00 || rawSecretKey16 KDF input separation
  await test("2. KDF input material uses exact 0x00 separator and distinguishes boundary splits", async () => {
    const raw16a = new Uint8Array(16).fill(0x41); // 'A' * 16
    const mat = buildKdfInputMaterial("1234", raw16a);
    assert.equal(mat.length, 4 + 1 + 16);
    assert.equal(mat[0], 0x31);
    assert.equal(mat[3], 0x34);
    assert.equal(mat[4], 0x00);
    assert.equal(mat[5], 0x41);

    // Different PIN/key boundary splits must produce different KEKs
    const salt = randomB64(16);
    const skA = new Uint8Array([0x34, ...new Array(15).fill(0x55)]); // starts with '4'
    const skB = new Uint8Array([0x33, 0x34, ...new Array(14).fill(0x55)]); // starts with '34'
    const kek1 = await deriveKekV2("123", skA, salt);
    const kek2 = await deriveKekV2("12", skB, salt);
    const { raw: vkRaw } = await generateVaultKeyV2();
    const wrapped1 = await wrapVaultKeyV2(kek1, vkRaw, "uid-sep");
    await assert.rejects(() => unwrapVaultKeyV2(kek2, wrapped1, "uid-sep"));
  });

  // 3. Envelope encryption, wrappedVaultKey, wrappedVaultKeyRecovery, wrappedItemKey, AAD tamper, fresh 96-bit IV
  await test("3a. wrappedVaultKey, wrappedVaultKeyRecovery, encPrivV2 & ItemKey round-trip with strict AAD", async () => {
    const uid = "uid-test-001";
    const salt = randomB64(16);
    const recSalt = randomB64(16);
    const { formatted: sk } = await generateSecretKey();
    const kek = await deriveKekV2("4829", sk, salt, KDF_V2_ITERATIONS);
    const { key: vk, raw: vkRaw } = await generateVaultKeyV2();
    const recCode = generateRecoveryCodeV2();
    const rsa = await generateRsa();

    const wVk = await wrapVaultKeyV2(kek, vkRaw, uid);
    const wRec = await wrapVaultKeyRecoveryV2(recCode, recSalt, vkRaw, uid);
    const encPriv = await wrapPrivateKeyV2(vk, rsa.privateKey, uid);

    assert.equal(b64d(wVk.iv).length, 12);
    assert.equal(b64d(wRec.iv).length, 12);
    assert.equal(b64d(encPriv.iv).length, 12);

    const unVk = await unwrapVaultKeyV2(kek, wVk, uid);
    assert.deepEqual(unVk.raw, vkRaw);
    const unRec = await unwrapVaultKeyRecoveryV2(recCode, recSalt, wRec, uid);
    assert.deepEqual(unRec.raw, vkRaw);
    const unPriv = await unwrapPrivateKeyV2(unVk.key, encPriv, uid);
    assert.equal(unPriv.type, "private");

    // Wrong UID AAD must throw OperationError
    await assert.rejects(() => unwrapVaultKeyV2(kek, wVk, "uid-wrong"), { name: "OperationError" });
    await assert.rejects(() => unwrapVaultKeyRecoveryV2(recCode, recSalt, wRec, "uid-wrong"), { name: "OperationError" });
    await assert.rejects(() => unwrapPrivateKeyV2(unVk.key, encPriv, "uid-wrong"), { name: "OperationError" });

    // Item-level wrappedItemKey + payload AAD
    const entry: EntryData = {
      ...emptyEntry("web"),
      name: "Bank Account",
      url: "https://bank.example.com",
      logins: [{ ...emptyLogin(), id: "l1", description: "Main", user: "ali", pass: "S3cr3t!Pass" }],
      note: "note",
      favorite: true,
    };
    const sealed = await sealItemV2(vk, uid, "item-42", 3, entry);
    assert.equal(sealed.v, 2);
    assert.equal(b64d(sealed.wrappedItemKey.iv).length, 12);
    assert.equal(b64d(sealed.iv).length, 12);

    const opened = await openItemV2(vk, uid, "item-42", 3, sealed.wrappedItemKey, sealed.iv, sealed.ct);
    assert.equal(opened.data.name, "Bank Account");
    assert.equal(opened.data.logins[0]?.pass, "S3cr3t!Pass");

    // Tampered uid / itemId / rev AAD MUST fail
    await assert.rejects(() => openItemV2(vk, "uid-other", "item-42", 3, sealed.wrappedItemKey, sealed.iv, sealed.ct), { name: "OperationError" });
    await assert.rejects(() => openItemV2(vk, uid, "item-99", 3, sealed.wrappedItemKey, sealed.iv, sealed.ct), { name: "OperationError" });
    await assert.rejects(() => openItemV2(vk, uid, "item-42", 2, sealed.wrappedItemKey, sealed.iv, sealed.ct), { name: "OperationError" });
  });

  await test("3b. Every AES-GCM write produces a fresh unique 96-bit (12-byte) IV", async () => {
    const { key: vk, raw: vkRaw } = await generateVaultKeyV2();
    const { formatted: sk } = await generateSecretKey();
    const kek = await deriveKekV2("9999", sk, randomB64(16));
    const ivs = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const box = await wrapVaultKeyV2(kek, vkRaw, "uid-iv");
      assert.equal(b64d(box.iv).length, 12);
      ivs.add(box.iv);
    }
    assert.equal(ivs.size, 20);
    // Also check sealItemV2 produces distinct IVs for wrappedItemKey and payload
    const dummy: EntryData = { ...emptyEntry("memo"), name: "n", note: "hi" };
    const s1 = await sealItemV2(vk, "uid-iv", "i1", 1, dummy);
    const s2 = await sealItemV2(vk, "uid-iv", "i1", 1, dummy);
    assert.notEqual(s1.iv, s2.iv);
    assert.notEqual(s1.wrappedItemKey.iv, s2.wrappedItemKey.iv);
  });

  // 4. Admin RSA-OAEP + SHA-256 fingerprint pinning + ephemeral one-time transfer + Emergency Kit HTML warning
  await test("4. Admin RSA-OAEP fingerprint pinning, ephemeral one-time transfer & Emergency Kit warning", async () => {
    const adminRsa = await generateRsa();
    const adminSpki = await exportPublic(adminRsa.publicKey);
    const pinnedFp = await computePublicKeyFingerprint(adminSpki);
    assert.equal(pinnedFp.replace(/:/g, "").length, 64);

    const { raw: memberVkRaw } = await generateVaultKeyV2();

    // Wrong fingerprint MUST be rejected
    await assert.rejects(
      () => wrapVaultKeyForAdmin(memberVkRaw, adminSpki, "00000000:11111111:22222222:33333333:44444444:55555555:66666666:77777777"),
      /admin_fingerprint_mismatch/
    );

    // Matching pinned fingerprint succeeds
    const adminWrap = await wrapVaultKeyForAdmin(memberVkRaw, adminSpki, pinnedFp);
    assert.equal(adminWrap.algorithm, "RSA-OAEP-SHA256");
    assert.equal(adminWrap.adminFingerprint, pinnedFp);

    // Admin approves recovery -> produces ephemeral one-time code + encrypted transfer envelope
    const { oneTimeCode, transferEnvelope } = await adminApproveRecoveryTransfer(
      adminRsa.privateKey,
      adminWrap.wrappedKeyB64,
      "member-uid-7",
      15
    );
    assert.match(oneTimeCode, /^TRF-/);

    // Member claims with correct one-time code
    const claimed = await memberClaimAdminTransfer(transferEnvelope, oneTimeCode, "member-uid-7");
    assert.deepEqual(claimed.raw, memberVkRaw);

    // Wrong UID or expired transfer MUST fail
    await assert.rejects(() => memberClaimAdminTransfer(transferEnvelope, oneTimeCode, "wrong-uid"), /transfer_uid_mismatch/);
    await assert.rejects(
      () => memberClaimAdminTransfer(transferEnvelope, oneTimeCode, "member-uid-7", Date.now() + 60 * 60_000),
      /transfer_expired/
    );

    // Emergency Kit HTML contains mandatory physical-only warning
    const html = buildEmergencyKitHtml({
      email: "user@example.com",
      uid: "member-uid-7",
      secretKey: (await generateSecretKey()).formatted,
      recoveryCode: generateRecoveryCodeV2(),
      createdAt: new Date().toISOString(),
      adminFingerprint: pinnedFp,
    }, "tr");
    assert.ok(html.replaceAll("&#39;", "'").includes(EMERGENCY_KIT_WARNING_TR));
  });

  // 5. Electron 5-attempt local PIN counter
  await test("5. Electron 5-attempt PIN counter counts 1..4, triggers lockout & wipe on 5th, and resets", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pm169-pin-test-"));
    const filePath = path.join(tmpDir, "pin-attempts.json");
    const wiped: string[] = [];
    const store = createPinAttemptStore({
      filePath,
      maxAttempts: 5,
      onLockout: (acct: string) => wiped.push(acct),
    });

    assert.deepEqual(store.status("Test@Example.com"), { count: 0, max: 5, remaining: 5, lockedOut: false });
    for (let i = 1; i <= 4; i++) {
      const st = store.recordFailure("Test@Example.com");
      assert.equal(st.count, i);
      assert.equal(st.remaining, 5 - i);
      assert.equal(st.lockedOut, false);
      assert.equal(wiped.length, 0);
    }
    const fifth = store.recordFailure("test@example.com");
    assert.deepEqual(fifth, { count: 5, max: 5, remaining: 0, lockedOut: true });
    assert.deepEqual(wiped, ["test@example.com"]);

    // Persistence check across new store instance
    const reloaded = createPinAttemptStore({ filePath, maxAttempts: 5 });
    assert.deepEqual(reloaded.status("test@example.com"), { count: 5, max: 5, remaining: 0, lockedOut: true });

    const reset = reloaded.reset("test@example.com");
    assert.deepEqual(reset, { count: 0, max: 5, remaining: 5, lockedOut: false });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 6. Safe round-trip verified v1 -> v2 migration
  await test("6a. Safe v1->v2 migration passes round-trip and deletes private/recovery ONLY after verification", async () => {
    const rsa = await generateRsa();
    const pubSpki = await exportPublic(rsa.publicKey);
    const fp = await computePublicKeyFingerprint(pubSpki);
    const prep = await prepareV2Upgrade({
      uid: "uid-mig-ok",
      email: "demo@example.com",
      adminPublicKeySpki: pubSpki,
      adminPinnedFingerprint: fp,
    });

    const events: string[] = [];
    let storedDoc: VaultUserV2Doc | null = null;
    let deletedRecovery = false;
    let savedSk = "";

    const res = await executeSafeV1ToV2Migration({
      prepared: prep,
      newPin: "4321",
      rsaPrivateKey: rsa.privateKey,
      publicKeySpki: pubSpki,
      v1BackupSnapshot: { items: 12 },
      emergencyKitConfirmed: true,
      rememberDevice: false,
      adapters: {
        saveLocalV1Backup: async () => { events.push("backup"); },
        writeVaultUserV2: async (_uid, doc) => {
          events.push("write_v2");
          assert.equal("secretKey" in (doc as unknown as Record<string, unknown>), false);
          assert.equal("vaultKey" in (doc as unknown as Record<string, unknown>), false);
          assert.equal(doc.emailRecoveryEnabled, false);
          storedDoc = doc;
        },
        readVaultUserV2: async () => {
          events.push("read_v2");
          return storedDoc;
        },
        deleteOldEmailRecovery: async () => {
          events.push("delete_old_recovery");
          deletedRecovery = true;
        },
        saveLocalSecretKey: async (_email, sk) => {
          events.push("save_local_sk");
          savedSk = sk;
        },
      },
    });

    assert.equal(res.ok, true);
    assert.equal(deletedRecovery, true);
    assert.equal(savedSk, prep.secretKey);
    assert.deepEqual(events, ["backup", "write_v2", "read_v2", "delete_old_recovery", "save_local_sk"]);
  });

  await test("6b. Simulated round-trip failure aborts cleanly and NEVER deletes old private/recovery", async () => {
    const rsa = await generateRsa();
    const pubSpki = await exportPublic(rsa.publicKey);
    const prep = await prepareV2Upgrade({
      uid: "uid-mig-fail",
      email: "demo@example.com",
    });

    let storedDoc: VaultUserV2Doc | null = null;
    let deletedRecovery = false;

    const res = await executeSafeV1ToV2Migration({
      prepared: prep,
      newPin: "4321",
      rsaPrivateKey: rsa.privateKey,
      publicKeySpki: pubSpki,
      v1BackupSnapshot: { items: 12 },
      emergencyKitConfirmed: true,
      adapters: {
        saveLocalV1Backup: async () => undefined,
        writeVaultUserV2: async (_uid, doc) => {
          // Simulate corrupted ciphertext stored on server
          storedDoc = { ...doc, wrappedVaultKey: { iv: doc.wrappedVaultKey.iv, ct: randomB64(48) } };
        },
        readVaultUserV2: async () => storedDoc,
        deleteOldEmailRecovery: async () => {
          deletedRecovery = true;
        },
        saveLocalSecretKey: async () => undefined,
      },
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.stage, "round_trip_verification");
      assert.equal(res.oldRecoveryDeleted, false);
    }
    assert.equal(deletedRecovery, false);
  });

  console.log(`\nAll ${passed} Crypto v2 unit tests passed!`);
}

run().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
