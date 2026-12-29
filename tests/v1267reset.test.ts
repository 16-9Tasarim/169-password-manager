// v1.2.67: the master password stays accepted. The sign-in password and the vault key are two locks; these checks run
// firebaseVault.ts against stand-ins for Firebase (nothing leaves this computer) and look at the unlock paths.
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { clearResetProgress, readResetProgress, saveResetProgress } from "../src/client/resetProgress";

if (!(mock as { module?: unknown }).module) {
  const run = spawnSync(process.execPath, ["--experimental-test-module-mocks", "--import", "tsx", "tests/v1267reset.test.ts"], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
const require = createRequire(pathToFileURL("tests/v1267reset.test.ts"));
function standIn(name: string, namedExports: Record<string, unknown>) {
  mock.module(name, { namedExports });
  if (require(name).__standIn) return;
  mock.module(pathToFileURL(require.resolve(name)).href, { namedExports });
  assert.ok(require(name).__standIn, `${name} must be the stand-in, not the real one`);
}
const OLD = "old-verifier-1234567", TEMP = "temp-from-mail-page-1", NEW = "new-verifier-1234567", MAIL = "a@b.co";
let n = 0;
async function ok(name: string, fn: () => void | Promise<void>) { await fn(); n++; console.log(`  [PASS] ${n}. ${name}`); }
const fail = (code: string) => Object.assign(new Error(code), { code });

async function main() {
  let password = OLD, signedInAt = 0, pendingAt = 0, writes = 0;
  const user = { uid: "u1", email: MAIL, emailVerified: true, providerData: [{ providerId: "password" }], reload: async () => undefined,
    get metadata() { return { lastSignInTime: new Date(signedInAt).toUTCString() }; } };
  const auth = { currentUser: user, authStateReady: async () => undefined };
  const realAuth = await import("firebase/auth"), realStore = await import("firebase/firestore");
  standIn("firebase/auth", { ...realAuth, __standIn: true, getAuth: () => auth, setPersistence: async () => undefined, signOut: async () => undefined,
    signInWithEmailAndPassword: async (_a: unknown, _e: string, p: string) => { if (p !== password) throw fail("auth/invalid-credential"); signedInAt = Date.now(); return { user }; },
    // like Firebase: only within 5 minutes of a sign-in
    updatePassword: async (_u: unknown, p: string) => { if (Date.now() - signedInAt > 5 * 60_000) throw fail("auth/requires-recent-login"); password = p; } });
  standIn("firebase/firestore", { ...realStore, __standIn: true, getFirestore: () => ({}), initializeFirestore: () => ({}),
    doc: (_d: unknown, ...path: string[]) => path.join("/"),
    getDoc: async (path: string) => path.endsWith("resetRequest")
      ? { exists: () => pendingAt > 0, data: () => ({ atTs: { toMillis: () => pendingAt } }) }
      : { exists: () => true, data: () => ({ encPriv: { iv: "i", ct: "c" }, kdfSalt: "s" }) },
    setDoc: async () => { writes++; } });
  const fv = await import("../src/lib/firebaseVault");
  const code = (error: unknown) => (error as { code?: string }).code;

  await ok("the new password replaces the temporary one at once, while the mail check is fresh", async () => {
    password = TEMP;
    await fv.openVaultResetWithLinkPassword(MAIL, TEMP);
    await fv.setResetLoginPassword(MAIL, NEW);
    assert.equal(password, NEW);
  });
  await ok("after the 1-hour wait the reset finishes: no second change of the sign-in password is needed", async () => {
    signedInAt = Date.now() - 61 * 60_000;
    await fv.applyEmailMasterReset(MAIL, NEW, { iv: "i2", ct: "c2" });
    assert.equal(password, NEW);
    assert.ok(writes >= 2, "profile and the 24 h undo copy are written");
  });
  await ok("another password after the wait asks for the mail check again and writes nothing", async () => {
    signedInAt = Date.now() - 61 * 60_000;
    const before = writes;
    await assert.rejects(fv.applyEmailMasterReset(MAIL, "other-verifier-12345", { iv: "i", ct: "c" }), (e) => code(e) === "reset_verify_again");
    assert.equal(writes, before);
    assert.equal(password, NEW);
  });
  await ok("an abandoned reset is repaired when the old master password opens the vault", async () => {
    password = TEMP; signedInAt = Date.now(); pendingAt = 0;
    await fv.syncVaultLogin(MAIL, OLD);
    assert.equal(password, OLD);
  });
  await ok("a waiting reset is never overwritten, and an old session is left alone", async () => {
    password = NEW; signedInAt = Date.now(); pendingAt = Date.now() - 60_000;
    await fv.syncVaultLogin(MAIL, OLD);
    assert.equal(password, NEW);
    password = TEMP; pendingAt = 0; signedInAt = Date.now() - 60 * 60_000;
    await fv.syncVaultLogin(MAIL, OLD);
    assert.equal(password, TEMP);
  });
  await ok("progress note: step and time only, lapses by itself", () => {
    const rows = new Map<string, string>();
    const store = { getItem: (k: string) => rows.get(k) ?? null, setItem: (k: string, v: string) => void rows.set(k, v), removeItem: (k: string) => void rows.delete(k) };
    saveResetProgress("A@b.co", { stage: "waiting", at: 1000, waitUntil: 5000 }, store);
    assert.equal(readResetProgress(MAIL, 2000, store)?.waitUntil, 5000);
    assert.equal(readResetProgress(MAIL, 1000 + 26 * 3600_000, store), null);
    saveResetProgress(MAIL, { stage: "waiting", at: Date.now(), waitUntil: Date.now() }, store);
    clearResetProgress(MAIL, "mail", store);
    assert.ok(readResetProgress(MAIL, Date.now(), store), "opening with the old password keeps a waiting reset");
    clearResetProgress(MAIL, undefined, store);
    assert.equal(rows.size, 0);
  });
  await ok("unlock asks the server before it trusts the copy in memory; a typed password never leaves the device as text", () => {
    const st = fs.readFileSync("src/ui/state.tsx", "utf8");
    const unlock = st.slice(st.indexOf("async function unlockPassword"), st.indexOf("async function unlockPinFn"));
    assert.ok(unlock.indexOf('api<{ user: PublicUser }>("me"') < unlock.indexOf("openVaultKey(user, password"));
    assert.ok(/isConnectivityCode\([^\n]+\) user = account\.user;/.test(unlock));
    const open = st.slice(st.indexOf("async function openVaultKey"), st.indexOf("function keepLoginInStep"));
    assert.ok(open.includes("vaultLoginAccepts(user.email, next.auth)") && !/vaultLoginAccepts\([^)]*password/.test(open));
    assert.ok(open.indexOf("resetGate(") < open.indexOf("completeReset("), "the 1-hour wait still comes first");
  });
  console.log(`v1267reset: ${n} passed`);
  process.exit(0);
}
main().catch((error) => { console.error(error); process.exit(1); });
