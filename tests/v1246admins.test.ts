// v1.2.46: an owner can make a member an admin (and a member again). Only the three fixed owners change roles;
// a promoted admin manages members, invites and beta requests, never roles, other admins or the owners.
// The rules themselves are checked on the local emulator: scripts/rules-emulator/admins.mjs (25 checks).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }
const rules = readFileSync("firestore.rules", "utf8");
const vault = readFileSync("src/lib/firebaseVault.ts", "utf8");
const app = readFileSync("src/ui/App.tsx", "utf8");

check("1. rules: admin = owner or allowlist role admin; owners alone change roles and admin entries", () => {
  const fn = rules.slice(rules.indexOf("function allowlistAdmin"), rules.indexOf("function officeAdmin"));
  assert.ok(fn.includes("ownerAdmin() ||") && fn.includes('.data.role == "admin"') && fn.includes("allowlisted()"));
  const block = rules.slice(rules.indexOf("match /allowlist/{memberEmail}"), rules.indexOf("match /officeMembers"));
  assert.ok(block.includes('(ownerAdmin() || (request.resource.data.role == "member" && !isOwnerEmail(memberEmail)))'));
  assert.ok(block.includes('(ownerAdmin() || (request.resource.data.role == "member" && resource.data.role == "member" && !isOwnerEmail(memberEmail)))'));
  assert.ok(block.includes('allow delete: if allowlistAdmin() && (ownerAdmin() || (resource.data.role != "admin" && !isOwnerEmail(memberEmail)))'));
  assert.ok(block.includes('data.role == "member"'), "an invite code never makes an admin (inviteAllow)");
});

check("2. owner-only stays owner-only: admin-assisted recovery and the profile role", () => {
  assert.ok(rules.includes("allow create: if ownerAdmin() && validRecoveryTransfer("));
  assert.ok(rules.includes('request.resource.data.role == (ownerAdmin() ? "admin" : "member")'));
});

check("3. app: every admin API checks adminSession; role changes only by owners, owners never demoted", () => {
  assert.ok(!vault.includes('if (!isAllowlistAdmin(session.email)) throw new ApiError(403, "forbidden");'));
  assert.ok(vault.includes('if (body.role === "admin" && !isAllowlistAdmin(session.email)) throw new ApiError(403, "forbidden");'));
  assert.ok(vault.includes('if (isAllowlistAdmin(email) && (role !== "admin" || body.disabled === true)) throw new ApiError(403, "forbidden");'));
  assert.ok(vault.includes('if (user.role !== "admin" && (await adminSession(session))) user.role = "admin";'), "promoted admin sees Admin");
  assert.ok(vault.includes("canSetRoles: isAllowlistAdmin(session.email)"));
});

check("4. screen: «Yönetici yap» / «Üyeliğe al» only for owners; owners shown as fixed", () => {
  const list = app.slice(app.indexOf("export function AdminMembers"), app.indexOf("function TeamView"));
  assert.ok(list.includes('data-testid="member-make-admin"') && list.includes('data-testid="member-make-member"'));
  assert.ok(list.includes("canSetRoles && onRole &&") && list.includes('{canSetRoles && <option value="admin">'));
  assert.ok(list.includes('member.owner ?') && list.includes('t("admin.ownerFixed")'));
  assert.ok(list.includes('(canSetRoles || member.role !== "admin")'), "a promoted admin cannot disable or remove another admin");
});

console.log(`v1246admins: ${passed}/4 passed`);
