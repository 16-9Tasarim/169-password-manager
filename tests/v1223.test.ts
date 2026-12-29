// v1.2.23: screenshot → record. Text samples are what OCR typically returns (including its usual mistakes).
import assert from "node:assert/strict";
import fs from "node:fs";
import { applyShot, datesIn, fromTrDate, ibanOk, luhnOk, parseMrz, parseScreenshotText, shotConflicts, shotFixes, shotSame, tcknOk, toTrDate } from "../src/client/screenshotParse";
import { restoreTurkish } from "../src/client/trNames";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  [PASS] ${passed}. ${name}`); };
const all = (r: ReturnType<typeof parseScreenshotText>) => new Set(r.found.map((f) => f.key));

check("Checksums: card (Luhn), IBAN (mod 97), T.C. kimlik no", () => {
  assert.ok(luhnOk("4111111111111111") && !luhnOk("4111111111111112"));
  assert.ok(ibanOk("TR330006100519786457841326") && !ibanOk("TR330006100519786457841327"));
  assert.ok(tcknOk("10000000146") && !tcknOk("10000000147"));
  assert.equal(toTrDate("1990-02-01"), "01.02.1990"); assert.equal(fromTrDate("01.02.1990"), "1990-02-01"); // preview shows Turkish dates
});

check("Card: number (even with O for 0), expiry, CVV, name, bank, network", () => {
  const r = parseScreenshotText("Garanti BBVA Bonus\n4111 1111 1111 1lll\nVALID THRU 09/28\nADA YILMAZ\nCVV: 123");
  assert.equal(r.kind, "card");
  assert.equal(r.fields.cardNumber, "4111 1111 1111 1111");
  assert.equal(r.fields.cardExpiry, "09/28");
  assert.equal(r.fields.cvv, "123");
  assert.equal(r.fields.cardHolder, "ADA YILMAZ");
  assert.equal(r.fields.issuingBank, "Garanti BBVA");
  assert.equal(r.fields.cardType, "Visa");
});

check("Bank: IBAN, bank, holder, currency", () => {
  const r = parseScreenshotText("Ziraat Bankası\nAlıcı Adı: Çağla Doğan\nIBAN\nTR33 0006 1005 1978 6457 8413 26\nHesap No: 12345678-5001\nUSD hesabı");
  assert.equal(r.kind, "bank");
  assert.equal(r.fields.iban, "TR33 0006 1005 1978 6457 8413 26");
  assert.equal(r.fields.bankName, "Ziraat Bankası");
  assert.equal(r.fields.holder, "Çağla Doğan");
  assert.equal(r.fields.accountNo, "12345678-5001");
  assert.equal(r.fields.currency, "USD");
});

check("Identity card: T.C. no, name on the next line, birth date, validity", () => {
  const r = parseScreenshotText("TÜRKİYE CUMHURİYETİ KİMLİK KARTI\nT.C. Kimlik No / TR Identity No\n10000000146\nSoyadı / Surname\nYILMAZ\nAdı / Given Name(s)\nADA\nDoğum Tarihi / Date of Birth\n01.02.1990\nSon Geçerlilik / Valid Until\n15.06.2031");
  assert.equal(r.kind, "identity");
  assert.equal(r.fields.idNumber, "10000000146");
  assert.equal(r.fields.firstName, "Ada");
  assert.equal(r.fields.lastName, "Yılmaz");
  assert.equal(r.fields.birthDate, "1990-02-01");
  assert.equal(r.fields.membership, "2031-06-15");
});

check("v1.2.24: a sideways phone photo of an ID (labels unreadable) still gives number, name and dates", () => {
  // synthetic sample shaped like OCR of a sideways phone photo after turning it upright (low resolution)
  const r = parseScreenshotText("Sa —— ==\nTÜRKİYE CUMHURİYETİ KİMLİK KARTI\nREPUBLIC OF TURKEY IDENTITY CARD\n10000000146 :\nYILMAZ ş\ni ADA\nib Date of Birth siyeti / Görde\n07.04.1991 E/M (21525\nSEE 20.10.2032 sine -\nKanz Haaa");
  assert.equal(r.kind, "identity");
  assert.equal(r.fields.idNumber, "10000000146");
  assert.equal(r.fields.lastName, "Yılmaz");
  assert.equal(r.fields.firstName, "Ada");
  assert.equal(r.fields.birthDate, "1991-04-07");
  assert.equal(r.fields.membership, "2032-10-20");
  assert.equal(parseScreenshotText("BL VA ç a A BA al ae ÇAL\nxx yy").name, "", "noise gives no made-up title");
});

check("Wi-Fi: label/value lines and the WIFI: QR text", () => {
  const r = parseScreenshotText("Wi-Fi ayarları\nAğ adı: Studio_5G\nŞifre: Gizli-12345\nGüvenlik: WPA2");
  assert.equal(r.kind, "wifi");
  assert.equal(r.fields.ssid, "Studio_5G");
  assert.equal(r.fields.password, "Gizli-12345");
  assert.equal(r.fields.security, "WPA2");
  const q = parseScreenshotText("WIFI:S:Ev Ağı;T:WPA;P:abc\\;123;;");
  assert.equal(q.fields.ssid, "Ev Ağı");
  assert.equal(q.fields.password, "abc;123");
});

check("Membership: fee, currency, monthly/yearly, renewal and end dates", () => {
  const r = parseScreenshotText("Netflix\nPremium plan\n₺229,99 / ay\nSonraki ödeme tarihi: 15 Ocak 2027\nnetflix.com");
  assert.equal(r.kind, "membership");
  assert.equal(r.fields.subPrice, "229,99");
  assert.equal(r.fields.subCurrency, "TRY");
  assert.equal(r.fields.subCycle, "month");
  assert.equal(r.fields.subRenew, "2027-01-15");
  assert.equal(r.url, "netflix.com");
  assert.equal(r.name, "Netflix");
  const misread = parseScreenshotText("Netflix\nPremium plan\nH229,99 / ay\nSonraki ödeme tarihi: 15 Ocak 2027"); // «₺» read as «H»
  assert.equal(misread.fields.subPrice, "229,99");
  assert.equal(misread.fields.subCurrency, "TRY");
  const y = parseScreenshotText("Adobe Creative Cloud\nYıllık abonelik 4.999,00 TL\nBitiş tarihi: 31.12.2026");
  assert.equal(y.fields.subCycle, "year");
  assert.equal(y.fields.subPrice, "4999,00");
  assert.equal(y.fields.membership, "2026-12-31");
});

check("Web login: site, user, password; masked dots are not taken as a password", () => {
  const r = parseScreenshotText("instagram.com\nKullanıcı adı: ali.yilmaz\nŞifre: deneme_1234");
  assert.equal(r.kind, "web");
  assert.deepEqual([r.url, r.user, r.pass, r.name], ["instagram.com", "ali.yilmaz", "deneme_1234", "Instagram"]);
  assert.equal(parseScreenshotText("E-posta: a@b.com\nŞifre: ••••••••").pass, "");
  assert.ok(all(r).has("pass"));
});

check("Apply: new record gets everything; an existing record keeps what it already has", () => {
  const r = parseScreenshotText("instagram.com\nKullanıcı adı: yeni\nŞifre: Yeni-1");
  const picked = new Set(r.found.map((f) => f.key));
  const values = Object.fromEntries(r.found.map((f) => [f.key, f.value]));
  const fresh = applyShot(null, r, picked, values);
  assert.equal(fresh.url, "https://instagram.com");
  assert.equal(fresh.logins[0].user, "yeni");
  const existing = applyShot({ ...fresh, logins: [{ ...fresh.logins[0], user: "eski", pass: "" }] }, r, picked, values);
  assert.equal(existing.logins[0].user, "eski");
  assert.equal(existing.logins[0].pass, "Yeni-1");
  const card = applyShot(null, parseScreenshotText("5555 5555 5555 4444 12/27"), new Set(["cardNumber"]), { cardNumber: "5555 5555 5555 4444" });
  assert.equal(card.kind, "card");
  assert.equal(card.fields.cardNumber, "5555 5555 5555 4444");
  assert.equal(card.fields.cardExpiry, undefined, "only ticked fields are written");
});

check("Wiring: OCR runs from the app's own files only; editor and «Ekle» offer it", () => {
  const ocr = fs.readFileSync("src/client/ocr.ts", "utf8");
  assert.ok(ocr.includes('workerPath: "/ocr/worker.min.js"') && ocr.includes('langPath: "/ocr/lang"') && ocr.includes('corePath: "/ocr/core"') && ocr.includes("workerBlobURL: false"));
  assert.ok(!/https?:\/\//.test(ocr.replace(/\/\/.*$/gm, "")), "no remote URL in the OCR module");
  // v1.2.54: Android packs the language file unzipped (.gz suffix dropped) → read it plain there.
  assert.ok(ocr.includes("gzip: !onAndroidApp()") && ocr.includes('getPlatform?.() === "android"'), "Android reads the unzipped language file");
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes("<ShotFill") && app.includes('testId="shot-add"'));
  for (const f of ["firebase.json", "desktop/embeddedServer.cjs"]) assert.ok(fs.readFileSync(f, "utf8").includes("'wasm-unsafe-eval'"), f);
});

check("v1.2.24: back of the ID (machine-readable lines) fills the same record; differences are the user's choice", () => {
  // OCR of a back side: «<<» sometimes comes out as «««» or with spaces; the check digits still verify the dates
  const back = "TÜRKİYE CUMHURİYETİ KİMLİK KARTI\nAnne Adı / Mother's Name\nAYŞE\nBaba Adı / Father's Name\nMEHMET\nI<TURB12C34567<1<10000000146<<<\n9001158F3306208TUR<<<<<<<<<<<8\nYILMAZ«ADA<NUR<<<<<<<<<<<<<<";
  assert.equal(parseMrz("I<KTURC47M812361<10000000146<<<")?.docNo, "C47M81236", "a stray letter after I< is tolerated");
  const m = parseMrz(back)!;
  assert.deepEqual([m.idNumber, m.docNo, m.birthDate, m.expiry, m.sex, m.lastName, m.firstName], ["10000000146", "B12C34567", "1990-01-15", "2033-06-20", "F", "Yilmaz", "Ada Nur"]);
  const r = parseScreenshotText(back);
  assert.equal(r.kind, "identity");
  assert.equal(r.fields.motherName, "Ayşe");
  assert.equal(r.fields.fatherName, "Mehmet");
  assert.equal(r.fields.gender, "K / F");
  assert.equal(r.fields.membership, "2033-06-20");
  assert.equal(parseMrz("9001150F3306208TUR<<<<<<<<<<<8")?.birthDate, undefined, "a wrong check digit is not trusted");
  // the front was read first: same values (accents aside) are left alone, a different one waits for the user
  const front = applyShot(null, parseScreenshotText("T.C. Kimlik No\n10000000146\nSoyadı / Surname\nYILMAZ\nAdı / Given Name(s)\nADA\nDoğum Tarihi\n15.01.1990"), new Set(["idNumber", "lastName", "firstName", "birthDate", "name"]), { idNumber: "10000000146", lastName: "Yılmaz", firstName: "Ada", birthDate: "1990-01-15", name: "Ada Yılmaz" });
  const conflicts = shotConflicts(front, r);
  assert.deepEqual(Object.keys(conflicts).sort(), ["firstName", "name"], "Yilmaz = Yılmaz; only the given name differs");
  assert.ok(shotSame(front, r).has("lastName"));
  assert.ok(shotSame({ ...front, name: "Ada Yılmaz" }, parseScreenshotText("I<TURB12C34567<1<10000000146<<<\n9001158F3306208TUR<<<<<<<<<<<8\nYILMAZ<<ADA<<<<<<<<<<<<<<")).has("name"), "same title is not offered again");
  const keep = applyShot(front, r, new Set(r.found.map((f) => f.key).filter((k) => !(k in conflicts))), Object.fromEntries(r.found.map((f) => [f.key, f.value])));
  assert.equal(keep.fields.firstName, "Ada");
  assert.equal(keep.fields.lastName, "Yılmaz", "Turkish letters from the front are kept");
  assert.equal(keep.fields.motherName, "Ayşe");
  const took = applyShot(front, r, new Set(["firstName"]), { firstName: "Ada Nur" }, new Set(["firstName"]));
  assert.equal(took.fields.firstName, "Ada Nur");
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes('testId="id-front"') && app.includes('testId="id-back"'), "identity form offers both sides");
});

check("v1.2.25: Turkish letters come back in names; look-alike letters in numbers and dates are fixed; a checked number wins", () => {
  assert.equal(restoreTurkish("Cagla Dogan"), "Çağla Doğan");
  assert.equal(restoreTurkish("Emıne"), "Emine", "missed dot of İ");
  assert.equal(restoreTurkish("DOGAN"), "DOĞAN");
  assert.equal(restoreTurkish("Zxqv"), "Zxqv", "unknown words stay");
  const back = parseScreenshotText("Anne Adı / Mother's Name\nEMINE\nI<TURB12C34567<1<10000000146<<<\n9001158M3306208TUR<<<<<<<<<<<8\nDOGAN<<CAGLA<<<<<<<<<<<<<<<<<");
  assert.deepEqual([back.fields.lastName, back.fields.firstName, back.fields.motherName], ["Doğan", "Çağla", "Emine"]);
  assert.deepEqual(datesIn("Doğum O7.O4.l991 — Geçerlilik 2O.1O.2O32"), ["1991-04-07", "2032-10-20"]);
  const saved = applyShot(null, parseScreenshotText("T.C. Kimlik No\n10000000146"), new Set(["idNumber"]), { idNumber: "10000000147" });
  const fix = shotFixes(saved, back);
  assert.ok(fix.has("idNumber"), "the number that passes its check replaces one that fails");
  assert.ok(!("idNumber" in shotConflicts(saved, back)));
});

check("v1.2.27: a wrong master password says so on every unlock path (not «İşlem tamamlanamadı»)", () => {
  const st = fs.readFileSync("src/ui/state.tsx", "utf8");
  const bare = st.split("\n").filter((l) => /await unwrapPrivate\([^)]*\.(encPriv|user\.encPriv), keys\.vault\)/.test(l) && !/wrong_master/.test(l) && !/try \{/.test(l) && !/unwrapPrivate\(k\.encPriv/.test(l)); // quickCheckMaster: inside try, returns false
  const guarded = (l: string) => { const i = st.indexOf(l); return /try \{\s*$/.test(st.slice(Math.max(0, i - 60), i)); };
  assert.deepEqual(bare.filter((l) => !guarded(l)).map((l) => l.trim()), [], "every master-password unwrap maps a failure to wrong_master");
});

check("v1.2.27: the service worker leaves other sites' requests alone (Google sign-in on repeat visits)", () => {
  const sw = fs.readFileSync("public/sw.js", "utf8");
  const handler = sw.slice(sw.indexOf('addEventListener("fetch"'));
  const guard = handler.indexOf("url.origin !== self.location.origin");
  assert.ok(guard > 0 && guard < handler.indexOf("respondWith"), "cross-origin requests return before any respondWith");
  assert.ok(/method !== "GET"/.test(handler), "only GET is handled");
  assert.ok(!/const CACHE = "pm169-v2"/.test(sw), "cache name bumped so the fixed worker installs");
});

check("v1.2.28: the master-password reset and recovery windows open above the lock / «Kasanı aç» screens", () => {
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes('className="modal-back key-top-back" data-testid="reset-modal"'), "reset window on the top layer");
  const rec = app.slice(app.indexOf("function RecoveryModal"));
  assert.ok(rec.slice(0, 2000).includes('className="modal-back key-top-back"'), "recovery window on the top layer");
  const css = fs.readFileSync("app/globals.css", "utf8");
  const z = (sel: string) => Number(css.match(new RegExp(sel.replace(/[.]/g, "\\.") + "\\s*\\{[^}]*z-index:\\s*(\\d+)"))?.[1]);
  assert.ok(z(".modal-back.key-top-back") > z(".modal-back.onboarding-back"));
});

check("v1.2.29: desktop Google sign-in falls back to a same-tab redirect when the popup is blocked", () => {
  const page = fs.readFileSync("app/desktop-auth/page.tsx", "utf8");
  assert.ok(/getRedirectResult\(/.test(page), "picks up the redirect answer on load");
  assert.ok(/auth\/popup-blocked"[\s\S]{0,300}signInWithRedirect\(/.test(page), "popup-blocked → signInWithRedirect");
  assert.ok(page.indexOf('sessionStorage.setItem("pm169-state"') < page.indexOf("getRedirectResult(getAuth"), "port/state saved before leaving the tab");
});

check("v1.2.30: e-mail reset works without a custom action URL (temporary password from Firebase's page proves the e-mail)", () => {
  const fv = fs.readFileSync("src/lib/firebaseVault.ts", "utf8");
  const fn = fv.slice(fv.indexOf("export async function openVaultResetWithLinkPassword"));
  assert.ok(/await openSession\(normalized, linkPassword\)/.test(fn.slice(0, 500)), "signs in with the temporary password");
  const st = fs.readFileSync("src/ui/state.tsx", "utf8");
  assert.ok(/verifyResetLink, finishEmailReset/.test(st), "exposed to the UI");
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  for (const id of ["reset-link-step", "reset-link-pass", "reset-link-verify", "reset-verified", "reset-link-have"]) assert.ok(app.includes(`data-testid="${id}"`), id);
  // the new master password still goes through finishEmailReset → completeReset → applyEmailMasterReset (which replaces the temporary password)
  assert.ok(/applyEmailMasterReset\(email, next\.auth, encPriv\)/.test(st));
});

console.log(`v1.2.23 checks: ${passed}/17 passed`);
