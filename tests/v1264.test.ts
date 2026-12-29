// v1.2.64: add / edit windows save when they are closed; nothing typed is lost.
// Run: tsx tests/v1264.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { emptyEntry } from "../src/client/types";
import { draftHasContent, draftNeedsSave, nameOrFallback } from "../src/client/editorDraft";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed += 1; console.log(`ok ${name}`); };
const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

check("1. an untouched new form closes without making a record", () => {
  for (const kind of ["web", "app", "memo", "identity", "document"] as const) {
    const d = emptyEntry(kind);
    assert.equal(draftNeedsSave(d, { ...d }, true), false, kind);
  }
  const id = emptyEntry("identity");
  assert.equal(draftHasContent({ ...id, fields: { phone: "+90 ", noteHtml: "<div><br></div>" } }), false);
  assert.equal(draftHasContent({ ...emptyEntry("memo"), name: "Başlıksız not" }, ["Başlıksız not"]), false);
});

check("2. anything typed counts, wherever it was typed", () => {
  const web = emptyEntry("web");
  assert.equal(draftHasContent({ ...web, note: "x" }), true);
  assert.equal(draftHasContent({ ...web, url: "a.com" }), true);
  assert.equal(draftHasContent({ ...web, logins: [{ ...web.logins[0], pass: "p" }] }), true);
  assert.equal(draftHasContent({ ...web, fields: { noteHtml: "<p>merhaba</p>" } }), true);
  assert.equal(draftHasContent({ ...web, fields: { phone: "+90 532" } }), true);
});

check("3. an existing record is saved only when something really changed", () => {
  const d = { ...emptyEntry("web"), name: "Site", fields: { a: "1", b: "2" } };
  assert.equal(draftNeedsSave(d, { ...d, fields: { b: "2", a: "1", phone: "+90 " }, modifiedAt: "later" }, false), false);
  assert.equal(draftNeedsSave(d, { ...d, name: "Site 2" }, false), true);
  assert.equal(draftNeedsSave(d, { ...d, favorite: true }, false), true);
  assert.equal(draftNeedsSave(d, { ...d, fields: { a: "1" } }, false), true);
});

check("4. a missing name never blocks saving", () => {
  const web = emptyEntry("web");
  assert.equal(nameOrFallback({ ...web, name: " Banka " }, false), "Banka");
  assert.equal(nameOrFallback({ ...web, url: "https://www.trendyol.com/giris" }, false), "trendyol.com");
  assert.equal(nameOrFallback({ ...web, logins: [{ ...web.logins[0], user: "ali" }] }, false), "ali");
  assert.equal(nameOrFallback(web, false), "Adsız kayıt");
  assert.equal(nameOrFallback(emptyEntry("memo"), false), "Başlıksız not");
  assert.equal(nameOrFallback({ ...emptyEntry("document"), fields: { fileName: "fatura.pdf" } }, false), "fatura");
});

check("5. every add / edit window uses the shared top bar and closes by saving", () => {
  for (const f of ["App.tsx", "BooksView.tsx", "CalendarView.tsx", "DocumentsView.tsx", "ExpiryReminderModal.tsx", "CategorySidebar.tsx"]) {
    const s = read(`src/ui/${f}`);
    assert.match(s, /<SaveHead /, f);
    assert.match(s, /useTopEscape\(/, f);
  }
  assert.match(read("src/ui/state.tsx"), /keepEditor = quiet\): Promise<boolean>/);
});

check("6. a wrong password without internet is called that, not a network error", () => {
  const i18n = read("src/i18n.ts");
  assert.match(i18n, /"err\.offline_wrong_master"/);
  assert.match(i18n, /"err\.offline_no_copy"/);
  assert.equal((read("src/ui/state.tsx").match(/new ApiError\(401, offlineSays\)/g) || []).length, 3);
  assert.doesNotMatch(i18n, /Zero knowledge: the master/);
});

check("7. Android's back button goes through the window on top", () => {
  assert.match(read("mobile/main.tsx"), /installPhoneBack\(\)/);
  const java = read("android/app/src/main/java/com/onaltiyadokuz/passwordmanager/MainActivity.java");
  assert.match(java, /pm169Back/);
  assert.match(java, /moveTaskToBack\(true\)/);
});

console.log(`v1264: ${passed}/7 passed`);
