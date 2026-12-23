import assert from "node:assert/strict";
import fs from "node:fs";
import { buildDashboard, liveKeys, mergeScan, passUnits, scannedRows, scanTargets } from "../src/client/dashboard";
import { emptyEntry, type OpenItem } from "../src/client/types";
import { scopeAccounts } from "../src/ui/accountScope";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  [PASS] ${name}`); };

function record(id: string, logins: { id: string; user: string; pass: string }[]): OpenItem {
  const data = emptyEntry("web");
  data.name = id;
  data.logins = logins.map((l) => ({ ...data.logins[0], ...l, neverExpires: true, history: [] }));
  return { id, ownerEmail: "a@b.c", data, revision: 1, deletedAt: null, acl: [], via: [] } as unknown as OpenItem;
}

const insta = record("insta", [
  { id: "l1", user: "ali.yilmaz", pass: "Strong-Unique-Pass-9137!x" },
  { id: "l2", user: "studyouser", pass: "Studio_Pass1" },
  { id: "l3", user: "member2", pass: "Studio_Pass1" },
]);

check("1. Every login of a record is a separate password; the first keeps the record id", () => {
  const units = passUnits(insta);
  assert.equal(units.length, 3);
  assert.equal(units[0].key, "insta");
  assert.equal(units[1].key, "insta~l2");
  assert.deepEqual(units.map((u) => u.user), ["ali.yilmaz", "studyouser", "member2"]);
});

check("2. A breach in the 2nd login is reported on that login (user + loginId), not on the whole record", () => {
  const { units, passwords } = scanTargets([insta]);
  assert.equal(passwords.length, 3);
  const counts = new Map([["Strong-Unique-Pass-9137!x", 0], ["Studio_Pass1", 12]]);
  const merged = mergeScan(undefined, scannedRows(units, counts), liveKeys([insta]), true);
  const results = Object.fromEntries(Object.entries(merged.state.results).map(([k, r]) => [k, r.count]));
  const dash = buildDashboard([insta], results);
  assert.equal(dash.breached.length, 2);
  assert.deepEqual(dash.breached.map((r) => r.user).sort(), ["member2", "studyouser"]);
  assert.ok(dash.breached.every((r) => r.loginId && r.extra === 2));
  assert.ok(!dash.breached.some((r) => r.user === "ali.yilmaz"), "the clean first login is not blamed");
  assert.equal(dash.total, 3);
});

check("3. Screens show only the picked account; an empty pick shows every open account", () => {
  const acc = (id: string, locked = false) => ({ accountId: id, locked, items: [], user: { email: id } }) as never;
  const all = [acc("kisisel"), acc("ekip:ofis"), acc("kilitli", true)];
  assert.deepEqual(scopeAccounts(all, "ekip:ofis").map((a: { accountId: string }) => a.accountId), ["ekip:ofis"]);
  assert.deepEqual(scopeAccounts(all, "").map((a: { accountId: string }) => a.accountId), ["kisisel", "ekip:ofis"]);
  assert.deepEqual(scopeAccounts(all, "kilitli"), []);
});

check("4. Wiring: dashboard per account, editor frames the problem login, every view uses the scope", () => {
  const sd = fs.readFileSync("src/ui/SecurityDashboard.tsx", "utf8");
  assert.ok(sd.includes("scopeAccounts(v.accounts, v.active)") && sd.includes('data-testid="sec-accounts"') && sd.includes("focus: { loginId"));
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes('data-testid="login-focus-note"') && app.includes("focusOn(row, index + 1)") && app.includes("<ScopeBar />"));
  for (const f of ["DocumentsView", "NotesView", "CalendarView"]) assert.ok(fs.readFileSync(`src/ui/${f}.tsx`, "utf8").includes("scopeAccounts(v.accounts, v.active)"), f);
});

console.log(`v1.2.22 checks: ${passed}/4 passed`);
