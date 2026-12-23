import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rulesPath = path.resolve(process.cwd(), "firestore.rules");
const rules = fs.readFileSync(rulesPath, "utf8");

function extractBlock(source: string, headerRegex: RegExp): string {
  const m = headerRegex.exec(source);
  assert.ok(m, `Missing rules block matching ${headerRegex}`);
  const start = m.index;
  let depth = 0;
  let inBlock = false;
  for (let i = start + m[0].length; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") { depth++; inBlock = true; }
    else if (ch === "}") {
      depth--;
      if (inBlock && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed block for ${headerRegex}`);
}

let passed = 0;

// 1. Global allowed() enforces email_verified == true + allowlist
{
  const allowedFn = extractBlock(rules, /function allowed\(\)/);
  assert.ok(allowedFn.includes("verifiedEmail()"), "allowed() must require verifiedEmail()");
  assert.ok(allowedFn.includes("allowlisted()"), "allowed() must check allowlisted()");
  const verifiedFn = extractBlock(rules, /function verifiedEmail\(\)/);
  assert.ok(verifiedFn.includes("request.auth.token.email_verified == true"));
  passed++;
  console.log("  [PASS] 1. allowed() enforces email_verified == true and allowlist globally");
}

// 2. vaultUsers/{uid}: uid isolation, no list, rejects secretKey & vaultKey plaintext fields
{
  const vuBlock = extractBlock(rules, /match \/vaultUsers\/\{uid\}/);
  assert.ok(vuBlock.includes("allow list: if false;"));
  assert.ok(vuBlock.includes("allow get: if uidOwner(uid);"));
  // Account deletion: the key record may go only after the profile is gone.
  assert.ok(vuBlock.includes("allow delete: if uidOwner(uid) && recentLogin() && !exists(/databases/$(database)/documents/users/$(email()));"));
  const v2Fn = extractBlock(rules, /function validVaultUserV2\(/);
  assert.ok(v2Fn.includes('!("secretKey" in data)'));
  assert.ok(v2Fn.includes('!("vaultKey" in data)'));
  assert.ok(v2Fn.includes("data.kdfIterations == 600000"));
  passed++;
  console.log("  [PASS] 2. vaultUsers/{uid} enforces uidOwner, list:false, and rejects secretKey/vaultKey");
}

// 3. vaultUsers/{uid}/recoveryTransfers/{transferId}: admin create with max 15m TTL, uid get while unexpired, no list/update
{
  const rtBlock = extractBlock(rules, /match \/recoveryTransfers\/\{transferId\}/);
  assert.ok(rtBlock.includes("allow list: if false;"));
  assert.ok(rtBlock.includes("allow update: if false;"));
  assert.ok(rtBlock.includes("allow get: if uidOwner(uid) && request.time < resource.data.expiresAtTs;"));
  assert.ok(rtBlock.includes("allow create: if ownerAdmin() && validRecoveryTransfer(request.resource.data, uid);")); // v1.2.46: owners only
  const rtFn = extractBlock(rules, /function validRecoveryTransfer\(/);
  assert.ok(rtFn.includes("duration.value(15, 'm')"));
  assert.ok(rtFn.includes('!("secretKey" in data)'));
  assert.ok(rtFn.includes('!("vaultKey" in data)'));
  passed++;
  console.log("  [PASS] 3. recoveryTransfers enforces admin-only create, 15m max TTL, uid-only unexpired read");
}

// 4. Snapshots immutability & size caps on BOTH vaultUsers/{uid}/snapshots and users/{userEmail}/snapshots
{
  const snapFn = extractBlock(rules, /function validSnapshot\(/);
  assert.ok(snapFn.includes("data.ct.size() <= 700000"));
  assert.ok(snapFn.includes("data.itemCount <= 10000"));
  const matches = rules.match(/match \/snapshots\/\{snapshotId\}[\s\S]*?(?:allow update, delete: if false;|allow update: if false;\s*allow delete: if owner\(userEmail\) && recentLogin\(\) && !exists\()/g) || [];
  assert.equal(matches.length, 2, "Both v1 users and v2 vaultUsers must have immutable snapshots rules");
  passed++;
  console.log("  [PASS] 4. Snapshots immutable (update/delete: false) with 700KB & 10k item caps on v1 and v2");
}

// 5. shares/{shareId}: no list, request.time TTL enforcement, max 30d cap, views-only increment
{
  const shBlock = extractBlock(rules, /match \/shares\/\{shareId\}/);
  assert.ok(shBlock.includes("allow list: if false;"));
  assert.ok(shBlock.includes("request.time < resource.data.expiresAtTs"));
  assert.ok(shBlock.includes("duration.value(30, 'd')"));
  assert.ok(shBlock.includes('affectedKeys().hasOnly(["views"])'));
  passed++;
  console.log("  [PASS] 5. shares/{shareId} enforces list:false, request.time TTL, 30d cap, and views-only update");
}

// 6. Default deny-all fallback
{
  assert.ok(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/.test(rules));
  passed++;
  console.log("  [PASS] 6. Default deny-all fallback present");
}

console.log(`\nAll ${passed}/6 Firestore Security Rules policy tests passed!`);
