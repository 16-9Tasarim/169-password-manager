// v1.2.69: bookmarks get category and short-name suggestions; Favoriler / Hızlı Erişim lists record types one by one.
import assert from "node:assert/strict";
import fs from "node:fs";
import { ADULT_CATEGORY, isAdultRecord, MISC_CATEGORY } from "../src/client/autoCategory";
import { bmCatOf, bmSuggestions } from "../src/client/bookmarkCats";
import { bookmarkTitle, shortenText } from "../src/client/siteTitle";
import { sectionOf, typeSections } from "../src/client/typeSections";
import { emptyEntry } from "../src/client/types";

const bm = (id: string, name: string, url: string, fields: Record<string, string> = {}) => ({ id, data: { name, url, logins: [], note: "", fields } });

// 1) the browser's own root folders are no category, so what lies in them is suggested
for (const root of ["Synced", "Other"]) {
  assert.equal(bmCatOf({ fields: { importedFolder: root } }), "");
  assert.equal(bmCatOf({ fields: { importedFolder: `${root} / Tarifler` } }), "Tarifler");
}
const plan = bmSuggestions([
  bm("a", "Uzun bir video", "https://xxx-ornek.example/v?1", { importedFolder: "Synced" }),
  bm("b", "Bir sayfa", "https://ornek.example", { importedFolder: "Synced" }),
  bm("c", "Bir sayfa", "https://ornek.example", { importedFolder: "Synced / Tarifler" }),
]);
assert.deepEqual(plan.map(([c, l]) => [c, l.map((r) => r.id)]), [[ADULT_CATEGORY, ["a"]], [MISC_CATEGORY, ["b"]]]);
assert.equal(isAdultRecord(bm("d", "Seksen günde dünya turu", "https://ornek.example").data), false);

// 2) names: site first, long page titles cut at a word, applying it twice changes nothing
const url = "https://www.ornekmarket.com/p/1";
const long = "Kablosuz Kulaklık X200 Siyah Gürültü Engelleyen Uzun Pil Ömürlü Model - Ornek Market";
const short = bookmarkTitle(long, url)!;
assert.equal(short, "Ornek Market · Kablosuz Kulaklık X200 Siyah Gürültü…");
assert.equal(bookmarkTitle(short, url), null);
assert.equal(bookmarkTitle(`Ornek Market - ${long.split(" - ")[0]}`, url), short);
assert.equal(bookmarkTitle("Çok uzun bir video başlığı - Xxx-ornek.com", "https://www.xxx-ornek.com/v?1"), "Xxx-ornek");
assert.equal(bookmarkTitle("Xxx-ornek", "https://www.xxx-ornek.com/v?1"), null);
assert.equal(shortenText("kısa"), "kısa");
assert.ok([...shortenText("a".repeat(90))].length <= 40);

// 3) sections: one per type in use, A-Z in Turkish, wifi / books / reminders are not «notes»
const e = (kind: Parameters<typeof emptyEntry>[0], template?: string) => { const d = emptyEntry(kind); if (template) d.template = template; return { data: d }; };
assert.deepEqual([e("memo", "book"), e("memo", "wifi"), e("memo", "expiry"), e("memo"), e("web")].map(sectionOf), ["book", "wifi", "expiry", "memo", "web"]);
const label: Record<string, string> = { web: "Web Hesapları", bookmark: "Yer İmleri", book: "Kitaplar", card: "Çek Kartları", memo: "Notlar" };
assert.deepEqual(typeSections([e("web"), e("bookmark"), e("web"), e("memo", "book"), e("card")], (id) => label[id]).map((s) => `${s.label}:${s.n}`), ["Çek Kartları:1", "Kitaplar:1", "Web Hesapları:2", "Yer İmleri:1"]);

// 4) wiring
const app = fs.readFileSync("src/ui/App.tsx", "utf8");
for (const id of ["type-secs", "cat-hint", "bm-hint", "editor-title-suggest"]) assert.ok(app.includes(`data-testid="${id}"`), id);
console.log("v1.2.69 sections and suggestions: passed");
