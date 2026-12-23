// v1.2.12 checks: quick search results, clean titles, whole-word auto-category, search scope, screens without meaningless controls.
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanTitle, hostBrand } from "../src/client/siteTitle";
import { suggestCategory, decodeEntities } from "../src/client/autoCategory";

const read = (p: string) => fs.readFileSync(p, "utf8");
const rec = (name: string, url: string) => ({ name, url, logins: [], note: "", fields: {} });
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${passed}. ${name}`); }

check("Clean titles: the site's own name first", () => {
  assert.equal(cleanTitle("Kablosuz Kulaklik X200 Siyah - Ornek Market", "https://www.ornekmarket.com/x"), "Ornek Market");
  assert.equal(cleanTitle("User Login | ACMEPAY", "https://acmepay.com/account/login"), "ACMEPAY");
  assert.equal(cleanTitle("Authenticate to Examplesoft", "https://id.examplesoft.com/login"), "Examplesoft");
  assert.equal(cleanTitle("Ornekai -", "https://ornekai.ai"), "Ornekai");
  assert.equal(cleanTitle("Resimci", "https://resimci.ai"), null);
  assert.equal(cleanTitle("Arşivim - Sanat Sunucusu", "https://order.ornekhosting.com/"), null);
  assert.equal(hostBrand("https://www.turkiye.gov.tr/x"), "turkiye");
  assert.equal(decodeEntities("Cam4&apos;te"), "Cam4'te");
});

check("Auto-category: whole words only, adult sites never categorized", () => {
  assert.equal(suggestCategory(rec("Cam4&apos;te Ornekyayin Kamerası", "https://tr.cam4.com/x")), null);
  assert.equal(suggestCategory(rec("Finans portalı", "https://ornek-xyz.com")), null);
  assert.equal(suggestCategory(rec("İş Bankası", "")), "Banka / Finans");
  assert.equal(suggestCategory(rec("TP-Link router", "")), "Wi-Fi / Cihaz");
});

check("Search covers every record of the selected profile from any screen; profile switch drops a foreign category view", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes('const view = q && v.view !== "trash" ? "all" : v.view;'));
  assert.ok(app.includes("function rankQuick(") && app.includes('data-testid="quick-results"'));
  assert.ok(read("src/ui/state.tsx").includes("switching profile drops a category view"));
});

check("Rows: site address under the title, ↗ shows the full link; title tidy tool", () => {
  const app = read("src/ui/App.tsx");
  for (const id of ['data-testid="site-host"', "function siteHost(", 'data-testid="title-modal"', 'data-testid="title-chip"', "bulkRename"]) assert.ok(app.includes(id), id);
});

check("No meaningless controls: chips only on all/favorites/web, no categories on cards/banks/identities/reminders, no Add in trash", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes('const showChips = (v.view === "all" || v.view === "quick" || v.view === "web" || v.view === "vault" || v.view === "app" || v.view === "passkey")'));
  assert.ok(app.includes('{!["card", "bank", "identity"].includes(item.data.kind) && !isExpiryReminderEntry(item.data) && !item.deletedAt && <RowCats'));
  assert.ok(app.includes('{v.view !== "trash" && <button className="primary" data-testid="add-item-btn"'));
});

console.log(`\nAll ${passed}/5 v1.2.12 tests passed!`);