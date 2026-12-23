import assert from "node:assert/strict";
import fs from "node:fs";
import { bioName, withBio } from "../src/client/bioName";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  [PASS] ${name}`); };
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/605.1.15 Electron/39.0.0 Safari/605.1.15";
const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36";
const IPH = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const AND = "Mozilla/5.0 (Linux; Android 16; SM-F9xx) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36";

check("1. Biometric name follows the device", () => {
  assert.equal(bioName(WIN), "Windows Hello");
  assert.equal(bioName(MAC), "Touch ID");
  assert.equal(bioName(IPH), "Face ID / Touch ID");
  assert.equal(bioName(AND, "tr"), "Parmak izi / yüz");
  assert.equal(withBio("Windows Hello ile hızlı aç", "tr", MAC), "Touch ID ile hızlı aç");
  assert.equal(withBio("Windows Hello / Touch ID / biyometri ile kasa aç", "tr", MAC), "Touch ID / biyometri ile kasa aç");
  assert.equal(withBio("Windows Hello ile hızlı aç", "tr", WIN), "Windows Hello ile hızlı aç");
});

check("2. Texts pass through withBio (i18n, toasts, App); Wi-Fi import hidden on a Mac", () => {
  assert.ok(fs.readFileSync("src/i18n.ts", "utf8").includes("return withBio(text"));
  assert.ok(fs.readFileSync("src/ui/state.tsx", "utf8").includes("text: withBio(next.text)"));
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(!/"[^"\n]*Windows Hello[^"\n]*"/.test(app), "no hard-coded Windows Hello string left in App.tsx");
  assert.ok(app.includes("!/Macintosh|Mac OS X/i.test(navigator.userAgent"));
});

console.log(`v1.2.20 checks: ${passed}/2 passed`);
