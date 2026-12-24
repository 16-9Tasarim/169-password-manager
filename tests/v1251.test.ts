import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bioName, setAppleBio, withBio } from "../src/client/bioName";
import { requiresTotpChallenge } from "../src/client/unlockPlan";
import { EMPTY_SECRETS, type VaultSecrets } from "../src/client/settings";

const read = (p: string) => readFileSync(p, "utf8");
const IPH = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";

// 1. A Face ID iPhone says «Face ID», a Touch ID one «Touch ID»; unknown keeps both; other systems are untouched.
setAppleBio("face");
assert.equal(bioName(IPH), "Face ID");
assert.equal(withBio("Windows Hello / Touch ID / biyometri", "tr", IPH), "Face ID / biyometri");
assert.equal(bioName("Macintosh; Intel Mac OS X"), "Touch ID");
assert.equal(bioName("Windows NT 10.0"), "Windows Hello");
setAppleBio("touch");
assert.equal(bioName(IPH), "Touch ID");
setAppleBio(undefined);
assert.equal(bioName(IPH), "Face ID / Touch ID");

// 2. Turning two-step sign-in off really ends the question on a new device.
const on: VaultSecrets = { ...EMPTY_SECRETS, totpEnabled: true, totpSecret: "JBSWY3DPEHPK3PXP", backupHashes: ["x"] };
assert.equal(requiresTotpChallenge(on), true);
assert.equal(requiresTotpChallenge({ ...on, totpEnabled: false, totpSecret: "" }), false);
const state = read("src/ui/state.tsx");
const off = state.slice(state.indexOf("async function turnOffTwoFactor("), state.indexOf("async function setEmailReset("));
assert.ok(off.indexOf("await confirmOwner(account.user.email, password)") > 0 && off.indexOf("confirmOwner") < off.indexOf("saveSecrets"), "master password first");

// 3. The code box accepts backup codes with letters on phones.
const app = read("src/ui/App.tsx");
const modal = app.slice(app.indexOf('data-testid="totp-modal"'), app.indexOf('data-testid="totp-help"'));
assert.ok(modal.length > 0 && !modal.includes('inputMode="numeric"') && modal.includes('inputMode="text"'));

// 4. E-mail reset: the switch shows the stored state, and «off» survives the next unlock.
const card = read("src/ui/CryptoV2SecurityCard.tsx");
// v1.2.55: the stored state comes from the on/off flag (the key copy itself opens only in a reset window)
assert.ok(card.includes("readEmailRecoveryOn(email)") && !card.includes("Varsayılan: KAPALI"));
assert.ok(state.includes("user.secretKeyVersion !== 2 && !secrets.emailResetOff"));
// 5. Scanning: iOS closes an app that opens the camera without this text; Android gets its own camera button.
assert.ok(read("ios/App/App/Info.plist").includes("<key>NSCameraUsageDescription</key>"));
assert.ok(read("src/ui/ShotFill.tsx").includes('capture="environment"'));
console.log("v1.2.51: 5/5 passed");
