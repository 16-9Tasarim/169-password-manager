// v1.2.54: Windows Hello is not deleted after a master password change; one unlock with the password renews it silently.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const st = readFileSync(new URL("../src/ui/state.tsx", import.meta.url), "utf8");
let n = 0;
const ok = (fn: () => void) => { fn(); n += 1; };

// 1) the stale path no longer wipes the record
ok(() => {
  const stale = st.slice(st.indexOf("unwrapPrivate(me.user.encPriv, opened.vaultRaw)"), st.indexOf('throw new Error("biometric_stale")'));
  assert.ok(stale.length > 0 && stale.length < 600, "stale block found");
  assert.ok(!/clearBioWrap|phoneBioRemove/.test(stale), "stale path keeps the Hello record");
});
// 2) every unlock refreshes the record silently with the stored Windows secret (no prompt)
ok(() => {
  assert.ok(/void refreshBioWrap\(user\.email, vaultRaw, token\)/.test(st), "decryptAccount refreshes Hello");
  const fn = st.slice(st.indexOf("async function refreshBioWrap"), st.indexOf("async function readDesktopBioSecret"));
  assert.ok(/readDesktopBioSecret\(email\)/.test(fn) && /saveBioWrap\(email, vaultRaw, token, secret\)/.test(fn), "uses stored secret");
  assert.ok(!/verifyBiometric|enrollBiometric|phoneBioRead/.test(fn), "no prompt while refreshing");
  assert.ok(/!\(await hasBioWrap\(email\)\) && !secret/.test(fn), "record comes back when only the Windows secret is left");
});
// 3) turning Hello off and signing out delete the Windows secret too, so the refresh cannot turn it back on;
//    the e-mail reset drops the old copy before the new key is in place (refresh then writes the NEW key only).
ok(() => {
  const off = st.slice(st.indexOf("async function disableBiometric"), st.indexOf("async function confirmOwner"));
  assert.ok(/clearBioWrap\(email\)/.test(off) && /bioClear\?\.\(email\)/.test(off), "disable deletes wrap and Windows secret");
  const idb = readFileSync(new URL("../src/client/idb.ts", import.meta.url), "utf8");
  const wipe = idb.slice(idb.indexOf("export async function wipeAccount"), idb.indexOf("async function osDeviceKey"));
  assert.ok(/bioClear\?\.\(email\)/.test(wipe), "sign-out deletes the Windows secret");
  const reset = st.slice(st.indexOf("async function completeReset"), st.indexOf("async function resetGate"));
  assert.ok(reset.includes("clearBioWrap(email)") && !reset.includes("decryptAccount("), "old copy dropped before the new key (the caller opens the vault afterwards)");
  assert.ok(/vault: next\.vault, privateKey \}/.test(reset) && /const done = await completeReset\(normalized, next\);\r?\n\s*await decryptAccount\(done\.user, done\.token, done\.vault/.test(st), "refresh after reset uses the new key");
});
// 4) phones and the Mac cannot renew silently: there the old copy is dropped, on Windows it stays
ok(() => {
  const fn = st.slice(st.indexOf("async function dropStaleBio"), st.indexOf("async function readDesktopBioSecret"));
  assert.ok(/if \(!hasPhoneBio\(\) && !legacyMac\) return;[\s\S]*clearBioWrap\(email\)[\s\S]*phoneBioRemove\(email\)/.test(fn), "stale copy dropped on phones and Mac only");
  assert.ok(/await dropStaleBio\(email, legacyMac\);\r?\n\s*throw new Error\("biometric_stale"\)/.test(st), "called on the stale path");
});
console.log(`v1.2.54 hello: ${n}/4 passed`);
