// v1.2.56: plain-language security settings; no «Güçlü şifrelemeye geç» offer and no admin-recovery row.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const card = readFileSync(new URL("../src/ui/CryptoV2SecurityCard.tsx", import.meta.url), "utf8");
assert.ok(!card.includes('data-testid="admin-recovery-fingerprint"'), "admin recovery row removed");
assert.ok(card.includes('{v2Done && <div className="set-row"'), "upgrade row only for accounts that already have a Secret Key");
assert.ok(/role="switch"[\s\S]{0,80}data-testid="email-recovery-toggle"/.test(card), "e-mail reset is a real switch");
assert.ok(card.includes("disabled={v2Done || emailRecoveryOn === null"), "no e-mail reset with a Secret Key");
assert.ok(card.includes("{!desktop && v2Done && ("), "Secret Key memory row only when there is a Secret Key");
console.log("v1.2.56 settings: 5/5 passed");

// Extensions installed from the app folder are refreshed at start-up and their state is shown.
{
  const ext = readFileSync(new URL("../desktop/extensions.cjs", import.meta.url), "utf8");
  const main = readFileSync(new URL("../desktop/main.cjs", import.meta.url), "utf8");
  const view = readFileSync(new URL("../src/ui/ExtensionsView.tsx", import.meta.url), "utf8");
  assert.ok(ext.includes("function refreshInstalledExtensions") && ext.includes("fs.renameSync(staged, dest)"));
  assert.ok(main.includes("refreshInstalledExtensions();"));
  assert.ok(view.includes("ext-outdated-") && view.includes("ext-refreshed-"));
  console.log("v1.2.56 extension refresh: ok");
}

// v1.2.57: signed update list; browser-tab copies locked to the browser session.
{
  const upd = readFileSync(new URL("../desktop/updater.cjs", import.meta.url), "utf8");
  const meta = readFileSync(new URL("../scripts/write-update-meta.mjs", import.meta.url), "utf8");
  const idb = readFileSync(new URL("../src/client/idb.ts", import.meta.url), "utf8");
  assert.ok(upd.includes('if (manifest?.signed !== true) return false;') && upd.includes('if (manifest?.signed !== true) throw new Error("update_signature")'));
  assert.ok(meta.includes('"latest.json.sig"') && meta.includes("PM169_ALLOW_UNSIGNED") && !meta.includes("BEGIN PRIVATE KEY"));
  assert.ok(idb.includes("webSession: Boolean(wsKey)") && idb.includes("row.webSession ? await webSessionKey(false)"));
  assert.ok(idb.includes("bioKey: external || sealedKey ? \"\" : raw"), "browser Hello key not stored in clear");
  console.log("v1.2.57 signed updates + browser session lock: ok");
}
