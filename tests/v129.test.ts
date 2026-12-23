// v1.2.9 checks: Ekip vault setup from 169 PM, auto wrap completion, admin "add office to all".
import assert from "node:assert/strict";
import fs from "node:fs";
import { setupKeys, unlockWithPkcs8, newEntryKey, wrapFor, unwrapEntryKey, pwOk } from "../src/ekip/vaultCrypto";

const read = (p: string) => fs.readFileSync(p, "utf8");
let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) { await fn(); passed += 1; console.log(`  [PASS] ${passed}. ${name}`); }

async function main() {
  await check("Setup keys are Ekip-compatible: vault password and recovery code both open the private key", async () => {
    const keys = await setupKeys("ofis2026", 1000);
    const a = await unlockWithPkcs8(keys.encPriv, "ofis2026");
    const entryKey = await newEntryKey();
    const wrapped = await wrapFor(entryKey, keys.publicKey);
    const back = await unwrapEntryKey(wrapped, a.key);
    assert.ok(back);
    const code = keys.code.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(.{5})(?=.)/g, "$1-");
    await unlockWithPkcs8(keys.recPriv, code);
    await assert.rejects(unlockWithPkcs8(keys.encPriv, "yanlis123"));
    assert.equal(pwOk("abc12"), false); assert.equal(pwOk("ofis2026"), true);
  });

  await check("Bridge writes only sealed key + public key, refuses existing vaults, admin-only office bulk add", () => {
    const src = read("src/ekip/bridge.ts");
    assert.ok(src.includes('setDoc(doc(db, "userKeys", email, "private", "key"), { encPriv: keys.encPriv, recPriv: keys.recPriv'));
    assert.ok(src.includes('setDoc(doc(db, "userKeys", email), { publicKey: keys.publicKey'));
    assert.ok(src.includes('throw new Error("ekip_exists")') && src.includes('throw new Error("ekip_pw_weak")'));
    assert.ok(src.includes('if (!session.isAdmin) throw new Error("ekip_admin_only")'));
    assert.ok(!/privateKey:\s*keys|pkcs8.*setDoc/.test(src), "plain private key never written");
  });

  await check("New office keys trigger re-read so missing wraps are completed automatically", () => {
    const src = read("src/ekip/bridge.ts");
    assert.ok(src.includes('onSnapshot(collection(session.db, "userKeys"), () => onChange()'));
    assert.ok(src.includes("missingWraps({ allowed: data.allowed || [], wraps: data.wraps || {} }, session.pubs)"));
  });

  await check("UI: setup form instead of error, one-time recovery code, office banner for admin", () => {
    const app = read("src/ui/App.tsx");
    for (const id of ["ekip-setup-pw", "ekip-setup-btn", "ekip-recovery-code", "ekip-code-done", "ekip-office-banner", "ekip-office-add-all", "<EkipOfficeBanner />"]) assert.ok(app.includes(id), id);
    const css = read("app/globals.css");
    const block = css.slice(css.indexOf("v1.2.9 — Ekip vault setup"), css.indexOf("v1.2.8 — Ekip-style row meta"));
    assert.ok(!/(#8b5cf6|#7c3aed|#a855f7|#6366f1|violet|purple|indigo)/i.test(block));
  });

  await check("Account card menu (lock / remove from device), categories near the top, Ekip category counts by name", () => {
    const app = read("src/ui/App.tsx");
    for (const id of ["account-menu", "account-more", "account-remove", "account-remove-confirm", "VAULT_NAV.slice(0, 2)", "...ekipNames].some((n) => n && inGroup(n, catName))", "!v.active ? v.accounts : v.accounts.filter"]) assert.ok(app.includes(id), id);
    assert.ok(read("src/ui/CategorySidebar.tsx").includes("itemCatNames(item, cats)"));
    assert.ok(app.includes("catPool.filter(") && app.includes("for (const item of catPool)"), "v1.2.10: chips in Favoriler open the whole category");
  });

  console.log(`\nAll ${passed}/5 v1.2.9 tests passed!`);
}
main().catch((e) => { console.error(e); process.exit(1); });