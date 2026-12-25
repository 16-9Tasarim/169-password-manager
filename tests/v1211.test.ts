// v1.2.11 checks: per-account records, auto-categorize, multi-select, sub-categories, Ekip category rename.
import assert from "node:assert/strict";
import fs from "node:fs";
import { suggestCategory, groupSuggestions } from "../src/client/autoCategory";
import { catTree, inGroup, joinCat, leafOf, parentOf } from "../src/client/catTree";

const read = (p: string) => fs.readFileSync(p, "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${passed}. ${name}`); }
const rec = (name: string, url: string) => ({ name, url, logins: [], note: "", fields: {} });

check("Auto-categorize suggests by address first, then by name; unknown stays null", () => {
  assert.equal(suggestCategory(rec("Insta", "https://www.instagram.com/x")), "Sosyal Medya");
  assert.equal(suggestCategory(rec("Banka", "https://internetsubesi.isbank.com.tr")), "Banka / Finans");
  assert.equal(suggestCategory(rec("E-Devlet", "https://www.turkiye.gov.tr")), "Resmî İşler");
  assert.equal(suggestCategory(rec("x", "https://ivd.gib.gov.tr/")), "Resmî İşler");
  assert.equal(suggestCategory(rec("Hosting", "https://panel.natro.com")), "Developer / Sunucu / Posta");
  assert.equal(suggestCategory(rec("Midjourney", "midjourney.com")), "AI Kod / Görsel İçerikler");
  assert.equal(suggestCategory(rec("Trendyol hesabım", "")), "Alışveriş");
  assert.equal(suggestCategory(rec("Netflix", "https://www.netflix.com")), "Eğlence / Abonelik");
  assert.equal(suggestCategory(rec("Rastgele site", "https://ornek-firma-xyz.com")), null);
  const g = groupSuggestions([{ id: "1", data: rec("a", "instagram.com") }, { id: "2", data: rec("b", "tiktok.com") }, { id: "3", data: rec("c", "qwe.example") }]);
  assert.equal(g.groups[0][0], "Sosyal Medya"); assert.equal(g.groups[0][1].length, 2);
  // v1.2.53: an unknown site goes to «Çeşitli» (owner's choice); without it, it stays unknown.
  assert.equal(g.groups[1][0], "Çeşitli"); assert.equal(g.unknown.length, 0);
  assert.equal(groupSuggestions([{ id: "3", data: rec("c", "qwe.example") }], false).unknown.length, 1);
});

check("Sub-categories: «Parent › Child» names; '/' inside names stays one category", () => {
  const n = joinCat("Sosyal Medya", "kullanici");
  assert.equal(n, "Sosyal Medya › kullanici");
  assert.equal(parentOf(n), "Sosyal Medya"); assert.equal(leafOf(n), "kullanici");
  assert.ok(inGroup(n, "Sosyal Medya") && inGroup("Sosyal Medya", "Sosyal Medya") && !inGroup("Sosyal Medyalar", "Sosyal Medya"));
  assert.equal(parentOf("Developer / Sunucu / Posta"), "Developer / Sunucu / Posta");
  const tree = catTree(["Sosyal Medya", "Sosyal Medya › kullanici", "Sosyal Medya › gamestudio", "Banka", "Oyun › Steam"]);
  assert.deepEqual(tree.map((t) => t.parent), ["Sosyal Medya", "Banka", "Oyun"]);
  assert.deepEqual(tree[0].children, ["Sosyal Medya › kullanici", "Sosyal Medya › gamestudio"]);
});

check("Selected profile owns the list (Tüm Kayıtlar per account); counts follow it", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes("const accounts = !v.active ? v.accounts : v.accounts.filter((account) => account.accountId === v.active);"));
  assert.ok(app.includes("const scope = !v.active ? v.accounts : v.accounts.filter((account) => account.accountId === v.active);"));
  assert.ok(read("src/i18n.ts").includes('"nav.all": { tr: "Tüm Kayıtlar"'));
});

check("UI: auto-categorize preview, multi-select bar, editor suggestion, sub-category tree", () => {
  const app = read("src/ui/App.tsx");
  for (const id of ["auto-cat-modal", "auto-cat-apply", "cat-chip-auto", "pick-mode-btn", "pick-bar", "pick-apply", "editor-cat-suggest", "editor-cat-accept", "cat-subrow", 'v.view.startsWith("catg:")', "quick-reveal", "quick-open", "function rankQuick", "quick-results", "qr-copy-pass", "function siteHref", "dup-modal", "dup-apply", "function findDuplicates"]) assert.ok(app.includes(id), id);
  const side = read("src/ui/CategorySidebar.tsx");
  assert.ok(read("src/ui/SecurityDashboard.tsx").includes("const topRisks: DashRow[]") && read("src/ui/SecurityDashboard.tsx").includes("sec-item-user"));
  assert.ok(read("src/ui/state.tsx").includes("pm169.lastActive"));
  // office passwords: export only by the admin
  const appSrc = read("src/ui/App.tsx");
  assert.ok(appSrc.includes("export function canExportAccount(") && appSrc.includes("if ((EKIP_OFFICE_EMAILS as readonly string[]).includes(email)) return false;") && appSrc.includes("if (!canExportAccount(active)) return;"));
  for (const id of ["category-parent-select", "cat-add-sub", "catTree(cats.map"]) assert.ok(side.includes(id), id);
});

check("Bulk + Ekip: one refresh per bulk, Ekip categories written in one vaultCats update, renames synced to Ekip", () => {
  const st = read("src/ui/state.tsx");
  assert.ok(st.includes("async function bulkSetCategory(") && st.includes("addEkipCatsToMany(account.user.email"));
  assert.ok(st.includes("await syncEkipCats(account.user.email, { renames, adds, deletes })"));
  const br = read("src/ekip/bridge.ts");
  assert.ok(br.includes("export async function addEkipCatsToMany") && br.includes("export async function syncEkipCats"));
  const css = read("app/globals.css");
  const block = css.slice(css.indexOf("v1.2.11 — sub-categories"), css.indexOf("v1.2.9 — empty-state button"));
  assert.ok(block.length > 100 && !/(#8b5cf6|#7c3aed|#a855f7|#6366f1|violet|purple|indigo)/i.test(block));
});

console.log(`\nAll ${passed}/5 v1.2.11 tests passed!`);