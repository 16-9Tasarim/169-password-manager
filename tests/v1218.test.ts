import assert from "node:assert/strict";
import fs from "node:fs";
import { datesInText, shortUrl, suggestedEndDate } from "../src/client/noteDate";
import { addressText, moveField, parseCustomFields, serializeCustomFields } from "../src/client/customFields";
import { eventLabel, isStale, parseUserAgent, withinLog, LOG_DAYS } from "../src/client/devices";
import { htmlToText, NOTE_HIGHLIGHTS, NOTE_TEXT_COLORS } from "../src/client/noteHtml";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  [PASS] ${name}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");
const app = read("src/ui/App.tsx");

check("1. Dates in a comment → end-date suggestion; long URLs shortened", () => {
  assert.deepEqual(datesInText("Gmail ile giriş yap. 5 Ağustos 2027 tarihine kadar."), ["2027-08-05"]);
  assert.deepEqual(datesInText("bitiş 05.08.2027, yenileme 2028-01-31"), ["2027-08-05", "2028-01-31"]);
  assert.deepEqual(datesInText("31 Şubat 2027"), []);
  assert.equal(suggestedEndDate("1 Ocak 2020 ve 5 Ağustos 2027", new Date(2026, 11, 21)), "2027-08-05");
  assert.equal(suggestedEndDate("hiç tarih yok"), null);
  const long = "https://auth.services.adobe.com/tr_TR/deeplink.html?deeplink=ssofirst&callback=https%3A%2F%2Fims-na1.adobelogin.com%2Fims";
  assert.equal(shortUrl(long), "auth.services.adobe.com/tr_TR/…");
  assert.equal(shortUrl("github.com"), "github.com");
  assert.ok(app.includes("<DetailExpiry item={item} owner={owner} />") && app.includes('data-testid="detail-url"'));
});

check("2. Custom fields (+ Alan ekle) and «copy whole address»", () => {
  const raw = serializeCustomFields([{ l: " KEP  adresi ", v: "x@hs01.kep.tr" }, { l: "", v: "" }, { l: "", v: "1234", s: true }]);
  const list = parseCustomFields(raw);
  assert.equal(list.length, 2);
  assert.equal(list[0].l, "KEP adresi");
  assert.equal(list[1].l, "Alan");
  assert.equal(list[1].s, true);
  assert.equal(moveField(list, 1, -1)[0].v, "1234");
  assert.equal(parseCustomFields("not json").length, 0);
  assert.equal(addressText({ address1: "Moda Cd. 5/3", zip: "34710", city: "Kadıköy", state: "İstanbul", country: "Türkiye" }), "Moda Cd. 5/3\n34710 Kadıköy · İstanbul / Türkiye");
  assert.equal(addressText({ billAddress1: "Ofis", billCity: "Şişli" }, "bill"), "Ofis\nŞişli");
  assert.ok(app.includes("<CustomFieldsEditor draft={draft} setDraft={setDraft} en={en} />") && app.includes("<CustomFieldsDetail item={item} />"));
});

check("3. Identity: personal / corporate, tax office + no, delivery and billing address", () => {
  for (const id of ["identity-kind-corporate", "identity-tax-office", "identity-tax-no", "identity-bill-same", 'prefix="bill"', "addrNote", "companyTitle"]) assert.ok(app.includes(id), id);
});

check("4. Devices & 14-day log; shared-computer mode; rules", () => {
  assert.equal(LOG_DAYS, 14);
  assert.ok(withinLog(new Date(Date.now() - 13 * 86_400_000).toISOString()));
  assert.ok(!withinLog(new Date(Date.now() - 15 * 86_400_000).toISOString()));
  assert.ok(isStale(new Date(Date.now() - 20 * 86_400_000).toISOString()));
  assert.deepEqual(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0"), { browser: "Edge", os: "Windows" });
  assert.deepEqual(parseUserAgent("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"), { browser: "Chrome", os: "Android" });
  assert.equal(eventLabel("new_device", false), "Yeni cihazdan ilk giriş");
  const rules = read("firestore.rules");
  assert.ok(rules.includes("match /devices/{deviceId}") && rules.includes("match /events/{eventId}") && rules.includes("function validEvent"));
  const dv = read("src/ui/DevicesView.tsx");
  assert.ok(dv.includes("5 * 60_000") && dv.includes("2 * 60_000") && dv.includes("60 * 60_000") && dv.includes("wipeThisComputer"));
  assert.ok(app.includes("<DeviceWatch />") && app.includes("<PublicSession />") && app.includes("<DevicesView />"));
});

check("5. Note editor: colours (no purple), highlight, checklist text, composer in the new-record window", () => {
  const all = [...NOTE_TEXT_COLORS.map((c) => c.hex), ...NOTE_HIGHLIGHTS.map((c) => c.css)].join(" ").toLowerCase();
  for (const bad of ["#8b5cf6", "#a855f7", "#7c3aed", "violet", "purple", "#6366f1"]) assert.ok(!all.includes(bad), bad);
  assert.equal(htmlToText('<ul data-check="1"><li data-c="1">süt</li><li data-c="0">ekmek</li></ul><hr><h1>Başlık</h1>'), "☑ süt\n☐ ekmek\n———\n\nBaşlık");
  const rn = read("src/ui/RichNote.tsx");
  for (const id of ["rn-color", "rn-mark", "rn-check", "rn-link", "rn-h1", "rn-center", "rn-count"]) assert.ok(rn.includes(id), id);
  assert.ok(app.includes("<NoteComposer draft={draft} setDraft={setDraft}"));
  assert.ok(!app.includes('<select value={draft.template} onChange'), "old Şablon drop-down removed");
  assert.ok(app.includes('data-testid="memo-kit"'));
});

check("6. Small fixes: «Ara», + only, pick button hidden when empty, empty categories/types hidden, Ekip window", () => {
  assert.ok(read("src/i18n.ts").includes('"action.search": { tr: "Ara", en: "Search" }'));
  assert.ok(app.includes('className="account-card account-add icon-only"') && !app.includes('<strong>{v.t("action.addAccount")}</strong>'));
  assert.ok(app.includes("{(items.length > 0 || pick) && <button"));
  assert.ok(read("src/ui/CategorySidebar.tsx").includes("cat-empty-toggle"));
  assert.ok(app.includes("hideEmpty />"));
  assert.ok(app.includes('data-testid="ekip-mail-btn"') && app.includes('className="or-divider"'));
  assert.ok(app.includes('data-testid="account-rename"') && fs.readFileSync("src/ui/accountScope.tsx", "utf8").includes("pm169.accountNick")); // v1.2.22: moved to accountScope.tsx
});

check("7. Secret Key view + other-computer guide + backup folder", () => {
  const sk = read("src/ui/SecretKeyCard.tsx");
  assert.ok(sk.includes("v.confirmOwner(email, password)") && sk.includes("60_000") && sk.includes("pm.example.com"));
  assert.ok(read("src/ui/state.tsx").includes("async function confirmOwner("));
  const main = read("desktop/main.cjs");
  assert.ok(main.includes('path.join(app.getPath("documents"), "169 Password Manager", "Yedekler")') && main.includes("pm169:backup-location-choose"));
  assert.ok(read("desktop/preload.cjs").includes("backupLocationOpen"));
  assert.ok(read("src/ui/OfflineBackupsCard.tsx").includes("<BackupLocationRow en={en} />"));
});

console.log(`v1.2.18 checks: ${passed}/7 passed`);
