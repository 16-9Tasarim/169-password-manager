// v1.2.45: one style in the phone fill list (account on top, clean record name below) and two-step sign-in
// (user name page, then password page) fills the account just chosen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillName } from "../src/client/siteTitle";

let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("1. record names lose the user name and e-mail addresses", () => {
  assert.equal(fillName("Google Mail office2@example.com", "https://accounts.google.com", "office2@example.com"), "Google Mail");
  assert.equal(fillName("Google Mail office1@example.com", "https://mail.google.com", "office1"), "Google Mail");
  assert.equal(fillName("Gmail", "https://mail.google.com", "x@gmail.com"), "Gmail");
  assert.equal(fillName("Paraşüt (ben@firma.com)", "https://uygulama.parasut.com", "ben@firma.com"), "Paraşüt");
});

check("2. page clutter is cleaned and an empty name falls back to the site", () => {
  assert.equal(fillName("Login | Paraşüt", "https://uygulama.parasut.com", "a"), "Paraşüt");
  assert.equal(fillName("office2@example.com", "https://accounts.google.com", "office2@example.com"), "Google");
  assert.equal(fillName("", "https://www.garanti.com.tr", ""), "Garanti");
  assert.equal(fillName("Kaliteli Market", "https://kaliteli.com", "ali"), "Kaliteli Market");
  assert.equal(fillName("Banka (a.b+c)", "https://banka.com", "a.b+c"), "Banka");
  assert.equal(fillName("Vatan Bilgisayar", "https://www.vatanbilgisayar.com", "me"), "Vatan Bilgisayar");
});

const java = (name: string) => readFileSync(`android/app/src/main/java/com/onaltiyadokuz/passwordmanager/${name}.java`, "utf8");

check("3. Android rows: account first, record name below, in every list", () => {
  const store = java("AutofillStore");
  assert.ok(/String title\(\)\s*\{\s*return !user\.isEmpty\(\) \? user : label\(\);/.test(store));
  assert.ok(java("VaultAutofillService").includes("login.title(), login.detail()"));
  assert.ok(java("AutofillUnlockActivity").includes("setText(login.title())"));
  assert.ok(!java("VaultAutofillService").includes("login.label(), login.user"));
});

check("4. two-step sign-in: password waits in memory only, same site only, at most two minutes", () => {
  const store = java("AutofillStore");
  assert.ok(store.includes("PENDING_MS = 120_000"));
  assert.ok(/return sameSite\(page, row\.page\) \? row : null;/.test(store));
  const block = store.slice(store.indexOf("class Pending"), store.indexOf("forgetPending"));
  assert.ok(!/prefs|SharedPreferences|putString/.test(block), "pending login never written to disk");
  const unlock = java("AutofillUnlockActivity");
  assert.ok(unlock.includes("AutofillStore.remember(page, login, passwords != null && !passwords.isEmpty())"));
  const service = java("VaultAutofillService");
  assert.ok(service.includes("AutofillStore.pendingFor(form.page)"));
  // A page that also had a password box (Google's hidden one, or an ordinary one-step page): fingerprint again.
  assert.ok(service.indexOf("pending.ask") > 0 && service.indexOf("pending.ask") < service.indexOf("forText(waiting.pass)"));
});

check("5. Google sign-in shows the phone's real reason, never a token", () => {
  const plugin = java("GoogleSignInPlugin");
  assert.ok(plugin.includes('" [" + error.getClass().getSimpleName() + number + "]"'));
  const state = readFileSync("src/ui/state.tsx", "utf8");
  assert.ok(state.includes("const why = /\\[([A-Za-z.]{3,80}(?: \\d{1,6})?)\\]/.exec(raw)"));
});

console.log(`v1245: ${passed}/5 passed`);
