// v1.2.46: extensions and the desktop app match sites like the phones. «Entire site» = the same registrable site by
// the Public Suffix List (no more «any sub/parent host»: alice.github.io never gets bob.github.io's password).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { urlMatches } from "../src/client/match";

let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }
const entry = (url: string, tieWeb: "domain" | "site") => ({ url, tieWeb }) as unknown as Parameters<typeof urlMatches>[0];

check("1. app: «domain» = same host (www ignored); «site» = same registrable site, shared hosts kept apart", () => {
  assert.ok(urlMatches(entry("https://www.trendyol.com/login", "domain"), "https://trendyol.com/x"));
  assert.ok(!urlMatches(entry("https://accounts.google.com", "domain"), "https://google.com"));
  assert.ok(urlMatches(entry("https://accounts.google.com", "site"), "https://mail.google.com"));
  assert.ok(!urlMatches(entry("https://alice.github.io", "site"), "https://bob.github.io"));
  assert.ok(!urlMatches(entry("https://a.com.tr", "site"), "https://b.com.tr"));
  assert.ok(urlMatches(entry("https://giris.turkiye.gov.tr", "site"), "https://www.turkiye.gov.tr"));
});

check("2. extension: generated siteMatch.js gives the same answers, crypto.js uses it", () => {
  const require = createRequire(import.meta.url);
  require("../extensions/chromium/siteMatch.js");
  const site = (globalThis as unknown as { PM169Site: { sameSite(a: string, b: string): boolean } }).PM169Site;
  assert.ok(site.sameSite("accounts.google.com", "google.com"));
  assert.ok(!site.sameSite("alice.github.io", "bob.github.io"));
  assert.ok(!site.sameSite("x.web.app", "y.web.app"));
  const crypto = readFileSync("extensions/chromium/crypto.js", "utf8");
  assert.ok(crypto.includes("site && site.sameSite(a, b)") && !crypto.includes("a.endsWith(`.${b}`)"));
});

check("3. every browser loads siteMatch.js before crypto.js; manifests 1.2.47; file in sync", () => {
  assert.ok(readFileSync("extensions/chromium/background.js", "utf8").includes('importScripts("siteMatch.js", "crypto.js"'));
  const ff = JSON.parse(readFileSync("extensions/firefox/manifest.json", "utf8"));
  assert.deepEqual(ff.background.scripts.slice(0, 2), ["siteMatch.js", "crypto.js"]);
  // v1.2.59: all three on 1.2.58; Firefox's is the AMO-signed 1.2.58 (public/downloads + firefox-updates.json match it).
  // v1.2.60: Chromium + Safari 1.2.60 (new app-connected window); Firefox stays on the AMO-signed 1.2.58 until re-signed.
  for (const b of ["chromium", "safari"]) assert.equal(JSON.parse(readFileSync(`extensions/${b}/manifest.json`, "utf8")).version, "1.2.61");
  assert.equal(JSON.parse(readFileSync("extensions/firefox/manifest.json", "utf8")).version, "1.2.58");
  const upd = JSON.parse(readFileSync("public/updates/firefox-updates.json", "utf8")).addons["password-manager@example.com"].updates[0];
  assert.equal(upd.version, "1.2.58");
  // The signed .xpi is not in the public repository: compare only where it exists.
  if (existsSync("public/downloads/169-firefox-extension.xpi")) assert.equal(upd.update_hash, `sha256:${createHash("sha256").update(readFileSync("public/downloads/169-firefox-extension.xpi")).digest("hex")}`);
  for (const b of ["firefox", "safari"]) assert.equal(readFileSync(`extensions/${b}/siteMatch.js`, "utf8"), readFileSync("extensions/chromium/siteMatch.js", "utf8"));
  assert.ok(readFileSync("scripts/build-firebase.mjs", "utf8").includes("scripts/build-ext-sitematch.mjs"));
});

console.log(`v1246ext: ${passed}/3 passed`);
