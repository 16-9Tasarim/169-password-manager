// v1.2.37: Face ID / Touch ID in the iPhone app — run: tsx tests/v1237phonebio.test.ts
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const keychain = new Map<string, string>();
let answer: "yes" | "cancel" = "yes";
const rejected = (code: string) => Promise.reject(Object.assign(new Error(code), { code: undefined }));
const native: Record<string, (o: { key: string; secret: string }) => Promise<unknown>> = {
  status: async () => ({ available: true }),
  save: (o) => (answer === "cancel" ? rejected("biometric_cancelled") : (keychain.set(o.key, o.secret), Promise.resolve())),
  read: (o) => (answer === "cancel" ? rejected("biometric_cancelled") : keychain.has(o.key) ? Promise.resolve({ secret: keychain.get(o.key) }) : rejected("biometric_unenrolled")),
  remove: async (o) => { keychain.delete(o.key); },
};
const g = globalThis as unknown as Record<string, unknown>;
const cap = {
  isNativePlatform: () => true,
  // The app's own bridge defines this before the page loads.
  getPlatform: () => (g.androidBridge ? "android" : "ios"),
  PluginHeaders: [{ name: "PM169Biometry", methods: Object.keys(native).map((name) => ({ name, rtype: "promise" })) }],
  nativePromise: (_plugin: string, method: string, options: { key: string; secret: string }) => native[method](options),
};
g.window = g;
g.Capacitor = cap;
g.webkit = { messageHandlers: { bridge: {} } };

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) { await fn(); passed += 1; console.log(`  [PASS] ${name}`); }

async function main() {
  const bio = await import("../src/native/phoneBio");
  const idb = await import("../src/client/idb");
  const email = "biri@example.com";
  const secret = Buffer.from(new Uint8Array(32).fill(7)).toString("base64");

  await check("1. Enrol, then open the vault wrap with the Keychain secret", async () => {
    assert.equal(await bio.phoneBioAvailable(), true);
    await bio.phoneBioSave(email, secret, "r");
    await idb.saveBioWrap(email, "kasa", "jeton", secret);
    assert.deepEqual(await idb.unlockBioWrap(email, await bio.phoneBioRead(email, "r")), { vaultRaw: "kasa", token: "jeton" });
  });
  await check("2. The secret is not written to the app's own storage", async () => {
    const row = await idb.idbGet<{ bioKey?: string }>("remember", email);
    assert.equal(row?.bioKey, "");
    assert.ok(!JSON.stringify(row).includes(secret));
  });
  await check("3. A cancelled Face ID gives no secret", async () => {
    answer = "cancel";
    await assert.rejects(bio.phoneBioRead(email, "r"), /biometric_cancelled/);
    answer = "yes";
  });
  await check("4. Removing the account also removes the Keychain secret", async () => {
    await idb.wipeAccount(email);
    assert.equal(keychain.size, 0);
    await assert.rejects(bio.phoneBioRead(email, "r"), /biometric_unenrolled/);
  });
  await check("5. Android uses the same path; the web does not", async () => {
    g.androidBridge = {};
    assert.equal(bio.phoneKind(), "android");
    assert.equal(bio.hasPhoneBio(), true);
    delete g.androidBridge;
    g.Capacitor = undefined;
    assert.equal(bio.hasPhoneBio(), false);
  });
  await check("6. iOS side: biometric-only, this device only, permission text present", () => {
    const swift = read("ios/App/App/AppDelegate.swift");
    assert.ok(swift.includes("registerPluginInstance(BiometryPlugin())"));
    assert.ok(swift.includes("kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet"));
    assert.ok(read("ios/App/App/Info.plist").includes("NSFaceIDUsageDescription"));
    const state = read("src/ui/state.tsx");
    assert.equal(state.split("if (hasPhoneBio())").length - 1, 3);
  });
  await check("7. Android side: fingerprint-bound key, replaced when fingerprints change, own boxes hidden from autofill", () => {
    const base = "android/app/src/main/java/com/onaltiyadokuz/passwordmanager/";
    const java = read(`${base}BiometryPlugin.java`);
    assert.ok(java.includes(".setUserAuthenticationRequired(true)") && java.includes(".setInvalidatedByBiometricEnrollment(true)"));
    assert.ok(java.includes("BIOMETRIC_STRONG") && !java.includes("BIOMETRIC_WEAK") && !java.includes("DEVICE_CREDENTIAL)"));
    const main = read(`${base}MainActivity.java`);
    assert.ok(main.includes("registerPlugin(BiometryPlugin.class)") && main.includes("registerPlugin(AutofillPlugin.class)"));
    assert.ok(main.includes("IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS"));
  });
  console.log(`v1237phonebio: ${passed} passed`);
}
main().catch((error) => { console.error(error); process.exit(1); });
