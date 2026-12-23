// v1.2.42: own address pm.example.com. Links people see point there; everything that installed
// copies depend on (updates, extension downloads/updates, store pages) stays on your-firebase-project.web.app, which keeps working.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");
const NEW = "pm.example.com";
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("1. public host is the own domain; the Firebase host is kept as legacy", () => {
  const cfg = read("src/lib/vaultFirebase.ts");
  assert.ok(cfg.includes(`VAULT_HOST = "https://${NEW}"`) && cfg.includes('LEGACY_HOST = "https://your-firebase-project.web.app"'));
  assert.ok(cfg.includes('"your-firebase-project.firebaseapp.com"'), "firebaseapp.com stays the fallback sign-in helper");
});

check("2. e-mail links (verification, reset, sign-in hint) use the own domain", () => {
  const fb = read("src/lib/firebaseVault.ts");
  assert.ok(!fb.includes('"https://your-firebase-project.web.app'), "no hard-coded old host left in e-mail links");
  assert.ok(fb.split("VAULT_HOST").length - 1 >= 5);
});

check("3. links people copy or click (invite, share, privacy/terms, secret key help) show the own domain", () => {
  // invite message TR/EN + (v1.2.45) «approved» message TR/EN; never the old web.app address
  assert.ok(read("src/client/inviteCode.ts").split(NEW).length - 1 === 2);
  assert.ok(!read("src/client/inviteCode.ts").includes("web.app"));
  assert.ok(read("src/client/share.ts").includes(`origin = "https://${NEW}"`));
  assert.ok(read("src/ui/App.tsx").includes(`https://${NEW}/privacy`) && read("src/ui/App.tsx").includes(`https://${NEW}/terms`));
  assert.ok(read("src/ui/SecretKeyCard.tsx").includes(NEW) && read("app/delete-account/page.tsx").includes(NEW));
});

check("4. installed copies keep working: updates and extension downloads stay on the Firebase address", () => {
  assert.ok(read("desktop/updater.cjs").includes('"https://your-firebase-project.web.app/updates/latest.json"'));
  assert.ok(read("desktop/extensions.cjs").includes("https://your-firebase-project.web.app/downloads/169-firefox-extension.xpi"));
  assert.ok(read("extensions/chromium/vault.js").includes('DEFAULT_SERVER = "https://your-firebase-project.web.app"'));
});

check("5. the desktop app trusts the new address (navigation, local bridge, CSP); desktop sign-in still on firebaseapp.com", () => {
  assert.ok(read("desktop/main.cjs").includes(`host === "${NEW}"`));
  assert.ok(read("desktop/autofill/bridgeAuth.cjs").includes(`origin === "https://${NEW}"`));
  assert.ok(read("desktop/embeddedServer.cjs").includes(`https://${NEW} `));
  assert.ok(read("app/desktop-auth/page.tsx").includes(`window.location.hostname === "${NEW}"`));
});

console.log(`v1242: ${passed}/5 passed`);
