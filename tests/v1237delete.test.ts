import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";

// Module stand-ins need a Node flag: start once more with it.
if (!(mock as { module?: unknown }).module) {
  const run = spawnSync(process.execPath, ["--experimental-test-module-mocks", "--import", "tsx", "tests/v1237delete.test.ts"], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}

// The app code reaches Firebase through require(), this file through import(); the package has a separate file for each.
// Node 22 only replaces the import() one, so the real Firebase would answer the app. Replace both.
const require = createRequire(pathToFileURL("tests/v1237delete.test.ts"));
function standIn(name: string, namedExports: Record<string, unknown>) {
  mock.module(name, { namedExports });
  if (require(name).__standIn) return;
  mock.module(pathToFileURL(require.resolve(name)).href, { namedExports });
  assert.ok(require(name).__standIn, `${name} must be the stand-in, not the real one`);
}

async function main() {
// Deleting an account, run against stand-ins for Firebase (nothing leaves this computer).
const gone: string[] = [];
let userDeleted = 0, passwordTries = 0;
const user = { uid: "u1", email: "a@b.co", providerData: [{ providerId: "google.com" }], metadata: { lastSignInTime: "" } } as Record<string, any>;
const auth = { currentUser: user, authStateReady: async () => undefined };
const realAuth = await import("firebase/auth"), realStore = await import("firebase/firestore");
standIn("firebase/auth", { ...realAuth, __standIn: true, getAuth: () => auth, setPersistence: async () => undefined,
  signInWithEmailAndPassword: async (_a: unknown, _e: string, p: string) => { passwordTries++; if (p !== "right-verifier-123456") throw new Error("x"); return { user }; },
  deleteUser: async () => { userDeleted++; } });
standIn("firebase/firestore", { ...realStore, __standIn: true, getFirestore: () => ({}), initializeFirestore: () => ({}),
  doc: (_d: unknown, ...path: string[]) => path.join("/"), collection: (_d: unknown, ...path: string[]) => path.join("/"),
  getDoc: async () => ({ exists: () => true, data: () => ({}) }),
  getDocs: async (path: string) => ({ docs: [1, 2].map((n) => ({ ref: `${path}/${n}` })) }),
  query: (path: string) => path, where: () => null,
  deleteDoc: async (path: string) => { gone.push(path); } });
const { firebaseApi } = await import("../src/lib/firebaseVault");
const wipe = (authVerifier: string) => firebaseApi("account", { method: "DELETE", token: "a@b.co", body: { authVerifier } });
const code = (error: unknown) => (error as { code?: string }).code;

user.metadata.lastSignInTime = new Date(Date.now() - 3600_000).toUTCString();
await assert.rejects(wipe("right-verifier-123456"), (e) => code(e) === "reauth_google");
assert.equal(gone.length + userDeleted + passwordTries, 0, "nothing is touched before the Google confirmation");
console.log("  [PASS] 1. An old Google session must confirm with Google first");

user.metadata.lastSignInTime = new Date().toUTCString();
await wipe("right-verifier-123456");
for (const path of ["items/1", "items/2", "blobs/1", "devices/2", "events/1", "private/recovery"]) assert.ok(gone.includes(`users/a@b.co/${path}`), path);
assert.ok(gone.includes("publicKeys/a@b.co"));
const profile = gone.indexOf("users/a@b.co");
assert.ok(gone.indexOf("sharedItems/1") < profile && gone.lastIndexOf("users/a@b.co/items/2") < profile, "records go before the profile, so a broken attempt can be repeated");
assert.ok(gone.indexOf("users/a@b.co/audit/1") > profile && gone.indexOf("users/a@b.co/snapshots/2") > profile && gone.includes("vaultUsers/u1"));
assert.equal(userDeleted, 1);
console.log("  [PASS] 2. A fresh Google confirmation deletes every part of the vault and the sign-in");

gone.length = 0;
user.providerData = [{ providerId: "password" }]; user.metadata.lastSignInTime = new Date(Date.now() - 3600_000).toUTCString();
await assert.rejects(wipe("wrong-verifier-123456"), (e) => code(e) === "invalid_credentials");
assert.equal(gone.length, 0);
await wipe("right-verifier-123456");
assert.ok(gone.includes("users/a@b.co"));
console.log("  [PASS] 3. E-mail accounts still need their password");

const state = fs.readFileSync("src/ui/state.tsx", "utf8").split("async function deleteAccount(")[1];
assert.ok(state.indexOf("unwrapPrivate(") < state.indexOf('api("account"'), "master password is checked before anything else");
console.log("  [PASS] 4. The master password is checked first");
console.log("v1237delete: 4 passed");
process.exit(0);
}
main().catch((error) => { console.error(error); process.exit(1); });
