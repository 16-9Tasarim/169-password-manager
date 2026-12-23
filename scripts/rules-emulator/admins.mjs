// Firestore emulator check of v1.2.46 admin roles: owners make admins; promoted admins manage members only.
import { createRequire } from "node:module";
const require = createRequire((process.env.PM_ROOT || process.cwd()) + "/package.json");
const { initializeApp } = require("firebase/app");
const { getFirestore, connectFirestoreEmulator, doc, setDoc, getDocs, deleteDoc, collection, writeBatch, increment, serverTimestamp } = require("firebase/firestore");

let n = 0;
function as(email) {
  const app = initializeApp({ projectId: "demo-pm169", apiKey: "x" }, `u${n++}`);
  const db = getFirestore(app);
  if (email) connectFirestoreEmulator(db, "127.0.0.1", 8085, { mockUserToken: { sub: email.replace(/\W/g, ""), email, email_verified: true } });
  else connectFirestoreEmulator(db, "127.0.0.1", 8085);
  return db;
}
let pass = 0, fail = 0;
async function expect(name, ok, fn) {
  try { await fn(); if (ok) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL (allowed)", name); } }
  catch (e) { if (!ok && String(e.code || e).includes("permission")) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, e.code || e.message); } }
}
const entry = (email, role = "member", extra = {}) => ({ email, role, accountKind: "personal", disabled: false, office: false, ...extra });

const owner = as("owner@example.com");
const ali = as("ali@x.com");
const bob = as("bob@x.com");
const gul = as("member@example.com");
const anon = as(null);

await expect("owner adds ali (member)", true, () => setDoc(doc(owner, "allowlist", "ali@x.com"), entry("ali@x.com")));
await expect("owner adds bob (member)", true, () => setDoc(doc(owner, "allowlist", "bob@x.com"), entry("bob@x.com")));
{
  const b = writeBatch(anon); const day = String(Math.floor(Date.now() / 86400000));
  b.set(doc(anon, "accessRequests", "z@hotmail.com"), { email: "z@hotmail.com", name: "Zeynep", note: "", platform: "web", createdAt: serverTimestamp() });
  b.set(doc(anon, "accessMeta", day), { count: increment(1), last: "z@hotmail.com" }, { merge: true });
  await expect("public beta request", true, () => b.commit());
}
await expect("member ali cannot list beta requests", false, () => getDocs(collection(ali, "accessRequests")));
await expect("member ali cannot list members", false, () => getDocs(collection(ali, "allowlist")));
await expect("member ali cannot make himself admin", false, () => setDoc(doc(ali, "allowlist", "ali@x.com"), entry("ali@x.com", "admin")));
await expect("preseeded member member cannot list beta requests", false, () => getDocs(collection(gul, "accessRequests")));
await expect("owner makes ali admin", true, () => setDoc(doc(owner, "allowlist", "ali@x.com"), entry("ali@x.com", "admin")));
await expect("admin ali lists beta requests", true, () => getDocs(collection(ali, "accessRequests")));
await expect("admin ali lists members", true, () => getDocs(collection(ali, "allowlist")));
await expect("admin ali adds carl (member)", true, () => setDoc(doc(ali, "allowlist", "carl@x.com"), entry("carl@x.com")));
await expect("admin ali disables carl", true, () => setDoc(doc(ali, "allowlist", "carl@x.com"), entry("carl@x.com", "member", { disabled: true })));
await expect("admin ali removes carl", true, () => deleteDoc(doc(ali, "allowlist", "carl@x.com")));
await expect("admin ali cannot add an admin", false, () => setDoc(doc(ali, "allowlist", "dave@x.com"), entry("dave@x.com", "admin")));
await expect("admin ali cannot make bob admin", false, () => setDoc(doc(ali, "allowlist", "bob@x.com"), entry("bob@x.com", "admin")));
await expect("admin ali creates an invite", true, () => setDoc(doc(ali, "invites", "a".repeat(64)), { note: "x", createdBy: "ali@x.com", createdAt: serverTimestamp(), expiresAt: new Date(Date.now() + 86400000), used: false }));
await expect("owner makes bob admin", true, () => setDoc(doc(owner, "allowlist", "bob@x.com"), entry("bob@x.com", "admin")));
await expect("admin ali cannot demote admin bob", false, () => setDoc(doc(ali, "allowlist", "bob@x.com"), entry("bob@x.com")));
await expect("admin ali cannot disable admin bob", false, () => setDoc(doc(ali, "allowlist", "bob@x.com"), entry("bob@x.com", "admin", { disabled: true })));
await expect("admin ali cannot remove admin bob", false, () => deleteDoc(doc(ali, "allowlist", "bob@x.com")));
await expect("admin ali cannot touch the owner's entry", false, () => setDoc(doc(ali, "allowlist", "owner@example.com"), entry("owner@example.com")));
await expect("owner makes ali member again", true, () => setDoc(doc(owner, "allowlist", "ali@x.com"), entry("ali@x.com")));
await expect("ali (member again) cannot list beta requests", false, () => getDocs(collection(ali, "accessRequests")));
await expect("owner disables admin bob", true, () => setDoc(doc(owner, "allowlist", "bob@x.com"), entry("bob@x.com", "admin", { disabled: true })));
await expect("disabled admin bob cannot list members", false, () => getDocs(collection(bob, "allowlist")));
console.log(`RESULT ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
