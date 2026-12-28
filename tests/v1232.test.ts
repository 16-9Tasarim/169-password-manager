// v1.2.32: Ekip employees get personal vaults; office records stay with the admin + office accounts only.
import assert from "node:assert/strict";
import fs from "node:fs";
import { ekipEmployeeHasVault, isOfficeCopy, mayKeepOfficeRecords, officeFingerprints, planOfficeCleanup } from "../src/client/officeGuard";
import { emptyEntry, type EntryData } from "../src/client/types";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

function web(name: string, url: string, user: string, pass = "x"): EntryData {
  const e = emptyEntry("web");
  e.name = name;
  e.url = url;
  e.logins[0] = { ...e.logins[0], user, pass };
  return e;
}

async function main() {
  await check("1. Who may keep office records: Ekip admin, office accounts, 169 admins — not employees", () => {
    for (const ok of ["owner@example.com", "office1@example.com", "office2@example.com"]) assert.ok(mayKeepOfficeRecords(ok), ok);
    for (const no of ["calisan@example.test", "member@example.com"]) assert.ok(!mayKeepOfficeRecords(no), no);
  });

  await check("2. Ekip employee vault rule mirrors Ekip Merkezi (left/archived no, remote only when granted)", () => {
    assert.ok(ekipEmployeeHasVault({ email: "a@x.test", workType: "tam" }));
    assert.ok(ekipEmployeeHasVault({ email: "a@x.test", workType: "stajyer" }));
    assert.ok(!ekipEmployeeHasVault({ email: "a@x.test", workType: "stajyer", vaultAccess: false }));
    assert.ok(!ekipEmployeeHasVault({ email: "a@x.test", workType: "uzaktan" }));
    assert.ok(ekipEmployeeHasVault({ email: "a@x.test", workType: "uzaktan", vaultAccess: true }));
    assert.ok(!ekipEmployeeHasVault({ email: "a@x.test", leftDate: "2026-12-01" }));
    assert.ok(!ekipEmployeeHasVault({ email: "a@x.test", archived: true }));
  });

  await check("3. An office login copied to a personal vault is recognised by site + user name (only hashes kept)", async () => {
    const office = [web("Ofis Gmail", "https://mail.google.com", "ofis@studyo.test"), web("Hosting", "panel.example.test", "admin169")];
    const fp = new Set(await officeFingerprints(office));
    assert.ok([...fp].every((h) => /^[0-9a-f]{32}$/.test(h)) && ![...fp].some((h) => h.includes("ofis")), "only hashes");
    assert.ok(await isOfficeCopy(web("gmail kopya", "www.mail.google.com/u/0", "OFIS@studyo.test", "farkli"), fp), "same site+user, other password");
    assert.ok(!(await isOfficeCopy(web("Kişisel Gmail", "https://mail.google.com", "benim@kisisel.test"), fp)), "own account on the same site");
    assert.ok(!(await isOfficeCopy(web("Hosting", "baska.example.test", "admin169"), fp)), "same user, other site");
    assert.ok(!(await isOfficeCopy(web("x", "", ""), fp)));
  });

  await check("4. Wiring: save/copy refused, copies deleted, leaving drops the link, staff join the allowlist", () => {
    const st = fs.readFileSync("src/ui/state.tsx", "utf8");
    assert.ok(/async function saveItem[\s\S]{0,1200}await refuseOfficeCopy\(account, draft\)/.test(st), "saveItem guarded");
    assert.ok(/await refuseOfficeCopy\(dest, item\.data\)/.test(st), "copy/move guarded");
    assert.ok(/bulkDeleteItems\(account\.user\.email, copies\.map/.test(st), "copies permanently deleted");
    assert.ok(/if \(!mayKeepOfficeRecords\(user\.email\)\) void guardPersonalVault/.test(st), "scan after each personal unlock");
    assert.ok(/ekipAccessRevoked\(error\)\) await dropEkipAccess/.test(st), "permission-denied drops the Ekip link");
    assert.ok(/clearEkipRemember\(ekipId\)/.test(st) && /method: "DELETE", token: owner\.token/.test(st), "device key + cloud key removed");
    assert.ok(/filter\(ekipEmployeeHasVault\)/.test(st) && /accountKind: "personal"/.test(st), "staff added as personal members");
    const fv = fs.readFileSync("src/lib/firebaseVault.ts", "utf8");
    assert.ok(/if \(method === "DELETE"\) \{\s*await deleteDoc\(ref\)/.test(fv), "blob delete");
  });

  await check("5. v1.2.33: a mixed record loses only the office login; own logins, notes and fields stay", async () => {
    const fp = new Set(await officeFingerprints([web("Ofis Gmail", "https://mail.google.com", "ofis@studyo.test")]));
    const mixed = web("Gmail", "https://mail.google.com", "benim@kisisel.test", "p1");
    mixed.note = "kendi notum";
    mixed.logins.push({ ...mixed.logins[0], user: "ofis@studyo.test", pass: "p2" });
    const plan = await planOfficeCleanup(mixed, fp);
    assert.ok(typeof plan === "object", "strip, not delete");
    if (typeof plan === "object") {
      assert.deepEqual(plan.strip.logins.map((l) => l.user), ["benim@kisisel.test"]);
      assert.equal(plan.strip.note, "kendi notum");
    }
    assert.equal(await planOfficeCleanup(web("Ofis", "mail.google.com", "ofis@studyo.test"), fp), "delete");
    assert.equal(await planOfficeCleanup(web("Kişisel", "mail.google.com", "benim@kisisel.test"), fp), "keep");
    const withEmpty = web("Ofis", "mail.google.com", "ofis@studyo.test");
    withEmpty.logins.push({ ...withEmpty.logins[0], user: "", pass: "" });
    assert.equal(await planOfficeCleanup(withEmpty, fp), "delete", "an empty extra login is not the employee's own");
    const totpOnly = web("Ofis", "mail.google.com", "ofis@studyo.test");
    totpOnly.logins.push({ ...totpOnly.logins[0], user: "", pass: "", totp: "JBSWY3DPEHPK3PXP" });
    const kept = await planOfficeCleanup(totpOnly, fp);
    assert.ok(typeof kept === "object" && kept.strip.logins.length === 1 && kept.strip.logins[0].totp === "JBSWY3DPEHPK3PXP", "a TOTP-only own login is kept");
  });

  await check("6. v1.2.33: office fingerprints are replaced (not merged) by each Ekip load; an empty read never wipes them", () => {
    const og = fs.readFileSync("src/client/officeGuard.ts", "utf8");
    assert.ok(/if \(!hashes\.length\) return;\s*try \{ localStorage\.setItem\(FP_KEY, JSON\.stringify\(\[\.\.\.new Set\(hashes\)\]/.test(og));
    assert.ok(!/\.\.\.readOfficeFp\(\)\]/.test(og), "no merge with the old list");
    const st = fs.readFileSync("src/ui/state.tsx", "utf8");
    assert.ok(/planOfficeCleanup\(item\.data, fp\)/.test(st) && /plan === "delete"\) copies\.push/.test(st), "guard uses per-login plan");
  });

  await check("7. v1.2.34: the Chrome Web Store copy may talk to the app (native host allows both IDs, registered at start)", () => {
    const ex = fs.readFileSync("desktop/extensions.cjs", "utf8");
    assert.ok(/CHROME_STORE_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"/.test(ex));
    assert.ok(/allowed_origins: CHROMIUM_IDS\.map/.test(ex) && /CHROMIUM_IDS = \[CHROME_ID, CHROME_STORE_ID, EDGE_STORE_ID\]/.test(ex) && /EDGE_STORE_ID = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"/.test(ex));
    const main = fs.readFileSync("desktop/main.cjs", "utf8");
    assert.ok(/startLocalBridge\(\);\s*registerChromiumHosts\(\);/.test(main));
  });

  await check("8. v1.2.34: Mac update ships as a zip (Hosting refuses .dmg) under macArm64Zip with its own version", () => {
    const up = fs.readFileSync("desktop/updater.cjs", "utf8");
    assert.ok(/manifest\?\.macArm64Zip \|\| manifest\?\.macArm64/.test(up), "new key first");
    assert.ok(/function packageVersion/.test(up) && /entry\?\.version \|\| manifest\?\.version/.test(up), "own version");
    assert.ok(/\/usr\/bin\/ditto", \["-x", "-k"/.test(up) && /extractMacDmg\(zip, installerPath\(\)\)/.test(up), "zip -> dmg");
    assert.ok(/hash !== String\(entry\.sha256\)\.toLowerCase\(\)/.test(up), "sha256 still checked");
    assert.ok(/MAC_TEAM_ID = "YOURTEAMID"/.test(up) && /verifyMacDmg\(extractMacDmg/.test(up) && /"--verify", "--strict"/.test(up), "Apple signature + team checked");
    const mac = fs.readFileSync("desktop/mac.cjs", "utf8");
    assert.ok(/CHROME_STORE_ID/.test(mac) && /Array\.isArray\(manifest\.allowed_origins\)/.test(mac), "connected Macs get the store ID");
    const main = fs.readFileSync("desktop/main.cjs", "utf8");
    assert.ok((main.match(/newer\(packageVersion\(manifest\), app\.getVersion\(\)\)/g) || []).length === 2, "both checks use the package version");
    const meta = fs.readFileSync("scripts/write-update-meta.mjs", "utf8");
    assert.ok(/manifest\.macArm64Zip = \{/.test(meta) && !/manifest\.macArm64 = /.test(meta), "never publishes the old .dmg key");
    assert.ok(/releases\\\/download/.test(meta) && !/mac-arm64\.zip"\), bytes\)/.test(meta), "Mac package from GitHub Releases, nothing on Hosting");
    assert.ok(/desktopVersion \|\| remoteVersion/.test(fs.readFileSync("src/ui/App.tsx", "utf8")), "banner shows the Mac version");
  });

  console.log(`v1.2.32-34 checks: ${passed}/8 passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
