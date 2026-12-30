// v1.2.53: categorization for every site — the most specific address wins, «Çeşitli» for the rest,
// «Yanlış kategorileri düzelt», hand-picked categories are never changed, bookmark titles put the site's name first.
import assert from "node:assert/strict";
import { ADULT_CATEGORY, groupSuggestions, MISC_CATEGORY, planCategoryFixes, suggestCategory } from "../src/client/autoCategory";
import { bmFixes, bmSuggestions } from "../src/client/bookmarkCats";
import { bookmarkTitle, cleanTitle } from "../src/client/siteTitle";

const s = (name: string, url: string) => suggestCategory({ name, url, logins: [], note: "" });
const DEV = "Developer / Sunucu / Posta";
let n = 0;
const ok = (fn: () => void) => { fn(); n += 1; };
type Row = { id: string; cat?: string; data: { name: string; url: string; logins: never[]; note: string; fields: Record<string, string> } };

// 1) developer consoles are not shopping / entertainment
ok(() => {
  assert.equal(s("App Store Connect", "https://appstoreconnect.apple.com"), DEV);
  assert.equal(s("Apple Developer", "developer.apple.com/account"), DEV);
  assert.equal(s("Google Play Console", "https://play.google.com/console/u/0/developers"), DEV);
  assert.equal(s("Partner Center", "https://partner.microsoft.com/dashboard"), DEV);
  assert.equal(s("Edge Add-ons", "https://partner.microsoftedge.com/"), DEV);
  assert.equal(s("Firefox AMO", "https://addons.mozilla.org/developers/"), DEV);
});
// 2) the most specific address wins (before, the first rule in the list won)
ok(() => {
  assert.equal(s("Apple Store", "https://www.apple.com/tr/shop/buy-iphone"), "Alışveriş");
  assert.equal(s("Apple Music", "music.apple.com"), "Eğlence / Abonelik");
  assert.equal(s("Copilot", "https://copilot.microsoft.com"), "AI Kod / Görsel İçerikler");
  assert.equal(s("Outlook", "https://outlook.live.com/mail"), DEV);
  assert.equal(s("AWS", "https://aws.amazon.com/console"), DEV);
  assert.equal(s("Amazon", "https://www.amazon.com.tr"), "Alışveriş");
  assert.equal(s("Gemini", "https://gemini.google.com/app"), "AI Kod / Görsel İçerikler");
  assert.notEqual(s("Apple ID", "https://appleid.apple.com"), "Alışveriş");
});
// 3) wider lists: Turkish and global sites
ok(() => {
  assert.equal(s("Axa", "https://www.axasigorta.com.tr"), "Banka / Finans");
  assert.equal(s("Coinbase", "coinbase.com"), "Banka / Finans");
  assert.equal(s("Bedaş", "https://www.bedas.com.tr"), "Operatör / Fatura");
  assert.equal(s("Zara", "zara.com/tr"), "Alışveriş");
  assert.equal(s("Udemy", "udemy.com"), "Eğlence / Abonelik");
  assert.equal(s("Hetzner", "https://accounts.hetzner.com"), DEV);
  assert.equal(s("Agoda", "agoda.com"), "Seyahat / Ulaşım");
  assert.equal(s("e-Okul", "https://e-okul.meb.gov.tr"), "Resmî İşler");
});
// 4) «Çeşitli»: nothing left uncategorized; adult sites get their own category (v1.2.69); the owner's «leave it» choice stays out
ok(() => {
  const rows: Row[] = [
    { id: "a", data: { name: "Bilinmeyen Site", url: "https://zzqx-unknown.example", logins: [], note: "", fields: {} } },
    { id: "b", data: { name: "Trendyol", url: "trendyol.com", logins: [], note: "", fields: {} } },
    { id: "c", data: { name: "x", url: "https://pornhub.com", logins: [], note: "", fields: {} } },
    { id: "d", data: { name: "Bıraktım", url: "https://other-unknown.example", logins: [], note: "", fields: { catBy: "user" } } },
  ];
  const plan = groupSuggestions(rows);
  assert.deepEqual(plan.groups.map(([c]) => c), ["Alışveriş", ADULT_CATEGORY, MISC_CATEGORY]);
  assert.deepEqual(plan.groups[1][1].map((r) => r.id), ["c"]);
  assert.deepEqual(plan.groups[2][1].map((r) => r.id), ["a"]);
  assert.deepEqual(plan.unknown, []);
});
// 5) «Yanlış kategorileri düzelt»: only automatic categories, never a hand-picked one or the owner's own category
ok(() => {
  const rows: Row[] = [
    { id: "1", cat: "Alışveriş", data: { name: "App Store Connect", url: "https://appstoreconnect.apple.com", logins: [], note: "", fields: {} } },
    { id: "2", cat: "Alışveriş", data: { name: "App Store Connect", url: "https://appstoreconnect.apple.com", logins: [], note: "", fields: { catBy: "user" } } },
    { id: "3", cat: "Benim İşlerim", data: { name: "GitHub", url: "github.com", logins: [], note: "", fields: {} } },
    { id: "4", cat: "Alışveriş", data: { name: "Trendyol", url: "trendyol.com", logins: [], note: "", fields: {} } },
    { id: "5", cat: MISC_CATEGORY, data: { name: "Ziraat internet şube", url: "https://zzqx.example", logins: [], note: "", fields: {} } },
    { id: "6", cat: "Sosyal Medya", data: { name: "Oyun hesabı", url: "", logins: [], note: "", fields: {} } },
  ];
  const fixes = planCategoryFixes(rows, (r) => r.cat || "");
  const flat = fixes.flatMap(([to, l]) => l.map((x) => `${x.row.id}:${x.from}→${to}`)).sort();
  assert.deepEqual(flat, ["1:Alışveriş→Developer / Sunucu / Posta", "5:Çeşitli→Banka / Finans"]);
});
// 6) bookmarks: own auto-sort gets «Çeşitli», hand-moved / «-» bookmarks are skipped, fixes only what auto-sort placed
ok(() => {
  const bm = (id: string, url: string, fields: Record<string, string>) => ({ id, data: { name: id, url, logins: [], note: "", fields } });
  const sug = bmSuggestions([bm("u1", "https://zzqx.example", {}), bm("u2", "https://zzqx.example", { bmCat: "-" }), bm("u3", "https://zzqx.example", { bmCatBy: "user" })]);
  assert.deepEqual(sug.map(([c, l]) => `${c}:${l.map((r) => r.id).join(",")}`), [`${MISC_CATEGORY}:u1`]);
  const fx = bmFixes([bm("f1", "https://appstoreconnect.apple.com", { bmCat: "Alışveriş", bmCatBy: "auto" }), bm("f2", "https://appstoreconnect.apple.com", { bmCat: "Alışveriş", bmCatBy: "user" }), bm("f3", "https://appstoreconnect.apple.com", { bmCat: "Alışveriş" })]);
  assert.deepEqual(fx.flatMap(([, l]) => l.map((x) => x.row.id)), ["f1"]);
});
// 7) bookmark titles: the site's own name first, page title kept
ok(() => {
  assert.equal(bookmarkTitle("Kablosuz Kulaklık X200 - Ornek Market", "https://www.ornekmarket.com/p/1"), "Ornek Market · Kablosuz Kulaklık X200");
  assert.equal(bookmarkTitle("Some video title - Example.com", "https://www.example.com/watch?v=1"), "Example · Some video title");
  assert.equal(bookmarkTitle("Login | Ornekbank", "https://ornekbank.com.tr"), "Ornekbank");
  assert.equal(bookmarkTitle("YouTube", "https://www.youtube.com"), null);
  assert.equal(bookmarkTitle("Ornek Market · Kulaklık", "https://ornekmarket.com"), null);
  // passwords keep the v1.2.12 behaviour (site name only)
  assert.equal(cleanTitle("Kablosuz Kulaklik X200 - Ornek Market", "https://ornekmarket.com"), "Ornek Market");
});
console.log(`v1.2.53 categories: ${n}/7 passed`);
