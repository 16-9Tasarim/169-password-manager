// v1.2.45: «Davet kodum yok — beta için başvur». Anyone leaves name + e-mail (any provider) + a note, without
// signing in; an admin approves by creating a one-time invite code for that address. Nothing opens before that.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanAccessRequest } from "../src/client/inviteCode";

let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }
const rules = readFileSync("firestore.rules", "utf8");
const vault = readFileSync("src/lib/firebaseVault.ts", "utf8");
const wizard = readFileSync("src/ui/FirstRunWizard.tsx", "utf8");
const app = readFileSync("src/ui/App.tsx", "utf8");

check("1. request text is trimmed and capped (name 60, note 300, no control characters)", () => {
  const c = cleanAccessRequest({ name: "  Ayşe\u0007  Yılmaz ".padEnd(90, "x"), note: "a\nb".repeat(200) });
  assert.ok(c.name.startsWith("Ayşe Yılmaz") && c.name.length === 60);
  assert.ok(c.note.length === 300 && !/[\u0000-\u001f]/.test(c.note));
});

check("2. rules: anyone, once per address (create only), checked shape; only admins list and delete", () => {
  const block = rules.slice(rules.indexOf("match /accessRequests/{reqEmail}"), rules.indexOf("match /allowlist/{memberEmail}"));
  assert.match(block, /allow create: if validAccessRequest\(request\.resource\.data, reqEmail\)\n\s+&& \(accessCounted\(reqEmail\)/);
  assert.ok(block.includes("signedIn() && verifiedEmail() && !preseeded() && email() == reqEmail"), "old 1.2.45 phone builds (Google step) still work");
  const meta = rules.slice(rules.indexOf("match /accessMeta/{day}"), rules.indexOf("match /accessRequests/{reqEmail}"));
  assert.ok(meta.includes("request.resource.data.count <= 30") && meta.includes("request.resource.data.count == resource.data.count + 1"), "daily cap, +1 only");
  assert.ok(!/allow (delete|list)/.test(meta));
  assert.match(meta, /allow get: if allowlistAdmin\(\);/, "counter (with the last address) is admins only");
  assert.match(vault, /const ACCESS_DAILY_MAX = 30;/);
  assert.match(block, /allow list: if allowlistAdmin\(\);/);
  assert.match(block, /allow delete: if allowlistAdmin\(\);/);
  assert.ok(!/allow (update|write)/.test(block), "no edits after sending");
  const valid = rules.slice(rules.indexOf("function validAccessRequest"), rules.indexOf("match /accessRequests"));
  assert.match(valid, /hasOnly\(\["email", "name", "note", "platform", "createdAt"\]\)/);
  assert.match(valid, /reqEmail\.matches\('\^\[a-z0-9\._%\+-\]\+@/);
  assert.match(valid, /data\.name\.size\(\) >= 2 && data\.name\.size\(\) <= 60/);
  assert.match(valid, /data\.note\.size\(\) <= 300/);
  assert.match(valid, /data\.createdAt == request\.time/);
  const noRead = rules.slice(rules.indexOf("match /accessRequests/{reqEmail}"), rules.indexOf("allow list", rules.indexOf("match /accessRequests/{reqEmail}")));
  assert.ok(!noRead.includes("allow get: if true"), "nobody reads someone else's request");
});

check("3. sending needs no sign-in; a second request for the same address = «already being reviewed»", () => {
  const fn = vault.slice(vault.indexOf("export async function submitAccessRequest"), vault.indexOf("function accessPlatform"));
  assert.ok(!fn.includes("signIn") && fn.includes('batch.set(doc(db, "accessRequests", email)') && fn.includes("{ count: increment(1), last: email }, { merge: true }"));
  assert.ok(!fn.includes("getDoc(") && !fn.includes("tx.get("), "the form never reads the counter (it names the last applicant)");
  assert.ok(fn.includes('permission-denied') && fn.includes('"access_refused"') && fn.includes('"access_requested"'));
  const ni = vault.slice(vault.indexOf("async function notInvited"), vault.indexOf("export async function submitAccessRequest"));
  assert.ok(ni.includes("await signOut(session.auth)") && ni.includes("sessions.delete(session.email)"), "a non-invited Google user is signed out again");
  assert.equal((vault.match(/throw await notInvited\(session\)/g) || []).length, 2);
});

check("4. approving = a one-time invite code for that person, then the request leaves the list", () => {
  const fn = vault.slice(vault.indexOf('if (key === "POST access-requests")'), vault.indexOf('if (key === "DELETE invites")'));
  assert.ok(fn.includes("await adminSession(session)") && fn.includes('deleteDoc(doc(session.db, "accessRequests", email))'));
  assert.ok(!fn.includes('"allowlist"'), "approval itself adds nobody: the invite code does, after e-mail verification");
  const card = app.slice(app.indexOf("function AccessRequestsCard"), app.indexOf("function InviteCodesCard"));
  assert.ok(card.includes("code = generateInviteCode();") && card.includes('await api("invites", { token, body: { code,'));
  assert.ok(card.indexOf('api("invites"') < card.indexOf('api("access-requests", { token, body: { email: row.email, approve } })'), "code first, so a failure keeps the request");
  assert.ok(card.includes('data-testid="access-code"') && card.includes("inviteMessage(row.code, en)"));
  assert.ok(card.includes('data-testid="access-unverified"'), "admin sees that nobody verified the address");
});

check("5. form: name + any e-mail + note, no Google step, light per-device brake", () => {
  assert.ok(wizard.includes('data-testid="apply-email"') && wizard.includes('data-testid="apply-send-btn"'));
  assert.ok(!wizard.includes("apply-google-btn") && !wizard.includes("setPendingAccessRequest"));
  assert.ok(wizard.includes('"pm169.applySent"') && wizard.includes("tries.length >= 5 || sent.length >= 3") && wizard.includes("30_000 - (Date.now() - Math.max(...tries))"));
  assert.ok(wizard.includes('if (mine.includes(mail)) { setApplied("access_pending"); return; }'), "same address again never reaches the server");
  assert.ok(app.includes("<AccessRequestsCard token={account.token} />"));
  assert.ok(readFileSync("app/privacy/page.tsx", "utf8").includes("Beta için başvurduysanız"), "privacy page says what is kept");
});
check("6. a used invite code leaves the admin list by itself (the person is a member already)", () => {
  const card = app.slice(app.indexOf("function InviteCodesCard"), app.indexOf("function AdminView"));
  assert.ok(card.includes("setRows(data.invites.filter((r) => !r.used))"));
  assert.ok(card.includes('for (const r of used) void api("invites", { method: "DELETE", token, body: { id: r.id } })'));
  assert.ok(app.indexOf("<AccessRequestsCard token={account.token} />") < app.indexOf("<InviteCodesCard token={account.token} />"), "beta requests sit just above the codes");
});

console.log(`v1245access: ${passed}/6 passed`);
