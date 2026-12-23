// v1.2.41: invite sign-up with ANY e-mail provider (iCloud, Outlook, Yahoo…): verification link first, then the
// one-time code is redeemed and the vault is created. Google stays as the quick option. Rules are unchanged:
// Firestore is only touched with a verified address.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

const fb = read("src/lib/firebaseVault.ts");
const state = read("src/ui/state.tsx");
const wizard = read("src/ui/FirstRunWizard.tsx");
const rules = read("firestore.rules");
const i18n = read("src/i18n.ts");

check("1. sign-up sends a verification link and never writes Firestore before the address is verified", () => {
  const start = fb.slice(fb.indexOf("export async function startEmailSignup"), fb.indexOf("export async function resendEmailVerification"));
  assert.ok(start.includes("sendEmailVerification(session.user") && start.includes("url: `${VAULT_HOST}/`"));
  assert.ok(!/setDoc|getDoc|writeBatch|collection\(/.test(start), "no Firestore access while unverified");
  assert.ok(start.includes("session.auth.languageCode = lang"));
});

check("2. auth/register requires a verified address, redeems the invite, keeps the login on a wrong code", () => {
  const reg = fb.slice(fb.indexOf('if (key === "POST auth/register")'), fb.indexOf('if (key === "POST auth/login")'));
  assert.ok(reg.indexOf('throw new ApiError(403, "email_unverified")') < reg.indexOf("redeemPendingInvite(session)"));
  assert.ok(reg.includes("!(await allowedOrNot(session)) && !(await redeemPendingInvite(session))"), "invite errors propagate");
  assert.ok(!reg.includes("redeemPendingInvite(session).catch(() => false)"));
});

check("3. sign-in after an interrupted sign-up: unverified → clear message; verified → code redeemed → create vault", () => {
  const login = fb.slice(fb.indexOf('if (key === "POST auth/login")'), fb.indexOf('if (key === "POST auth/recover")'));
  assert.ok(login.includes('new ApiError(403, "email_unverified")'));
  assert.ok(login.includes("redeemPendingInvite(session)") && login.includes('new ApiError(404, "account_missing")'));
});

check("4. rules unchanged: invite redemption and allowlist self-entry still need a verified e-mail", () => {
  assert.ok(/function inviteRedeem\(inviteId\) \{\s*return signedIn\(\) && verifiedEmail\(\)/.test(rules));
  assert.ok(/function inviteAllow\(data, memberEmail\) \{\s*return signedIn\(\) && verifiedEmail\(\)/.test(rules));
  assert.ok(rules.includes("request.auth.token.email_verified == true || googleIdentity()"));
});

check("5. first screen: invite → «E-postayla kayıt ol» (any provider) + Google as quick option; inbox step", () => {
  for (const id of ["invite-email-btn", "invite-google-btn", "signup-form", "signup-email", "signup-password", "signup-confirm", "signup-submit", "signup-verify", "signup-check", "signup-resend", "signup-change"]) {
    assert.ok(wizard.includes(`data-testid="${id}"`), id);
  }
  assert.ok(wizard.includes("iCloud") && wizard.includes("Hotmail") && wizard.includes("Yahoo"));
  assert.ok(wizard.includes("Hızlı: Google ile devam et"));
  assert.ok(wizard.includes("setInterval") && wizard.includes("document.hidden"), "polls only while visible");
  assert.ok(state.includes("async function signupEmail(") && state.includes("async function finishEmailSignup("));
  for (const k of ['"err.signup_in_use"', '"err.verify_send"', '"err.invalid-email"']) assert.ok(i18n.includes(k), k);
});

console.log(`v1241: ${passed}/5 passed`);
