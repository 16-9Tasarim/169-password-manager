// Firestore emulator check of the v1.2.45 beta-request rules (accessRequests + accessMeta daily cap).
import { createRequire } from "node:module";
const require = createRequire((process.env.PM_ROOT || process.cwd()) + "/package.json");
const { initializeApp } = require("firebase/app");
const { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, serverTimestamp, writeBatch, updateDoc, increment } = require("firebase/firestore");

const app = initializeApp({ projectId: "demo-pm169", apiKey: "x" });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8085);

let pass = 0, fail = 0;
async function expect(name, ok, fn) {
  try { await fn(); if (ok) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL (allowed)", name); } }
  catch (e) { if (!ok && String(e.code || e).includes("permission")) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, e.code || e.message); } }
}
const day = String(Math.floor(Date.now() / 86400000));
const req = (email, extra = {}) => ({ email, name: "Ayşe", note: "merhaba", platform: "web", createdAt: serverTimestamp(), ...extra });

async function apply(email, data = req(email)) {
  const b = writeBatch(db);
  b.set(doc(db, "accessRequests", email), data);
  b.set(doc(db, "accessMeta", day), { count: increment(1), last: email }, { merge: true });
  await b.commit();
}
await expect("first request without sign-in", true, () => apply("ayse@hotmail.com"));
await expect("second request, same address", false, () => apply("ayse@hotmail.com"));
await expect("request without counter", false, () => setDoc(doc(db, "accessRequests", "b@outlook.com"), req("b@outlook.com")));
await expect("counter bump alone (no request)", false, () => setDoc(doc(db, "accessMeta", day), { count: 2, last: "zz@x.com" }));
await expect("counter reset", false, () => setDoc(doc(db, "accessMeta", day), { count: 1, last: "ayse@hotmail.com" }));
await expect("counter jump +5 with request", false, async () => {
  const b = writeBatch(db); b.set(doc(db, "accessRequests", "c@x.com"), req("c@x.com")); b.set(doc(db, "accessMeta", day), { count: 6, last: "c@x.com" }); await b.commit();
});
await expect("other day id", false, async () => {
  const b = writeBatch(db); b.set(doc(db, "accessRequests", "d@x.com"), req("d@x.com")); b.set(doc(db, "accessMeta", String(Number(day) + 1)), { count: 1, last: "d@x.com" }); await b.commit();
});
await expect("upper-case address", false, () => apply("Big@X.com", req("Big@X.com")));
await expect("extra field", false, () => apply("e@x.com", req("e@x.com", { role: "admin" })));
await expect("name too short", false, () => apply("f@x.com", req("f@x.com", { name: "A" })));
await expect("note too long", false, () => apply("g@x.com", req("g@x.com", { note: "x".repeat(301) })));
await expect("read someone's request", false, () => getDoc(doc(db, "accessRequests", "ayse@hotmail.com")));
await expect("read counter (names last applicant)", false, () => getDoc(doc(db, "accessMeta", day)));
await expect("edit a request", false, () => updateDoc(doc(db, "accessRequests", "ayse@hotmail.com"), { note: "x" }));
let okN = 1; for (let i = 2; i <= 30; i++) { await apply(`u${i}@x.com`); okN++; } console.log("accepted", okN);
await expect("request #30 accepted", true, async () => {});
await expect("request #31 of the day", false, () => apply("u31@x.com"));
console.log(`RESULT ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
