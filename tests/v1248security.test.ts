// v1.2.48: fixes from the security review (no change to e-mail reset, which the owner keeps on purpose).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deriveKeys, randomB64 } from "../src/client/crypto";
import { createSelfContainedOfflineBackup, openOfflineBackupForUnlock, unlockOfflineBackupWithMaster, unlockSelfContainedOfflineBackup } from "../src/client/offlineBackup";
import { generateSecretKey } from "../src/client/secretKey";

const read = (p: string) => readFileSync(p, "utf8");
let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) { await fn(); passed += 1; console.log(`  [PASS] ${name}`); }

(async () => {
await check("1. offline backups are locked with the master password + Secret Key, not a fixed word", async () => {
  const card = read("src/ui/OfflineBackupsCard.tsx");
  assert.ok(!card.includes('"local-snapshot"'), "fixed PIN removed");
  assert.ok(card.includes("pin: account.vaultRaw") && card.includes("masterKdfSalt: account.user.kdfSalt"));
  const salt = randomB64(16);
  const keys = await deriveKeys("doğru-şifre", salt);
  const sk = (await generateSecretKey()).formatted;
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const backup = await createSelfContainedOfflineBackup({ uid: "u1", email: "a@example.com", pin: keys.vault, secretKey: sk, masterKdfSalt: salt, vaultKeyRaw32: raw, payload: { items: [1, 2] } });
  assert.equal(backup.masterKdfSalt, salt);
  const opened = await unlockOfflineBackupWithMaster<{ items: number[] }>({ backup, masterPassword: "doğru-şifre", secretKey: sk });
  assert.deepEqual(opened.payload.items, [1, 2]);
  await assert.rejects(unlockOfflineBackupWithMaster({ backup, masterPassword: "yanlış", secretKey: sk }));
  await assert.rejects(unlockSelfContainedOfflineBackup({ backup, pin: "local-snapshot", secretKey: sk }), "the old fixed word no longer opens it");
  // the app's offline unlock path (state.tsx) opens it with the master password typed on the lock screen
  const viaUnlock = await openOfflineBackupForUnlock<{ items: number[] }>(backup, "doğru-şifre", sk);
  assert.deepEqual(viaUnlock.payload.items, [1, 2]);
  await assert.rejects(openOfflineBackupForUnlock(backup, "yanlış", sk));
  const state = read("src/ui/state.tsx");
  assert.ok(state.includes("await openOfflineBackupForUnlock<") && !state.includes("pin: password,"), "unlock uses the master-password path");
});

await check("1b. v1.2.50: with a saved session but no internet the unlock tries the offline backup; a real refusal does not", async () => {
  const { isConnectivityCode } = await import("../src/client/unlockPlan");
  for (const code of ["unavailable", "google_step_profile", "auth/network-request-failed", "Failed to fetch"]) assert.ok(isConnectivityCode(code), code);
  for (const code of ["permission-denied", "wrong_master", "account_missing", "invalid_credentials"]) assert.ok(!isConnectivityCode(code), code);
  assert.ok(isConnectivityCode("permission-denied", false), "the browser says it is offline");
  const state = read("src/ui/state.tsx");
  const meCatch = state.slice(state.indexOf('me = await api<{ user: PublicUser }>("me"'), state.indexOf("const route = chooseUnlockRoute("));
  assert.ok(meCatch.includes("isConnectivityCode(") && meCatch.includes("await openFromOfflineBackup()"), "saved-session path falls back");
  assert.ok(meCatch.indexOf("openFromOfflineBackup") < meCatch.indexOf("if (!isSessionMissingCode(code)"), "before the early rethrow");
  assert.ok((state.match(/await openFromOfflineBackup\(\)/g) || []).length >= 3, "saved session, auth/prepare and password-login paths");
});

await check("2. no «1234» default PIN; 2FA backup codes come from the secure random source", () => {
  const card = read("src/ui/CryptoV2SecurityCard.tsx");
  assert.ok(!card.includes('|| "1234"'));
  const app = read("src/ui/App.tsx");
  assert.ok(!/Math\.random\(\)\.toString\(36\)\.slice\(2, 10\)/.test(app), "Math.random backup codes removed");
  assert.ok(app.includes("export function backupCodes(") && app.includes("crypto.getRandomValues(new Uint8Array(length))"));
});

await check("3. CSV export asks who you are first; the lock window has no password-free «remembered vault» button", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes("function ExportCsvButton(") && app.includes("await v.confirmOwner(active.user.email, password)"));
  assert.ok(app.includes('data-testid="export-csv-ask"'));
  assert.ok(!app.includes('v.unlockDevice(email).then(onClose)'), "device-only unlock button removed");
});

await check("4. desktop never writes the Secret Key as plain text", () => {
  const main = read("desktop/main.cjs");
  const save = main.slice(main.indexOf('ipcMain.handle("pm169:secret-key-save"'), main.indexOf('ipcMain.handle("pm169:secret-key-read"'));
  assert.ok(save.includes("if (!safeStorage.isEncryptionAvailable()) return false;"));
  assert.ok(!save.includes("plain: val"));
});

console.log(`\nv1.2.48 security checks: ${passed}/5 passed`);
})().catch((error) => { console.error(error); process.exit(1); });
