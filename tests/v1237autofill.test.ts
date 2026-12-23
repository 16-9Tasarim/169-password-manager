// v1.2.37: caught passwords and iPhone AutoFill — run: tsx tests/v1237autofill.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hostFits, loginHost, planCaughtLogin } from "../src/client/caughtLogin";
import { emptyEntry, type OpenItem } from "../src/client/types";
import { autofillRows } from "../src/native/phoneAutofill";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
function item(id: string, url: string, user: string, pass: string, extra: Partial<OpenItem> = {}): OpenItem {
  const data = emptyEntry("web");
  data.name = id; data.url = url; data.logins[0].user = user; data.logins[0].pass = pass;
  return { id, data, deletedAt: null, ...extra } as OpenItem;
}
const personal = { accountId: "ben@example.com", source: "local", locked: false, items: [item("a", "https://www.site.com/giris", "ben", "eski1")] };
const office = { accountId: "ekip:ben@example.com", source: "ekip", locked: false, items: [item("b", "banka.com.tr", "ofis", "eski2")] };
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("1. A changed password updates the record, also in the second account", () => {
  const plan = planCaughtLogin([personal, office], { host: "banka.com.tr", user: "OFIS", pass: "yeni" });
  assert.ok(plan.kind === "update" && plan.accountId === office.accountId && plan.item.id === "b" && plan.data.logins[0].pass === "yeni");
  assert.equal(office.items[0].data.logins[0].pass, "eski2");
});
check("2. The same password changes nothing; a new site or user becomes a new personal record", () => {
  assert.equal(planCaughtLogin([personal, office], { host: "www.site.com", user: "ben", pass: "eski1" }).kind, "same");
  const plan = planCaughtLogin([office, personal], { host: "yeni.com", user: "x", pass: "y" });
  assert.ok(plan.kind === "create" && plan.accountId === personal.accountId && plan.data.logins[0].user === "x");
  assert.equal(planCaughtLogin([personal], { host: "site.com", user: "baska", pass: "y" }).kind, "create");
});
check("3. Look-alike hosts never match", () => {
  assert.ok(hostFits("mail.site.com", "site.com"));
  for (const page of ["evilsite.com", "site.com.evil.net", "com"]) assert.ok(!hostFits(page, "site.com"), page);
  assert.ok(!hostFits("site.com", "mail.site.com"));
  assert.equal(loginHost("javascript:alert(1)"), "");
});
check("4. Without a user name two fitting records are never guessed", () => {
  const two = { ...personal, items: [item("a", "site.com", "ben", "1"), item("c", "site.com", "sen", "2")] };
  assert.equal(planCaughtLogin([two], { host: "site.com", user: "", pass: "3" }).kind, "none");
});
check("5. Deleted and locked records are left alone", () => {
  assert.equal(planCaughtLogin([{ ...personal, locked: true }], { host: "site.com", user: "ben", pass: "3" }).kind, "none");
  assert.deepEqual(autofillRows([item("a", "site.com", "ben", "1", { deletedAt: "2026-01-01" } as Partial<OpenItem>), item("d", "x.com", "u", "")]), []);
  assert.deepEqual(autofillRows(personal.items), [{ id: "a", name: "a", hosts: ["site.com"], user: "ben", pass: "eski1" }]);
});
check("6. iPhone extension: Face ID before anything, one signed-in device only", () => {
  const store = read("ios/App/AutoFill/AutofillStore.swift");
  assert.ok(store.includes("kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet"));
  assert.ok(!store.includes("kSecAttrSynchronizable") && !/print\(|NSLog|os_log/.test(store));
  const view = read("ios/App/AutoFill/CredentialProviderViewController.swift");
  assert.ok(!/print\(|NSLog|os_log/.test(view));
  assert.ok(/provideCredentialWithoutUserInteraction[^}]*userInteractionRequired/.test(view));
  assert.ok(read("ios/App/AutoFill/Info.plist").includes("SupportsSavePasswordCredentials"));
});
check("7. Browser extension takes the new password box and keeps the question after a page change", () => {
  const content = read("extensions/chromium/content.js");
  assert.ok(content.includes("submittedPassword(scope) ||") && content.includes("resumePrompt();"));
  for (const target of ["firefox", "safari"]) for (const file of ["content.js", "background.js"]) assert.equal(read(`extensions/${target}/${file}`), read(`extensions/chromium/${file}`), `${target}/${file}`);
});
check("8. Android apps match only by their own name; the record picked for an app is updated, never guessed", () => {
  const app = "androidapp://com.evil.site.com";
  assert.equal(loginHost("androidapp://Com.Bank.App/"), "androidapp://com.bank.app");
  assert.ok(!hostFits(app, "site.com") && !hostFits("site.com", app) && hostFits(app, app));
  const made = planCaughtLogin([personal], { host: "androidapp://com.bank.app", title: "Banka", user: "u", pass: "p" });
  assert.ok(made.kind === "create" && made.data.kind === "app" && made.data.url === "androidapp://com.bank.app" && made.data.name === "Banka");
  const picked = planCaughtLogin([personal, office], { host: "androidapp://com.bank.app", user: "ofis", pass: "p", account: office.accountId, item: "b" });
  assert.ok(picked.kind === "update" && picked.item.id === "b");
  assert.equal(planCaughtLogin([personal, office], { host: "androidapp://com.bank.app", user: "baska", pass: "p", account: office.accountId, item: "b" }).kind, "create");
  assert.equal(planCaughtLogin([personal, office], { host: "yeni.com", user: "ofis", pass: "p", account: office.accountId, item: "b" }).kind, "create");
});
check("9. Android service: nothing logged, no password before the check, sites only from real browsers", () => {
  const base = "android/app/src/main/java/com/onaltiyadokuz/passwordmanager/";
  for (const file of ["AutofillStore", "AutofillPlugin", "LoginForm", "VaultAutofillService", "AutofillUnlockActivity"]) assert.ok(!/\bLog\.|Logger|System\.out|printStackTrace/.test(read(`${base}${file}.java`)), file);
  assert.ok(read(`${base}LoginForm.java`).includes("if (BROWSERS.contains(owner)) page = lead.site;"));
  assert.ok(!read(`${base}VaultAutofillService.java`).includes("login.pass"));
  assert.equal(read(`${base}VaultAutofillService.java`).split("offLimits(form.owner)").length - 1, 2);
  assert.ok(read("android/app/src/main/AndroidManifest.xml").includes("android.permission.BIND_AUTOFILL_SERVICE"));
});
console.log(`v1237autofill: ${passed} passed`);
