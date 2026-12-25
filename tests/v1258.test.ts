// v1.2.58: grouped saving (auto-categorize), office passwords while the office vault is locked, answer to Ekip Merkezi.
// The Firestore functions are replaced by a small in-memory server with a delay — run: tsx tests/v1258.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { planCaughtLogin } from "../src/client/caughtLogin";
import { isOfficeCopy, officeFingerprints } from "../src/client/officeGuard";
import { emptyEntry, type OpenItem } from "../src/client/types";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) { await fn(); passed += 1; console.log(`  [PASS] ${name}`); }

const FAKE = `
export const db = new Map(); export const stat = { trips: 0, commits: [], refuse: "", down: false, beforeCommit: null };
const wait = () => { stat.trips += 1; return new Promise((r) => setTimeout(r, 20)); };
const snap = (id, data) => ({ id, exists: () => data !== undefined, data: () => structuredClone(data) });
export const collection = (_db, ...p) => ({ path: p.join("/") });
export const doc = (a, ...p) => ({ path: a.path ? [a.path, ...p].join("/") : p.join("/") });
export const documentId = () => "__id"; export const where = (_f, _o, v) => v;
export const query = (c, ids) => ({ path: c.path, ids });
export const getDoc = async (r) => { await wait(); return snap(r.path.split("/").pop(), db.get(r.path)); };
export const getDocs = async (q) => { if (q.ids.length > 30) throw new Error("in > 30"); await wait(); return { docs: q.ids.filter((id) => db.has(q.path + "/" + id)).map((id) => snap(id, db.get(q.path + "/" + id))) }; };
export const setDoc = async (r, d) => { await wait(); if (r.path.endsWith("/" + stat.refuse)) throw Object.assign(new Error("x"), { code: "permission-denied" }); db.set(r.path, d); };
export const writeBatch = () => { const w = []; return { set: (r, d) => w.push([r, d]), commit: async () => { await wait(); if (stat.down) throw Object.assign(new Error("x"), { code: "unavailable" }); if (w.some(([r]) => r.path.endsWith("/" + stat.refuse))) throw Object.assign(new Error("x"), { code: "permission-denied" }); stat.commits.push(w.length); for (const [r, d] of w) db.set(r.path, d); } }; };
export const getFirestore = () => ({}); export const initializeFirestore = getFirestore;
const no = () => { throw new Error("not used"); };
export { no as addDoc, no as deleteDoc, no as updateDoc, no as onSnapshot, no as orderBy, no as limit, no as increment, no as serverTimestamp, no as persistentLocalCache, no as persistentMultipleTabManager, no as deleteField, no as runTransaction };
export const Timestamp = {};
`;

async function main() {
  const dir = mkdtempSync(path.join(process.cwd(), "node_modules", ".v1258-"));
  try {
    writeFileSync(path.join(dir, "fs.mjs"), FAKE);
    const auth = `export const user = { email: "a@example.com", uid: "u" }; const a = { currentUser: user, authStateReady: async () => {} }; export const getAuth = () => a; export const initializeAuth = getAuth; export const setPersistence = async () => {};`;
    const lib = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => read(path.join("src", f))).join("\n");
    const names = [...new Set([...lib.matchAll(/import \{([^}]*)\} from "firebase\/auth"/g)].flatMap((m) => m[1].split(",")).map((n) => n.trim().split(" as ")[0]).filter((n) => n && !n.startsWith("type ")))];
    const have = new Set(["getAuth", "initializeAuth", "setPersistence"]);
    writeFileSync(path.join(dir, "auth.mjs"), auth + names.filter((n) => !have.has(n)).map((n) => `export const ${n} = function () {};`).join(""));
    writeFileSync(path.join(dir, "app.mjs"), `export const getApps = () => []; export const initializeApp = () => ({}); export const getApp = initializeApp; export const deleteApp = () => {};`);
    const out = path.join(dir, "vault.mjs");
    await build({ entryPoints: ["src/lib/firebaseVault.ts"], bundle: true, format: "esm", platform: "browser", outfile: out, logLevel: "error", tsconfig: "tsconfig.json",
      plugins: [{ name: "fake", setup(b) { b.onResolve({ filter: /^firebase\/(firestore|auth|app)$/ }, (a) => ({ path: pathToFileURL(path.join(dir, a.path.endsWith("firestore") ? "fs.mjs" : a.path.endsWith("auth") ? "auth.mjs" : "app.mjs")).href, external: true })); } }] });
    const fake = await import(pathToFileURL(path.join(dir, "fs.mjs")).href);
    const { bulkPatchItems, patchChunks } = await import(pathToFileURL(out).href);
    const mail = "a@example.com";
    const at = (id: string) => `users/${mail}/items/${id}`;
    const seed = (n: number) => { fake.db.clear(); fake.db.set(`users/${mail}`, { email: mail, role: "member" }); for (let i = 0; i < n; i += 1) fake.db.set(at(`r${i}`), { iv: "iv", ct: "old", wraps: { [mail]: "w" }, acl: [{ email: mail, permission: "edit" }], revision: 3, createdAt: "2026-01-01", createdBy: mail, expiresOn: "2027-01-01", deletedAt: null, teamId: null }); Object.assign(fake.stat, { trips: 0, commits: [], refuse: "", down: false }); };
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, iv: "iv2", ct: `new${i}`, wraps: { [mail]: "w" }, baseRevision: 3 }));

    await check("1. 736 records: a few group writes, nothing else of the record changes, progress reaches the end", async () => {
      seed(736);
      const steps: number[] = [];
      const start = Date.now();
      assert.equal(await bulkPatchItems(mail, rows(736), (d: number) => steps.push(d)), 736);
      assert.deepEqual(fake.stat.commits, [200, 200, 200, 136]);
      assert.deepEqual(steps, [200, 400, 600, 736]);
      assert.ok(fake.stat.trips < 40, `trips ${fake.stat.trips}`);
      const row = fake.db.get(at("r735"));
      assert.ok(row.ct === "new735" && row.revision === 4 && row.expiresOn === "2027-01-01" && row.createdAt === "2026-01-01" && row.acl.length === 1);
      console.log(`      ${fake.stat.trips} server calls, ${Date.now() - start} ms at 20 ms each`);
    });
    await check("2. A record changed or removed on another device is left alone and not counted", async () => {
      seed(5);
      fake.db.get(at("r1")).revision = 4; fake.db.get(at("r1")).ct = "colleague"; fake.db.delete(at("r2"));
      assert.equal(await bulkPatchItems(mail, rows(5)), 3);
      assert.equal(fake.db.get(at("r1")).ct, "colleague");
      assert.ok(!fake.db.has(at("r2")));
    });
    await check("3. One refused record does not hold back the others; a lost connection stops with an error", async () => {
      seed(5); fake.stat.refuse = "r3";
      assert.equal(await bulkPatchItems(mail, rows(5)), 4);
      assert.equal(fake.db.get(at("r3")).ct, "old");
      seed(5); fake.stat.down = true;
      await assert.rejects(bulkPatchItems(mail, rows(5)));
      assert.equal(fake.db.get(at("r0")).ct, "old");
    });
    await check("4. Large records (pictures in notes) are split by size", () => {
      const big = Array.from({ length: 30 }, () => ({ ct: "x".repeat(300_000) }));
      const parts = patchChunks(big) as { ct: string }[][];
      assert.ok(parts.length > 2 && parts.flat().length === 30 && parts.every((p) => p.reduce((n, r) => n + r.ct.length, 0) <= 4_000_000));
      assert.deepEqual(patchChunks([]), []);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }

  const st = read("src/ui/state.tsx");
  await check("5. The three bulk tools share the grouped save; the live watcher waits meanwhile", () => {
    assert.equal(st.split("return patchMany(account, targets").length - 1, 3);
    assert.ok(st.includes("if (bulkSaving.current) return;") && st.includes("bulkSaving.current -= 1;"));
  });
  await check("6. An office login is recognised while the office vault is locked; other new logins are not held", async () => {
    const data = emptyEntry("web"); data.name = "Banka"; data.url = "https://banka.com.tr"; data.logins[0].user = "ofis"; data.logins[0].pass = "eski";
    const fp = new Set(await officeFingerprints([data]));
    const accounts = [{ accountId: "ben", source: "local", locked: false, items: [] as OpenItem[] }, { accountId: "ekip:ben", source: "ekip", locked: true, items: [] as OpenItem[] }];
    const office = planCaughtLogin(accounts, { host: "banka.com.tr", user: "Ofis", pass: "yeni" });
    const own = planCaughtLogin(accounts, { host: "baska.com", user: "Ofis", pass: "yeni" });
    assert.ok(office.kind === "create" && await isOfficeCopy(office.data, fp));
    assert.ok(own.kind === "create" && !(await isOfficeCopy(own.data, fp)));
    assert.ok(st.includes('new CustomEvent("pm169:unlock", { detail: office.accountId })') && read("src/ui/App.tsx").includes('window.addEventListener("pm169:unlock", ask)'));
    assert.ok(st.indexOf("officeHeld.current.set(key, caught)") < st.indexOf("await saveItem(plan.accountId, plan.data, plan.kind"));
  });
  await check("7. Only Ekip Merkezi's two addresses get «installed / open», and nothing more", () => {
    const c = read("extensions/chromium/content.js");
    const part = c.slice(c.indexOf("const EKIP_APP"), c.indexOf("void tellEkip();\n  }\n"));
    assert.ok(part.includes('["https://your-team-firebase-project.web.app", "https://your-team-firebase-project.firebaseapp.com"].includes(location.origin)') && part.includes("event.source !== window"));
    assert.ok(!/entries|email|pass|user/i.test(part.slice(part.indexOf("window.postMessage"), part.indexOf("location.origin);"))));
    for (const t of ["firefox", "safari"]) for (const f of ["content.js", "background.js", "vault.js"]) assert.equal(read(`extensions/${t}/${f}`), read(`extensions/chromium/${f}`), `${t}/${f}`);
  });
  console.log(`v1258: ${passed} passed`);
}
void main().catch((e) => { console.error(e); process.exit(1); });
