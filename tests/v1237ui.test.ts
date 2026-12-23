// v1.2.37: simple sign-in screen, Sticky-style small unlock window, recent-login guard on account-deletion rules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");
let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

const wizard = read("src/ui/FirstRunWizard.tsx");
const app = read("src/ui/App.tsx");
const main = read("desktop/main.cjs");
const preload = read("desktop/preload.cjs");
const rules = read("firestore.rules");

check("1. One sign-in screen: Google + e-mail / invite / forgot links, no Classic login or Clean install", () => {
  assert.ok(wizard.includes('data-testid="wizard-google"'));
  assert.ok(wizard.includes('data-testid="wizard-existing-btn"') && wizard.includes('data-testid="wizard-invite-btn"') && wizard.includes('data-testid="wizard-forgot"'));
  assert.ok(!wizard.includes('"Klasik Giriş"') && !wizard.includes('"Temiz Kurulum') && !wizard.includes('step === "fresh"') && !wizard.includes("onClassicAuth"));
  assert.ok(!app.includes("function AuthScreen(") && !app.includes("classicAuth"));
});

check("2. Back button sits top-left in the header row (replaces the brand), not on the right", () => {
  const header = wizard.slice(wizard.indexOf('<div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>'), wizard.indexOf('{step === "main" && ('));
  assert.ok(header.indexOf("backButton") > 0 && header.indexOf("backButton") < header.indexOf("lang-btn"));
  assert.ok(wizard.includes('data-testid="wizard-back"') && wizard.includes("ArrowLeft"));
});

check("3. Lock screen: password + round Hello button right away, Ekip not offered as a separate first choice", () => {
  const lock = app.slice(app.indexOf("function LockedVaultScreen("), app.indexOf("function IconField("));
  assert.ok(lock.includes('data-testid="lock-bio-btn"') && lock.includes("lock-actions"));
  assert.ok(lock.includes('const vaultAccounts = accounts.filter((row) => row.source !== "ekip")'));
  assert.ok(!lock.includes("accounts.map((account) => (\n            <button"), "no clickable account list first");
  const modal = app.slice(app.indexOf("function AuthModal("), app.indexOf("function EkipVaultModal("));
  assert.ok(modal.includes('v.accounts.some((a) => !a.locked) && <button className={`ghost ${mode === "ekip"'));
});

check("4. Desktop window: compact while locked (sign-in 460x620, unlock 520x420), normal size once unlocked", () => {
  assert.ok(main.includes("const COMPACT_SIZE = { width: 460, height: 620 };") && main.includes("const UNLOCK_SIZE = { width: 520, height: 420 };"));
  assert.ok(main.includes("applyWindowMode(vaultState.unlocked);"));
  assert.ok(main.includes('win.once("leave-full-screen"') && !main.includes("if (win.isFullScreen()) win.setFullScreen(false);"), "full screen is left before shrinking (macOS animation)");
  assert.ok(main.includes('ipcMain.handle("pm169:set-locked-screen"') && preload.includes('"pm169:set-locked-screen"'));
  assert.ok(app.includes("window.desktopBridge?.setLockedScreen?.(lockedKind)"));
  assert.ok(/resizable: false,\s*\n?\s*maximizable: false,/.test(main));
});

check("5. Rules: deleting audit / snapshots / profile needs a sign-in from the last 10 minutes", () => {
  assert.ok(rules.includes("function recentLogin()") && rules.includes("request.auth.token.auth_time * 1000 > request.time.toMillis() - 600000"));
  assert.equal((rules.match(/recentLogin\(\) && !exists\(/g) || []).length, 3);
  assert.ok(rules.includes("allow delete: if owner(userEmail) && recentLogin();"));
});

check("6. v1.2.38: in the small desktop windows the card fills the window (no box-in-a-box)", () => {
  const css = read("app/globals.css");
  assert.ok(css.includes(".auth-card.lock-compact, .auth-card.wizard-card {") && css.includes("align-content: start;"), "phones + small windows: card fills the screen, content starts at the top");
  assert.ok(!css.includes("box-shadow: none; justify-content: center; background: radial"), "grid card must not stretch its rows (tall Google button)");
  assert.ok(css.includes(".wizard-google { width: 100%; height: 46px;") && css.includes(".primary.wizard-google { background: #1c232b;") && css.includes(".wizard-google .g-chip"));
});

check("7. v1.2.39: the update shows «installing, will reopen» and «update complete» notifications", () => {
  const main = read("desktop/main.cjs");
  assert.ok(main.includes("Güncelleme kuruluyor…") && main.includes("birazdan kendiliğinden yeniden açılacak"));
  assert.ok(main.includes('process.argv.includes("--updated")') && main.includes("Güncelleme tamamlandı"));
});

console.log(`v1237ui: ${passed}/7 passed`);
