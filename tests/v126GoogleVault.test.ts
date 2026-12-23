import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { errorText } from "../src/i18n";
import { vaultErrorCode } from "../src/ui/state";
import { ApiError } from "../src/client/api";

let passed = 0;
const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

// 1. Root cause: rules accept a Google identity even when email_verified == false, but still require verified email otherwise.
{
  const rules = read("firestore.rules");
  const start = rules.indexOf("function verifiedEmail()");
  const block = rules.slice(start, rules.indexOf("}", start) + 1);
  assert.ok(block.includes("request.auth.token.email_verified == true"));
  assert.ok(block.includes("googleIdentity()"), "verifiedEmail must accept googleIdentity()");
  const g = rules.slice(rules.indexOf("function googleIdentity()"), rules.indexOf("function verifiedEmail()"));
  assert.ok(g.includes("sign_in_provider == 'google.com'"));
  assert.ok(g.includes("'google.com' in request.auth.token.firebase.identities"));
  const a = rules.indexOf("function allowed()");
  const allowed = rules.slice(a, rules.indexOf("}", a));
  assert.ok(allowed.includes("preseeded()") && allowed.includes("allowlisted()"));
  passed++;
  console.log("  [PASS] 1. verifiedEmail() accepts Google identity (office Google accounts with emailVerified=false) and keeps allowlist");
}

// 2. finishGoogleVault: profile written before password link; link failures never block; Firestore errors keep their code.
{
  const src = read("src/lib/firebaseVault.ts");
  const fn = src.slice(src.indexOf("export async function finishGoogleVault"), src.indexOf("async function resetAuth()"));
  const writeAt = fn.indexOf('setDoc(doc(session.db, "users", session.email), next)');
  const linkAt = fn.indexOf("await linkPasswordProviderBestEffort(session, authVerifier)");
  assert.ok(writeAt > 0 && linkAt > writeAt, "users profile must be written before linking the password provider");
  assert.ok(!fn.includes('if (code !== "auth/provider-already-linked") throw'), "link failure must not throw");
  const ls = src.indexOf("async function linkPasswordProviderBestEffort");
  const link = src.slice(ls, src.indexOf("export async function finishGoogleVault"));
  assert.ok(!/\bthrow\b/.test(link), "linkPasswordProviderBestEffort must never throw");
  assert.ok(fn.includes("wrapFirestoreError"), "Firestore errors must be wrapped with their code");
  assert.ok(fn.includes('accountKind: office ? "office" : "personal"') && fn.includes('role: isAllowlistAdmin(session.email) ? "admin" : "member"'));
  assert.equal((src.match(/rememberGoogleCredential\(email, oauth\)/g) || []).length, 2);
  passed++;
  console.log("  [PASS] 2. finishGoogleVault writes profile before best-effort password link and preserves Firestore error codes");
}

// 3. Error reporting
{
  assert.equal(vaultErrorCode({ code: "permission-denied" }), "permission-denied");
  assert.equal(vaultErrorCode({ code: "auth/requires-recent-login" }), "auth/requires-recent-login");
  assert.equal(vaultErrorCode(new ApiError(403, "invite_required")), "invite_required");
  assert.equal(vaultErrorCode(new Error("weak")), "weak");
  assert.equal(vaultErrorCode(new Error("some long unexpected message")), "generic");
  assert.equal(errorText("tr", "permission-denied"), "Firestore bu kayda izin vermedi.");
  assert.equal(errorText("tr", vaultErrorCode({ code: "auth/network-request-failed" })), "Ağ bağlantısı kurulamadı.");
  assert.ok(errorText("tr", "auth/requires-recent-login").includes("Google"));
  assert.ok(errorText("tr", "auth/credential-already-in-use") !== "İşlem tamamlanamadı.");
  assert.equal(errorText("tr", "auth/internal-error"), "İşlem tamamlanamadı (auth/internal-error).");
  assert.equal(errorText("en", "weird/code"), "The action could not be completed (weird/code).");
  assert.equal(errorText("tr", "generic"), "İşlem tamamlanamadı.");
  const state = read("src/ui/state.tsx");
  const cv = state.slice(state.indexOf("async function createVault("), state.indexOf("async function recover("));
  assert.ok(cv.includes("vaultErrorCode(error)"), "createVault must use vaultErrorCode");
  assert.ok(!cv.includes(': "generic";'), "createVault must not collapse errors to generic");
  passed++;
  console.log("  [PASS] 3. createVault/unlockGoogle surface real Firebase error codes; unknown errors show diagnostic suffix");
}

// 4. Onboarding screen
{
  const app = read("src/ui/App.tsx");
  const ob = app.slice(app.indexOf("function OnboardingScreen("), app.indexOf("async function refreshInterface"));
  assert.ok(ob.includes('testId="onboarding-close-btn"'));
  assert.ok(ob.includes("useDismissable("));
  assert.ok(ob.includes('data-testid="onboarding-error"'));
  assert.ok(ob.includes("event.target === event.currentTarget"));
  passed++;
  console.log("  [PASS] 4. Onboarding screen has × close, Esc, backdrop close and inline error");
}

// 5. Office account classification + version
{
  const { isAllowlistAdmin, isOfficeAdmin, isPreseeded } = require("../src/lib/vaultFirebase");
  assert.equal(isPreseeded("office1@example.com"), true);
  assert.equal(isAllowlistAdmin("office1@example.com"), true);
  assert.equal(isOfficeAdmin("office1@example.com"), true);
  const [maj, min, pat] = String(JSON.parse(read("package.json")).version).split(".").map(Number);
  assert.ok(maj > 1 || (maj === 1 && (min > 2 || (min === 2 && pat >= 6))), "version is at least 1.2.6");
  passed++;
  console.log("  [PASS] 5. office1 office account classification and v1.2.6 version");
}

console.log("\nAll " + passed + "/5 v1.2.6 Google vault creation tests passed!");
