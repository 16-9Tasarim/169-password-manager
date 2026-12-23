// Phone apps: Google sign-in uses the phone's own sheet; web and desktop are untouched.
import assert from "node:assert/strict";
import fs from "node:fs";
import { isPhoneApp } from "../src/native/googleSignIn";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) { await fn(); passed++; console.log(`  [PASS] ${name}`); }
const read = (p: string) => fs.readFileSync(p, "utf8");

async function main() {
  await check("1. Only a real Capacitor phone app counts as a phone app", () => {
    const g = globalThis as unknown as { window?: unknown };
    assert.equal(isPhoneApp(), false, "no window");
    g.window = {}; assert.equal(isPhoneApp(), false, "web / desktop");
    g.window = { Capacitor: { isNativePlatform: () => false } }; assert.equal(isPhoneApp(), false, "Capacitor on the web");
    g.window = { Capacitor: { isNativePlatform: () => true } }; assert.equal(isPhoneApp(), true);
    delete g.window;
  });
  await check("2. Vault sign-in takes the phone path before any popup; the popup stays for the web", () => {
    const src = read("src/lib/firebaseVault.ts");
    const body = src.slice(src.indexOf("export async function signInVaultGoogle"));
    assert.ok(body.indexOf("isPhoneApp()") > 0 && body.indexOf("isPhoneApp()") < body.indexOf("signInWithPopup"));
  });
  await check("3. Ekip Merkezi on the phone: Google in the phone's browser on localhost, never a popup inside the app", () => {
    const body = read("src/ekip/bridge.ts").split("export async function signInEkip(")[1];
    assert.ok(body.indexOf("phoneEkipGoogleIdToken") > 0 && body.indexOf("phoneEkipGoogleIdToken") < body.indexOf("startEkipGoogleSignIn"));
    const java = read("android/app/src/main/java/com/onaltiyadokuz/passwordmanager/EkipGooglePlugin.java"), swift = read("ios/App/App/AppDelegate.swift");
    assert.ok(java.includes("{ 127, 0, 0, 1 }") && swift.includes('host: "127.0.0.1"'), "reachable from this phone only");
    assert.ok(java.includes("attempt.origin.equals(origin)") && java.includes("MessageDigest.isEqual(state") && swift.includes('head["x-state"] == attempt.state') && swift.includes('head["origin"] == attempt.origin'), "one-time state and origin");
    assert.ok(read("src/ui/state.tsx").includes("settings.lockOnSleep && !phoneEkipGoogleOpen()"), "vault stays open while the browser is in front");
    assert.ok(!read("mobile/ekip-auth.ts").includes("location.search"), "state never travels in the address sent to a server");
  });
  await check("4. Client ids belong to the vault project only", () => {
    const ids = read("src/native/googleSignIn.ts").match(/[A-Za-z0-9_-]+\.apps\.googleusercontent\.com/g) || [];
    assert.equal(ids.length, 2);
    for (const id of ids) assert.ok(id.startsWith("YOUR_OAUTH_CLIENT_ID") || /^\d+-/.test(id));
  });
  await check("5. iPhone app declares its scene (iOS 27 SDK stops the app at launch without it)", () => {
    const plist = read("ios/App/App/Info.plist"), swift = read("ios/App/App/AppDelegate.swift");
    assert.match(plist, /<key>UIApplicationSceneManifest<\/key>/);
    const name = plist.match(/<key>UISceneDelegateClassName<\/key>\s*<string>([^<]+)<\/string>/)?.[1];
    assert.ok(name && swift.includes(`@objc(${name})`), "scene delegate class exists");
    assert.ok(swift.includes("window.rootViewController = AppViewController()"), "keeps the in-app Google plugin");
  });
  await check("6. Phones never load Google's popup part (it blocks every sign-in there)", () => {
    for (const file of ["src/lib/firebaseVault.ts", "src/ekip/bridge.ts"]) assert.ok(!read(file).includes("getAuth("), file);
    const helper = read("src/native/phoneAuth.ts");
    assert.ok(helper.indexOf("!isPhoneApp()") < helper.indexOf("initializeAuth(app"));
    assert.ok(!helper.includes("popupRedirectResolver"));
  });
  await check("7. The phone page itself never scrolls or zooms", () => {
    const css = read("app/globals.css");
    assert.ok(/<html lang="tr" class="phone">/.test(read("mobile/index.html")));
    assert.ok(read("capacitor.config.ts").includes('contentInset: "never"'));
    assert.ok(css.includes("html.phone body { position: fixed;"));
    assert.ok(/html\.phone body \{[^}]*min-height: 0; transform: translateZ\(0\)/.test(css), "keyboard can shorten the page");
    assert.ok(read("mobile/main.tsx").includes("keyboardDidShow"));
    assert.ok(css.includes("font-size: max(16px, 1em) !important"));
  });
  console.log(`v1236mobile: ${passed} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
