// Firestore emulator check of the v1.2.55 e-mail reset wait: the key copy opens only 1–25 h after a server-stamped
// request, any device may cancel, and «Geri al» keeps an untouchable copy of the old wrapping for 24 h.
import { createRequire } from "node:module";
const require = createRequire((process.env.PM_ROOT || process.cwd()) + "/package.json");
const { initializeApp } = require("firebase/app");
const { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, deleteDoc, serverTimestamp, Timestamp } = require("firebase/firestore");

let n = 0;
function as(email) {
  const app = initializeApp({ projectId: "demo-pm169", apiKey: "x" }, `r${n++}`);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 8085, { mockUserToken: { sub: email.replace(/\W/g, ""), email, email_verified: true } });
  return db;
}
let pass = 0, fail = 0;
async function expect(name, ok, fn) {
  try { await fn(); if (ok) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL (allowed)", name); } }
  catch (e) { if (!ok && String(e.code || e).includes("permission")) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, e.code || e.message); } }
}
const BASE = "http://127.0.0.1:8085/v1/projects/demo-pm169/databases/(default)/documents";
async function adminSet(path, fields) {
  const res = await fetch(`${BASE}/${path}`, { method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`admin ${res.status} ${await res.text()}`);
}
const box = (iv, ct) => ({ mapValue: { fields: { iv: { stringValue: iv }, ct: { stringValue: ct } } } });
const me = "owner@example.com";
const db = as(me);
const other = as("member@example.com");
const P = (name) => doc(db, "users", me, "private", name);
const backdate = (hours) => adminSet(`users/${me}/private/resetRequest`, { atTs: { timestampValue: new Date(Date.now() - hours * 3600_000).toISOString() }, device: { stringValue: "x" }, deviceId: { stringValue: "d1" } });

await adminSet(`users/${me}`, { email: { stringValue: me }, encPriv: box("oldiv-0123456789", "oldct-0123456789"), kdfSalt: { stringValue: "salt-abc" } });
const rec = { encPrivForEmailRecovery: { iv: "iv-0123456789", ct: "ct-0123456789" }, recoveryKeyB64: "k".repeat(44), updatedAt: new Date().toISOString() };

await expect("owner writes the key copy", true, () => setDoc(P("recovery"), rec));
await expect("owner writes the on/off flag", true, () => setDoc(P("recoveryMeta"), { on: true, updatedAt: "2026-12-24T00:00:00Z" }));
await expect("owner reads the flag", true, () => getDoc(P("recoveryMeta")));
await expect("read key copy without a request", false, () => getDoc(P("recovery")));
await expect("request with a back-dated client time", false, () => setDoc(P("resetRequest"), { atTs: Timestamp.fromMillis(Date.now() - 2 * 3600_000), device: "x", deviceId: "d1" }));
await expect("request with extra field", false, () => setDoc(P("resetRequest"), { atTs: serverTimestamp(), device: "x", deviceId: "d1", ok: true }));
await expect("request stamped by the server", true, () => setDoc(P("resetRequest"), { atTs: serverTimestamp(), device: "x", deviceId: "d1" }));
await expect("other devices read the request", true, () => getDoc(P("resetRequest")));
await expect("read key copy right after the request", false, () => getDoc(P("recovery")));
await expect("old-wrapping copy before 1 hour", false, () => setDoc(P("prevMaster"), { encPriv: { iv: "oldiv-0123456789", ct: "oldct-0123456789" }, kdfSalt: "salt-abc", atTs: serverTimestamp() }));
await backdate(2);
await expect("read key copy after 1 hour", true, () => getDoc(P("recovery")));
await expect("another user reads the key copy", false, () => getDoc(doc(other, "users", me, "private", "recovery")));
await expect("old-wrapping copy that is not the profile", false, () => setDoc(P("prevMaster"), { encPriv: { iv: "fakeiv-012345678", ct: "fakect-012345678" }, kdfSalt: "salt-abc", atTs: serverTimestamp() }));
await expect("old-wrapping copy of the profile", true, () => setDoc(P("prevMaster"), { encPriv: { iv: "oldiv-0123456789", ct: "oldct-0123456789" }, kdfSalt: "salt-abc", atTs: serverTimestamp() }));
await expect("overwrite the old-wrapping copy", false, () => setDoc(P("prevMaster"), { encPriv: { iv: "oldiv-0123456789", ct: "oldct-0123456789" }, kdfSalt: "salt-abc", atTs: serverTimestamp() }));
await expect("delete the old-wrapping copy", false, () => deleteDoc(P("prevMaster")));
await expect("owner reads the old-wrapping copy", true, () => getDoc(P("prevMaster")));
await backdate(26);
await expect("read key copy 26 hours after the request", false, () => getDoc(P("recovery")));
await backdate(2);
await expect("cancel = delete the request", true, () => deleteDoc(P("resetRequest")));
await expect("read key copy after a cancel", false, () => getDoc(P("recovery")));
await expect("turn off = delete the key copy", true, () => deleteDoc(P("recovery")));
console.log(`RESULT ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
