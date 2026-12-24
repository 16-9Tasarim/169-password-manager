// v1.2.52–1.2.53: offline unlock rules, weak old backups, remembered key in the OS store, 6-character minimum, reset warning.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { newMasterResets } from "../src/client/devices";
import { masterAllowed } from "../src/client/passwords";
import { createSelfContainedOfflineBackup, openOfflineBackupForUnlock } from "../src/client/offlineBackup";
import { generateSecretKey } from "../src/client/secretKey";
import { isConnectivityCode } from "../src/client/unlockPlan";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const desk = createRequire(import.meta.url)("../desktop/offlineBackup.cjs");

(async () => {
  // 1. A refusal by the server never opens the offline backup.
  for (const code of ["auth/user-disabled", "account_disabled", "auth/wrong-password", "auth/invalid-credential", "auth/too-many-requests", "permission-denied", "wrong_master"]) assert.equal(isConnectivityCode(code, true), false, code);
  assert.equal(isConnectivityCode("auth/network-request-failed", true), true);
  const state = read("src/ui/state.tsx");
  assert.ok(!/\n\s+if \(await openFromOfflineBackup\(\)\) return;\n\s+if \(isProviderMismatchCode/.test(state));
  assert.equal(state.split("await openFromOfflineBackup()").length - 1, 3);
  assert.ok(state.includes("opened.payload?.twoFactor && !isTrusted2faDevice(sessionEmail)"));
  assert.ok(read("src/ui/OfflineBackupsCard.tsx").includes("twoFactor: Boolean("));

  // 2. Weak copies go once a strong one is saved; an empty vault never replaces a full weak backup; strong copies stay.
  const files = (base: string) => readdirSync(path.join(base, readdirSync(base)[0])).filter((f) => f.endsWith("bak.json"));
  const weak = { formatVersion: 2, ct: "old", itemCount: 5 };
  const strong = { formatVersion: 2, ct: "new", itemCount: 5, masterKdfSalt: "s" };
  const slotsOf = (base: string) => ["daily-0", "daily-1", "daily-2", "weekly-0", "weekly-1", "monthly-0"].map((s) => desk.readBackupSlot(base, "a@x", s)).filter(Boolean);
  const a = mkdtempSync(path.join(tmpdir(), "pm52-"));
  for (const d of ["2026-11-29", "2026-12-08", "2026-12-15", "2026-12-16"]) desk.saveRotatingBackup(a, "a@x", weak, new Date(`${d}T10:00:00Z`));
  assert.ok(slotsOf(a).length >= 5);
  desk.saveRotatingBackup(a, "a@x", strong, new Date("2026-12-17T10:00:00Z"));
  assert.ok(slotsOf(a).length >= 3 && slotsOf(a).every((s) => s.masterKdfSalt), "only strong copies are left");
  assert.equal(files(a).length, slotsOf(a).length, "no weak file left on disk");
  desk.saveRotatingBackup(a, "a@x", { ...strong, ct: "new2" }, new Date("2026-12-18T10:00:00Z"));
  assert.equal(desk.readBackupSlot(a, "a@x", "daily-1").ct, "new", "strong history is kept");
  const b = mkdtempSync(path.join(tmpdir(), "pm52-"));
  desk.saveRotatingBackup(b, "a@x", weak, new Date("2026-12-16T10:00:00Z"));
  desk.saveRotatingBackup(b, "a@x", { ...strong, itemCount: 0 }, new Date("2026-12-17T10:00:00Z"));
  assert.ok(slotsOf(b).some((s) => s.ct === "old"), "a full old backup survives an empty vault");
  const sk = (await generateSecretKey()).formatted;
  const old = await createSelfContainedOfflineBackup({ uid: "u", email: "a@x", pin: "local-snapshot", secretKey: sk, vaultKeyRaw32: crypto.getRandomValues(new Uint8Array(32)), payload: { items: [] } });
  await assert.rejects(openOfflineBackupForUnlock(old, "local-snapshot", sk), /backup_needs_pin/);

  // 3. New master passwords need 6 characters; the lock screen still accepts an older, shorter one.
  assert.equal(await masterAllowed("12345"), false);
  assert.equal(await masterAllowed("123456"), true);
  assert.ok(read("src/ui/App.tsx").includes("password.length < 4 || v.busy"));

  // 4. The warning: other devices only, once, within the log period.
  const now = Date.parse("2026-12-24T10:00:00Z");
  const rows = [{ id: "1", deviceId: "me", at: "2026-12-24T09:00:00Z" }, { id: "2", deviceId: "x", at: "2026-12-24T08:00:00Z" }, { id: "3", deviceId: "x", at: "2026-12-01T08:00:00Z" }, { id: "4", deviceId: "y", at: "2026-12-24T09:30:00Z" }];
  assert.deepEqual(newMasterResets(rows, "me", [], now).map((r) => r.id), ["4", "2"]);
  assert.deepEqual(newMasterResets(rows, "me", ["4", "2"], now), []);
  assert.ok(state.includes('type: "master_reset"'));

  // 5. The reset e-mail follows the app's language.
  assert.ok(read("src/lib/firebaseVault.ts").includes("auth.languageCode = lang; // v1.2.52"));
  // 6. Back from the e-mail page the reset goes on with the temporary password; it does not start over.
  assert.ok(state.includes("setResetOffer({ email, oobCode, fromLink: !oobCode })"));
  // v1.2.55: the verified offer also carries the 1-hour wait (waitUntil)
  assert.equal((state.match(/setResetOffer\(\{ email: verified, oobCode: [^}]*verified: true/g) || []).length >= 2, true);
  assert.ok(read("src/ui/App.tsx").includes('!verified && !linkStep && <button className="primary" data-testid="reset-send"'));

  // 7. Phones: biometrics turn on by themselves after sign-in, once; a copy made with an old master password is dropped.
  const appSrc = read("src/ui/App.tsx");
  assert.ok(appSrc.includes("<PhoneBioAuto />") && appSrc.includes("enableBiometric(email, true)"));
  assert.ok(state.includes('throw new Error("biometric_stale")'));
  assert.equal(state.split("markBioAutoAsked(email)").length - 1, 3);
  assert.ok(state.includes("await clearBioWrap(normalized);\n      await phoneBioRemove(normalized);"));

  console.log("v1.2.52/1.2.53: 7/7 passed");})();
