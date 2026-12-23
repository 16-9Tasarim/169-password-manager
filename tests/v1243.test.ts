// v1.2.43: Google sign-in on the web. The sign-in window now runs on the page's own Firebase Hosting address
// (same site), because with the helper on firebaseapp.com Chrome dropped the answer after the account was chosen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authDomainFor } from "../src/lib/vaultFirebase";

let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("1. own addresses use themselves as the sign-in helper", () => {
  assert.equal(authDomainFor("pm.example.com", "https:"), "pm.example.com");
  assert.equal(authDomainFor("your-firebase-project.web.app", "https:"), "your-firebase-project.web.app");
});

check("2. desktop (localhost), phone apps, dev server and unknown hosts keep firebaseapp.com", () => {
  const cases: Array<[string | undefined, string | undefined]> = [["localhost", "http:"], ["127.0.0.1", "http:"], ["localhost", "https:"], ["evil.example.com", "https:"], [undefined, undefined]];
  for (const [h, p] of cases) assert.equal(authDomainFor(h, p), "your-firebase-project.firebaseapp.com", String(h));
});

check("3. the desktop sign-in page and the Ekip project are untouched", () => {
  assert.ok(readFileSync("app/desktop-auth/page.tsx", "utf8").includes('authDomain: "your-firebase-project.firebaseapp.com"'));
  assert.ok(readFileSync("src/ekip/config.ts", "utf8").includes('authDomain: "your-team-firebase-project.firebaseapp.com"'));
});

check("4. the page's security rules allow the same-site helper frame", () => {
  const fj = readFileSync("firebase.json", "utf8");
  assert.ok(/frame-src 'self'/.test(fj) && fj.includes("same-origin-allow-popups"));
});

console.log(`v1243: ${passed}/4 passed`);
