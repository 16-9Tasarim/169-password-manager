// v1.2.58: the extension's save panel picks the vault that keeps the site and lets the user choose another.
// run: tsx tests/v1258vault.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { planCaughtLogin, suggestedVault } from "../src/client/caughtLogin";
import { emptyEntry, type OpenItem } from "../src/client/types";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

function item(id: string, url: string, user: string, pass: string): OpenItem {
  const data = emptyEntry("web");
  data.name = url; data.url = url;
  data.logins[0].user = user; data.logins[0].pass = pass;
  return { id, data } as unknown as OpenItem;
}
const personal = { accountId: "me", source: "firebase", locked: false, items: [item("p1", "https://github.com", "ali", "x")] };
const office = { accountId: "ekip:office", source: "ekip", locked: false, items: [item("o1", "https://panel.hosting.com", "studyo", "y")] };

check("new login on an office site goes to the office vault", () => {
  const plan = planCaughtLogin([personal, office], { host: "panel.hosting.com", user: "new-user", pass: "z" });
  assert.equal(plan.kind, "create");
  assert.equal(plan.kind === "create" && plan.accountId, "ekip:office");
});

check("an unknown site goes to the personal vault", () => {
  const plan = planCaughtLogin([office, personal], { host: "example.org", user: "a", pass: "b" });
  assert.equal(plan.kind === "create" && plan.accountId, "me");
  assert.equal(suggestedVault([office, personal], "example.org")?.accountId, "me");
});

check("the vault picked in the panel wins", () => {
  const plan = planCaughtLogin([personal, office], { host: "panel.hosting.com", user: "new-user", pass: "z", into: "me" });
  assert.equal(plan.kind === "create" && plan.accountId, "me");
  const back = planCaughtLogin([personal, office], { host: "example.org", user: "a", pass: "b", into: "ekip:office" });
  assert.equal(back.kind === "create" && back.accountId, "ekip:office");
});

check("an existing login is still updated where it is, whatever the pick", () => {
  const plan = planCaughtLogin([personal, office], { host: "github.com", user: "ali", pass: "new", into: "ekip:office" });
  assert.equal(plan.kind, "update");
  assert.equal(plan.kind === "update" && plan.accountId, "me");
});

check("bridge passes vault names and the pick, never records", () => {
  const main = read("desktop/main.cjs");
  assert.match(main, /bridgeVaults = next\.unlocked && Array\.isArray\(next\.vaults\)/);
  assert.match(main, /entries: matched, vaults: bridgeVaults, suggest/);
  assert.match(main, /account: bridgeVaults\.some\(\(v\) => v\.id === String\(body\.account/);
  assert.match(main, /function lockAll\(\) \{\s*bridgeEntries = \[\];\s*bridgeVaults = \[\];/);
  const state = read("src/ui/state.tsx");
  assert.match(state, /into: payload\.account \|\| undefined/);
  assert.match(state, /if \(plan\.kind === "create" && picked\?\.locked\)/);
  for (const dir of ["chromium", "firefox", "safari"]) {
    const content = read(`extensions/${dir}/content.js`);
    assert.match(content, /vaultPick = document\.createElement\("select"\)/, dir);
    assert.match(content, /account: vaultPick && vaultChosen \? vaultPick\.value : ""/, dir);
    assert.match(read(`extensions/${dir}/background.js`), /account: message\.account \|\| ""/, dir);
    // Firefox keeps the AMO-signed version until the new one is signed there.
    if (dir !== "firefox") assert.match(read(`extensions/${dir}/manifest.json`), /"version": "1\.2\.(58|60|61)"/, dir);
  }
});

console.log(`v1.2.58 vault pick: ${passed}/5 passed`);
