// v1.2.44: phone autofill matches by site (Sticky Password behaviour), not by exact host only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_SUFFIXES } from "../src/client/publicSuffixes";
import { MULTI_SUFFIXES, SITE_FAMILIES, sameSite, siteOf } from "../src/client/siteMatch";

let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("1. registrable domain, Turkish suffixes included", () => {
  assert.equal(siteOf("accounts.google.com"), "google.com");
  assert.equal(siteOf("www.parasut.com"), "parasut.com");
  assert.equal(siteOf("id.parasut.com"), "parasut.com");
  assert.equal(siteOf("giris.turkiye.gov.tr"), "turkiye.gov.tr");
  assert.equal(siteOf("internetsubesi.garanti.com.tr"), "garanti.com.tr");
  assert.equal(siteOf("192.168.1.1"), "192.168.1.1");
  assert.equal(siteOf("localhost"), "localhost");
});

check("2. same site and known sign-in families fill without asking", () => {
  assert.ok(sameSite("accounts.google.com", "mail.google.com"));
  assert.ok(sameSite("accounts.google.com", "gmail.com"));
  assert.ok(sameSite("id.parasut.com", "parasut.com"));
  assert.ok(sameSite("parasut.com", "uygulama.parasut.com"));
  assert.ok(sameSite("login.live.com", "outlook.com"));
  assert.ok(sameSite("appleid.apple.com", "icloud.com"));
});

check("3. different sites, shared hosting customers and apps stay apart", () => {
  assert.ok(!sameSite("garanti.com.tr", "akbank.com.tr"), "two banks under com.tr");
  assert.ok(!sameSite("alice.github.io", "bob.github.io"));
  assert.ok(!sameSite("evil.web.app", "your-firebase-project.web.app"));
  assert.ok(!sameSite("google.com.evil.com", "google.com"));
  assert.ok(!sameSite("androidapp://com.bank", "bank.com"));
  assert.ok(sameSite("androidapp://com.bank", "androidapp://com.bank"));
  assert.ok(!sameSite("com.tr", "x.com.tr"));
  assert.ok(!sameSite("", "google.com"));
});

check("3b. every registry ending and shared host in the official list keeps its customers apart", () => {
  assert.ok(!sameSite("evil.co.il", "bank.co.il"));
  assert.ok(!sameSite("evil.com.ua", "bank.com.ua"));
  assert.ok(!sameSite("evil.com.sg", "bank.com.sg"));
  assert.ok(!sameSite("evil.or.jp", "bank.or.jp"));
  assert.ok(!sameSite("evil.gitlab.io", "me.gitlab.io"));
  assert.ok(!sameSite("evil.r2.dev", "me.r2.dev"));
  assert.ok(!sameSite("evil.webflow.io", "me.webflow.io"));
  assert.ok(!sameSite("evil.replit.app", "me.replit.app"));
  assert.ok(!sameSite("a.b.ck", "c.d.ck"));
  for (const rule of PUBLIC_SUFFIXES) {
    if (rule.startsWith("!")) continue;
    const end = rule.replace("*", "any");
    assert.ok(!sameSite(`evil169.${end}`, `bank169.${end}`), end);
    assert.ok(sameSite(`login.bank169.${end}`, `www.bank169.${end}`), end);
  }
});

const quoted = (text: string) => new Set([...text.matchAll(/"([a-z0-9.-]+\.[a-z0-9-]+)"/g)].map((m) => m[1]));
check("4. Android and iPhone use the same lists", () => {
  const want = new Set([...MULTI_SUFFIXES, ...SITE_FAMILIES.flat()]);
  for (const file of ["android/app/src/main/java/com/onaltiyadokuz/passwordmanager/AutofillStore.java", "ios/App/AutoFill/AutofillStore.swift"]) {
    const src = readFileSync(file, "utf8");
    const got = quoted(src.slice(src.indexOf("v1.2.44"), src.indexOf("siteOf")));
    for (const name of want) assert.ok(got.has(name), `${file} misses ${name}`);
    for (const name of got) assert.ok(want.has(name), `${file} has extra ${name}`);
    assert.ok(src.includes("sameSite("), `${file} uses sameSite`);
  }
});

check("5. Android and iPhone carry the same official list", () => {
  for (const file of ["android/app/src/main/java/com/onaltiyadokuz/passwordmanager/PublicSuffixes.java", "ios/App/AutoFill/PublicSuffixes.swift"]) {
    const rows = [...readFileSync(file, "utf8").matchAll(/"([^"]+)"\.split/g)].flatMap((m) => m[1].split(" "));
    assert.deepEqual(rows, [...PUBLIC_SUFFIXES], file);
  }
});

console.log(`v1244: ${passed}/6 passed`);
