// v1.2.14: Ekip Merkezi keeps the record type (Wi-Fi went to «Web Hesapları» and lost its password); Wi-Fi import cleanup.
import assert from "node:assert/strict";
import fs from "node:fs";
import { ekipFromEntry, ekipToEntry } from "../src/ekip/bridge";
import { emptyEntry } from "../src/client/types";
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${passed}. ${name}`); }
check("Wi-Fi survives the trip through Ekip Merkezi: type, network name and password are kept", () => {
  const e = emptyEntry("memo"); e.template = "wifi"; e.name = "Ofis_5G"; e.fields = { ...e.fields, ssid: "Ofis_5G", password: "Gizli#123", security: "WPA2" };
  const ekip = ekipFromEntry(e);
  assert.equal(ekip.user, "Ofis_5G"); assert.equal(ekip.pass, "Gizli#123");
  const back = ekipToEntry(JSON.parse(JSON.stringify(ekip)), []);
  assert.equal(back.kind, "memo"); assert.equal(back.template, "wifi"); assert.equal(back.fields.password, "Gizli#123"); assert.equal(back.fields.ssid, "Ofis_5G");
});
check("Web records stay exactly as Ekip Merkezi expects (no extra key); old records read as web", () => {
  const w = emptyEntry("web"); w.name = "Site"; w.url = "https://a.com"; w.logins[0].user = "u"; w.logins[0].pass = "p";
  const ekip = ekipFromEntry(w);
  assert.equal("pm169" in ekip, false); assert.equal(ekip.pass, "p");
  const old = ekipToEntry({ name: "Eski", url: "", user: "x", pass: "y", note: "" }, ["Banka"]);
  assert.equal(old.kind, "web"); assert.equal(old.logins[0].pass, "y"); assert.equal(old.fields.ekipCats, "Banka");
});
check("Card / bank keep their fields through Ekip Merkezi; categories are not duplicated inside", () => {
  const c = emptyEntry("card"); c.name = "Kart"; c.fields = { ...c.fields, cardNumber: "4111111111111111", ekipCats: "Finans" };
  const ekip = ekipFromEntry(c);
  assert.equal(ekip.pm169?.fields.cardNumber, "4111111111111111"); assert.equal(ekip.pm169?.fields.ekipCats, undefined);
  assert.equal(ekipToEntry(ekip, []).kind, "card");
});
check("Wi-Fi import goes to a personal vault; misplaced Ekip records are matched strictly before deleting", () => {
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes('chosen && chosen.source !== "ekip" && !chosen.locked ? chosen : v.accounts.find((a) => a.source !== "ekip" && !a.locked)'));
  // v1.2.16: still strict (Ekip only, no web address, name = a network saved on this PC, password empty or equal),
  // but no longer limited to «added by me in the last 7 days» — that missed real misplaced records.
  assert.ok(app.includes("a.source === \"ekip\" && !a.locked") && app.includes("!it.data.url.trim()") && app.includes("bySsid.get(it.data.name.trim())") && app.includes("return !cur || cur === pw;"));
  assert.ok(app.includes('data-testid="wifi-clean-confirm"'));
});
console.log(`\nAll ${passed}/4 v1.2.14 tests passed!`);