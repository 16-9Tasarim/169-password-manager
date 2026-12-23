// v1.2.13 checks: Ekip Merkezi name, sort, change-password page, remembered category, menu «Daha fazla», plain Turkish, faster unlock.
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p: string) => fs.readFileSync(p, "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${passed}. ${name}`); }
const app = read("src/ui/App.tsx"); const st = read("src/ui/state.tsx");
check("Office vault is shown as «Ekip Merkezi»; a category named Kategorisiz counts as uncategorized", () => {
  // v1.2.22: accountName moved to src/ui/accountScope.tsx (shared by every screen).
  assert.ok(st.includes('displayLabel: "Ekip Merkezi"') && read("src/ui/accountScope.tsx").includes('if (account.source === "ekip") return "Ekip Merkezi";'));
  assert.ok(app.includes("const isNone = (n: string) => /^(kategorisiz|uncategorized)$/i.test(n.trim());"));
});
check("Order: newest first by default, A-Z on request, remembered", () => {
  assert.ok(app.includes('window.localStorage.getItem("pm169.sort") === "name" ? "name" : "new"') && app.includes('data-testid="sort-btn"'));
});
check("Security dashboard: «Sitede değiştir» opens /.well-known/change-password; selected category remembered", () => {
  const sec = read("src/ui/SecurityDashboard.tsx");
  assert.ok(sec.includes("/.well-known/change-password") && sec.includes('data-testid="sec-change-page"'));
  assert.ok(st.includes('"pm169.lastCatView"'));
});
check("Menu: rarely used under «Daha fazla»; dead screens (connect / emergency / teams) not in the menu", () => {
  assert.ok(app.includes('const TOOL_HIDDEN = ["emergency", "connect", "teams"];') && app.includes("data-testid={`nav-more-${id}`}"));
});
check("Plain Turkish (no «Kripto v2» / «Secret Key» in Turkish texts); records open in parallel at unlock", () => {
  for (const f of ["src/ui/CryptoV2SecurityCard.tsx", "src/ui/FirstRunWizard.tsx", "src/ui/EmergencyKitModal.tsx"]) {
    const trLines = read(f).split("\n").filter((l) => /^\s*:\s*"/.test(l) || /tr: "/.test(l));
    assert.ok(!trLines.some((l) => /Kripto v2|Secret Key|AES-256|PBKDF2/.test(l)), f);
  }
  assert.ok(st.includes("for (let i = 0; i < remote.items.length; i += 48)"));
});
check("Wi-Fi from this PC: open hotspots and company networks are skipped; only networks with a password", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { parseWifiProfile } = require("../desktop/wifiImport.cjs");
  const prof = (auth: string, extra = "") => `<?xml version="1.0"?><WLANProfile><name>N</name><SSIDConfig><SSID><name>Ev &amp; Ofis</name></SSID></SSIDConfig><MSM><security><authEncryption><authentication>${auth}</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>${extra}</security></MSM></WLANProfile>`;
  const key = "<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>gizli&lt;123</keyMaterial></sharedKey>";
  const ok = parseWifiProfile(prof("WPA2PSK", key));
  assert.equal(ok.kind, "ok"); assert.equal(ok.ssid, "Ev & Ofis"); assert.equal(ok.password, "gizli<123"); assert.equal(ok.security, "WPA2");
  assert.equal(parseWifiProfile(prof("WPA3SAE", key)).security, "WPA3");
  assert.equal(parseWifiProfile(prof("open")).reason, "open");
  assert.equal(parseWifiProfile(prof("WPA2")).reason, "enterprise");
  assert.equal(parseWifiProfile(prof("WPA2PSK", key).replace("<useOneX>false", "<useOneX>true")).reason, "enterprise");
  assert.equal(parseWifiProfile(prof("WPA2PSK", key.replace("<protected>false", "<protected>true"))).reason, "no_password");
  const w = read("desktop/wifiImport.cjs");
  assert.ok(w.includes('"key=clear"') && w.includes("fs.rmSync(dir, { recursive: true, force: true })") && !/powershell/i.test(w.replace(/no PowerShell/g, "")));
  assert.ok(read("desktop/electron-builder.yml").includes("desktop/wifiImport.cjs") && app.includes('data-testid="wifi-import-btn"'));
});
check("Speed: list draws 80 rows first and adds more on scroll; code timers pause while hidden", () => {
  assert.ok(app.includes("const [rowLimit, setRowLimit] = useState(80);") && app.includes('data-testid="more-rows"'));
  assert.equal((app.match(/if \(document\.hidden\) return; \/\/ v1\.2\.13/g) || []).length, 3);
  assert.ok(read("desktop/main.cjs").includes("spellcheck: false,"));
});
console.log(`\nAll ${passed}/7 v1.2.13 tests passed!`);