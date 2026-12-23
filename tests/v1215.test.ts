// v1.2.15: quick search, most used, guest Wi-Fi QR, subscriptions, weekly summary, browser import, Sticky RTF notes.
import assert from "node:assert/strict";
import fs from "node:fs";
import { wifiQrText } from "../src/client/wifiQr";
import { collectSubs, nextRenewal, parsePrice, subTotals, daysUntil } from "../src/client/subscriptions";
import { buildDigest, digestDue, isoWeek } from "../src/client/weeklyDigest";
import { readableNote } from "../src/client/rtfText";
import { changeCase, htmlToText, textToHtml } from "../src/client/noteHtml";
import { detectFormat, parseImport } from "../src/client/importers";
import { ekipFromEntry, ekipToEntry } from "../src/ekip/bridge";
import { emptyEntry } from "../src/client/types";
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${passed}. ${name}`); }
const store: Record<string, string> = {};
(globalThis as any).window = { localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } } };
(globalThis as any).localStorage = (globalThis as any).window.localStorage;

check("Guest Wi-Fi QR text: WPA, special characters escaped, open network = nopass", () => {
  assert.equal(wifiQrText("Ev;Ağı", "a:b\\c", "WPA2"), "WIFI:T:WPA;S:Ev\\;Ağı;P:a\\:b\\\\c;;");
  assert.equal(wifiQrText("Kafe", "", ""), "WIFI:T:nopass;S:Kafe;;");
  assert.equal(wifiQrText("Eski", "12345", "WEP").startsWith("WIFI:T:WEP;"), true);
});
check("Subscriptions: Turkish / English prices, yearly → monthly, old renewal date rolls forward, currencies apart", () => {
  assert.equal(parsePrice("1.299,90 TL"), 1299.9); assert.equal(parsePrice("149,99"), 149.99); assert.equal(parsePrice("$1,299.50"), 1299.5); assert.equal(parsePrice("abc"), 0);
  const today = new Date(2026, 11, 21);
  assert.equal(nextRenewal("2026-01-05", "month", today), "2027-01-05");
  assert.equal(nextRenewal("2025-03-01", "year", today), "2027-03-01");
  const mk = (id: string, f: Record<string, string>) => ({ id, data: { name: id, fields: f } });
  const subs = collectSubs([mk("Netflix", { subPrice: "229,99", subCycle: "month", subRenew: "2026-12-24" }), mk("Adobe", { subPrice: "120", subCurrency: "USD", subCycle: "year" }), mk("Boş", {})], today);
  assert.equal(subs.length, 2); assert.equal(subs[0].name, "Netflix"); assert.equal(daysUntil(subs[0].renew, today), 3);
  const t = subTotals(subs); assert.equal(t.find((x) => x.currency === "USD")?.monthly, 10); assert.equal(t.find((x) => x.currency === "TRY")?.count, 1);
});
check("Subscription fields survive Ekip Merkezi; plain web records still travel without extra data", () => {
  const w = emptyEntry("web"); w.name = "Netflix"; w.logins[0].pass = "p"; w.fields = { ...w.fields, subPrice: "229,99", subRenew: "2026-12-24" };
  const back = ekipToEntry(JSON.parse(JSON.stringify(ekipFromEntry(w))), []);
  assert.equal(back.kind, "web"); assert.equal(back.fields.subPrice, "229,99"); assert.equal(back.logins[0].pass, "p");
  const plain = emptyEntry("web"); plain.name = "A";
  assert.equal("pm169" in ekipFromEntry(plain), false);
});
check("Weekly summary: once per week from Monday 09:00, only when there is news", () => {
  const mon8 = new Date(2026, 11, 21, 8, 0), mon10 = new Date(2026, 11, 21, 10, 0);
  assert.equal(digestDue(mon8, null), false); assert.equal(digestDue(mon10, null), true); assert.equal(digestDue(mon10, isoWeek(mon10)), false);
  assert.equal(digestDue(new Date(2026, 11, 23, 7, 0), "2026-W51"), true);
  const it = (name: string, fields: Record<string, string>) => ({ id: name, data: { name, kind: "web", fields, logins: [{}] } });
  assert.equal(buildDigest([it("A", {})], 0, false, mon10), null);
  const msg = buildDigest([it("Netflix", { subPrice: "10", subRenew: "2026-12-24" })], 2, false, mon10);
  assert.ok(msg && msg.body.includes("2 şifren") && msg.body.includes("Netflix"));
});
check("Sticky Password RTF notes stored as hex become readable text (Turkish letters too)", () => {
  const rtf = "{\\rtf1\\ansi\\ansicpg1254{\\fonttbl{\\f0 Arial;}}\\f0 Kullan\\'fdc\\'fd ad\\'fd: 12345\\par \\u350?ifre: abc\\par}";
  assert.equal(readableNote(Buffer.from(rtf, "utf16le").toString("hex").toUpperCase()), "Kullanıcı adı: 12345\nŞifre: abc");
  assert.equal(readableNote(rtf), "Kullanıcı adı: 12345\nŞifre: abc");
  assert.equal(readableNote("Normal not 1234"), "Normal not 1234");
  assert.equal(readableNote("DEADBEEF"), "DEADBEEF");
});
check("v1.2.16 notes: Turkish upper / lower / title case, plain text kept beside the formatting", () => {
  assert.equal(changeCase("istanbul ılık", "upper"), "İSTANBUL ILIK"); assert.equal(changeCase("İSTANBUL ILIK", "lower"), "istanbul ılık");
  assert.equal(changeCase("akbank kullanıcı adı", "title"), "Akbank Kullanıcı Adı");
  assert.equal(htmlToText("<b>Kalın</b><br>satır<div>iki &amp; üç</div>"), "Kalın\nsatır\niki & üç");
  assert.equal(textToHtml("<a>\n1"), "&lt;a&gt;<br>1");
});
check("Browser CSV (Chrome / Edge / Firefox) is read into web logins", () => {
  const chrome = "name,url,username,password,note\nGitHub,https://github.com/login,ali,pw1,\n";
  const r = parseImport(detectFormat(chrome, "Chrome Passwords.csv"), chrome, "Chrome Passwords.csv").entries;
  assert.equal(r.length, 1); assert.equal(r[0].logins[0].user, "ali"); assert.equal(r[0].logins[0].pass, "pw1"); assert.ok(r[0].url.includes("github.com"));
  const ff = "\"url\",\"username\",\"password\",\"httpRealm\",\"formActionOrigin\",\"guid\",\"timeCreated\",\"timeLastUsed\",\"timePasswordChanged\"\n\"https://a.com\",\"u\",\"p\",,\"\",\"{x}\",\"1\",\"1\",\"1\"\n";
  const f = parseImport(detectFormat(ff, "logins.csv"), ff, "logins.csv").entries;
  assert.equal(f.length, 1); assert.equal(f[0].logins[0].pass, "p");
});
check("Wiring: palette, global shortcut, autotype over stdin, live sync, auto offline backup, old PIN/2FA card gone", () => {
  const app = fs.readFileSync("src/ui/App.tsx", "utf8"), main = fs.readFileSync("desktop/main.cjs", "utf8"), bridge = fs.readFileSync("desktop/autofill/bridge.cjs", "utf8");
  assert.ok(app.includes('data-testid="palette-input"') && app.includes("<AutoOfflineBackup />") && app.includes("<WeeklyDigest />") && app.includes("<BrowserPasswordsCard />"));
  assert.ok(app.includes("function RowMenu(") && app.includes("row-menu-bulk-delete") && app.includes("e.shiftKey && anchorRef.current"), "right-click menu + Shift/Ctrl bulk delete");
  assert.ok(app.includes("function ExpiryBadge(") && app.includes('data-testid="kind-fixed"') && fs.readFileSync("src/ui/NotesView.tsx", "utf8").includes("<RichNote"), "expiry badge, fixed type, rich notes");
  assert.ok(app.includes("function ItemDates(") && app.includes('data-testid="wifi-changed"') && app.includes("statusOf(n) !== \"same\""), "dates + Wi-Fi changed password updates instead of duplicating");
  assert.ok(app.includes("chips.none > 0 && autoCount > 0"), "auto-categorize chip only when it has suggestions");
  assert.ok(!app.includes('"PIN, 2FA & Email Recovery"') && !app.includes("<PinSetter />"));
  assert.ok(main.includes('globalSearch: "CommandOrControl+Shift+Space"') && main.includes("pm169:palette-fill"));
  assert.ok(bridge.includes("[Console]::In.ReadToEnd()"));
  assert.ok(fs.readFileSync("src/ui/state.tsx", "utf8").includes("watchVaultChanges"));
  assert.ok(fs.readFileSync("src/ui/OfflineBackupsCard.tsx", "utf8").includes("export function AutoOfflineBackup"));
});
console.log(`All ${passed}/8 v1.2.15–v1.2.16 tests passed!`);
