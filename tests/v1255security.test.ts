// v1.2.55: e-mail reset waits 1 hour (rules) with cancel + 24 h undo, master-keyed documents survive a master change
// (escrow), the password section in Settings, 1-hour lock in a browser tab, inline-script hashes in the CSP.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextVkEscrow, olderKeys, openVkEscrow, sealVkEscrow } from "../src/client/vaultKeyEscrow";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
let n = 0;
async function ok(name: string, fn: () => void | Promise<void>) { await fn(); n++; console.log(`  [PASS] ${n}. ${name}`); }

const rules = read("firestore.rules");
const state = read("src/ui/state.tsx");
const fv = read("src/lib/firebaseVault.ts");

async function main() {

await ok("rules: the key copy opens only 1–25 h after a server-stamped request; old wrapping copy cannot be swapped or deleted", () => {
  assert.ok(/docId == "recovery" && resetReady\(userEmail\)/.test(rules));
  assert.ok(/duration\.value\(1, 'h'\)/.test(rules) && /duration\.value\(25, 'h'\)/.test(rules));
  assert.ok(/data\.atTs == request\.time/.test(rules), "the request time comes from the server");
  assert.ok(/data\.encPriv == get\(\/databases\/\$\(database\)\/documents\/users\/\$\(userEmail\)\)\.data\.encPriv/.test(rules));
  assert.ok(/allow delete: if verifiedOwner\(userEmail\) && docId in \["recovery", "recoveryMeta", "resetRequest"\]/.test(rules), "prevMaster is not deletable");
});

await ok("app: reset waits for the gate before reading the key copy; flag instead of the key elsewhere", () => {
  const fin = state.slice(state.indexOf("async function finishEmailReset"), state.indexOf("async function resetGate"));
  assert.ok(fin.indexOf("await resetGate(normalized)") > -1 && fin.indexOf("await resetGate(normalized)") < fin.indexOf("readEmailRecovery(normalized)"));
  assert.ok(/cancelResetRequest\(normalized\)/.test(fin), "a finished reset closes the request");
  const ensure = state.slice(state.indexOf("async function ensureEmailRecovery"), state.indexOf("async function openWithPassword"));
  assert.ok(ensure.includes("readEmailRecoveryOn(email)") && !ensure.includes("readEmailRecovery(email)"));
  assert.ok(!read("src/ui/CryptoV2SecurityCard.tsx").includes("readEmailRecovery(email)"));
  assert.ok(/batch\.set\(doc\(session\.db, "users", session\.email, "private", "recoveryMeta"\), \{ on: true/.test(fv));
});

await ok("other devices: pending request alert with «İptal et», undo needs the old master password", () => {
  const dv = read("src/ui/DevicesView.tsx");
  assert.ok(dv.includes("watchResetRequest") && dv.includes('data-testid="pending-reset-cancel"') && dv.includes("row.deviceId !== deviceId()"));
  const undo = state.slice(state.indexOf("async function undoEmailReset"), state.indexOf("async function cancelPendingReset"));
  assert.ok(undo.indexOf("unwrapPrivate(prev.encPriv, old.vault)") < undo.indexOf("undoEmailMasterReset("), "proved before it is written");
  assert.ok(/prevMaster"\), \{ encPriv: before\.encPriv, kdfSalt: before\.kdfSalt, atTs: serverTimestamp\(\) \}/.test(fv));
});

await ok("escrow: older master keys are kept sealed for the RSA pair and open again", async () => {
  const pair = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["wrapKey", "unwrapKey", "encrypt", "decrypt"]);
  const spki = Buffer.from(await crypto.subtle.exportKey("spki", pair.publicKey)).toString("base64");
  const a = nextVkEscrow(null, "KEY-A");
  const b = nextVkEscrow(a, "KEY-B");
  assert.deepEqual(b, { cur: "KEY-B", old: ["KEY-A"] });
  assert.deepEqual(nextVkEscrow(b, "KEY-B"), b);
  const sealed = await sealVkEscrow(b, spki, "Ali@X.com");
  const opened = await openVkEscrow(sealed, pair.privateKey, "ali@x.com");
  assert.deepEqual(opened, b);
  assert.deepEqual(olderKeys(opened, "KEY-C"), ["KEY-B", "KEY-A"]);
  await assert.rejects(() => openVkEscrow(sealed, pair.privateKey, "bob@x.com"), "bound to the account");
  const opener = state.slice(state.indexOf("function masterBlobOpener"), state.indexOf("async function decryptAccount"));
  assert.ok(opener.includes("olderKeys(await escrow(), vaultRaw)") && opener.includes("encryptJson(vaultKey, value)"));
  const change = state.slice(state.indexOf("async function changeMasterPassword"), state.indexOf("async function renewRecoveryCode"));
  assert.ok(change.indexOf("VK_ESCROW_BLOB") < change.indexOf('"auth/change-password"'), "old key escrowed before the change");
  assert.ok(change.indexOf("unwrapPrivate(account.user.encPriv, old.vault)") < change.indexOf('"auth/change-password"'));
});

await ok("settings: password section, two-step on with a checked code, new recovery/backup codes", () => {
  const card = read("src/ui/PasswordSecurityCard.tsx");
  for (const id of ["change-master-save", "recovery-code-make", "two-step-start", "two-step-save", "backup-codes-make", "pending-reset-row"]) assert.ok(card.includes(`data-testid="${id}"`), id);
  assert.ok(card.includes("otpauth://totp/"));
  const on = state.slice(state.indexOf("async function turnOnTwoStep"), state.indexOf("async function renewBackupCodes"));
  assert.ok(on.indexOf('throw new ApiError(401, "invalid_totp")') < on.indexOf("saveSecrets("), "only a working code turns it on");
  assert.ok(read("src/ui/App.tsx").includes('<PasswordSecurityCard account={active} />'));
});

await ok("browser tab: locks after 1 hour once by default; desktop/phone keep «until restart»", async () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
  g.window = { matchMedia: () => ({ matches: false }), navigator: {} };
  const { loadSettings } = await import("../src/client/settings");
  const first = loadSettings();
  assert.equal(first.autoLockMode, "idle");
  assert.equal(first.autoLockMinutes, 60);
  store.set("pm169-device", JSON.stringify({ ...first, autoLockMode: "until_device_restart" }));
  assert.equal(loadSettings().autoLockMode, "until_device_restart", "a later own choice stays");
  store.clear();
  (g.window as Record<string, unknown>).desktopBridge = {};
  assert.equal(loadSettings().autoLockMode, "until_device_restart", "desktop app unchanged");
  delete g.window; delete g.localStorage;
});

await ok("CSP: every inline script of the build is hashed (web + desktop)", async () => {
  const { inlineScriptHashes, withScriptHashes } = await import(String("../scripts/csp-hashes.mjs"));
  const html = `<script>a()</script><script src="/x.js"></script><script type="application/json">{"x":1}</script><script id="s">b()</script>`;
  const hashes = inlineScriptHashes(html) as Set<string>;
  assert.equal(hashes.size, 2);
  const csp = withScriptHashes("default-src 'self'; script-src 'self' 'unsafe-inline' 'sha256-OLD='; style-src 'self'", hashes) as string;
  assert.ok(!csp.includes("sha256-OLD=") && [...hashes].every((h) => csp.includes(h)) && csp.includes("style-src 'self'"));
  assert.ok(read("scripts/build-firebase.mjs").includes('"scripts/csp-hashes.mjs"'));
  const embedded = await import(String("../desktop/embeddedServer.cjs"));
  const both = (embedded.default || embedded) as { cspWithHashes: (c: string, h: Set<string>) => string; STRICT_CSP: string };
  assert.ok(both.cspWithHashes(both.STRICT_CSP, hashes).includes([...hashes][0]));
});

console.log(`v1.2.55 security: ${n}/7 passed`);
}
main().catch((error) => { console.error(error); process.exit(1); });
