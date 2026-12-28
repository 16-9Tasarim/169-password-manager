import assert from "node:assert/strict";
import fs from "node:fs";
import { validStoreUrl } from "../src/ui/ExtensionsView";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  [PASS] ${name}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");

check("1. Extension menu: «Giriş yap ▸», fill + sign in, card confirmation, footer actions", () => {
  const c = read("extensions/chromium/content.js");
  for (const s of ["Giriş yap ▸", "function submitLogin(", "applyRow(anchor, { type: \"login\", login }, true)", "Kart bilgileri doldurulsun mu?", "+ Giriş ekle", "Uygulamayı aç", "type: \"lockAll\"", ".head {"]) assert.ok(c.includes(s), s);
});

check("2. Save panel: old + new password with eye; Bu sitede asla stored per host", () => {
  const c = read("extensions/chromium/content.js");
  for (const s of ["oldPassword: matching.pass", "Bu sitede asla", "pm169NeverSave", "Şimdi değil", "\"Güncelle\"", "\"İptal\""]) assert.ok(c.includes(s), s);
  assert.ok(!/violet|purple/i.test(c));
});

check("3. Firefox / Safari copies are in sync and versions bumped", () => {
  const c = read("extensions/chromium/content.js");
  assert.equal(read("extensions/firefox/content.js"), c);
  assert.equal(read("extensions/safari/content.js"), c);
  for (const b of ["chromium", "firefox", "safari"]) { const ver = JSON.parse(read(`extensions/${b}/manifest.json`)).version.split(".").map(Number); assert.ok(ver[0] > 1 || (ver[0] === 1 && (ver[1] > 2 || (ver[1] === 2 && ver[2] >= 19))), `${b} manifest at least 1.2.19`); }
});

check("4. Store links: only https, editable per browser, download path fixed", () => {
  assert.equal(validStoreUrl("microsoftedge.microsoft.com/addons/detail/x"), "https://microsoftedge.microsoft.com/addons/detail/x");
  assert.equal(validStoreUrl("http://example.com"), "");
  assert.equal(validStoreUrl("javascript:alert(1)"), "");
  assert.equal(validStoreUrl("  "), "");
  const v = read("src/ui/ExtensionsView.tsx");
  // v1.2.60: Chromium browsers install from the public Chrome Web Store page instead of the zip download.
  assert.ok(v.includes("chromewebstore.google.com/detail/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") && !v.includes("/extensions/${file}"));
  assert.ok(v.includes('data-testid="store-link-edit"') && v.includes('data-testid="store-open"'));
});

console.log(`v1.2.19 checks: ${passed}/4 passed`);
