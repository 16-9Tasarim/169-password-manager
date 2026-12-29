// v1.2.8 checks: dependency security, office-vault conflict guard, wider list, Ekip-style rows, light theme.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isStaleEdit, tsIso } from "../src/ekip/conflict";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed += 1;
    console.log(`  [PASS] ${passed}. ${name}`);
  });
}

async function main() {
  await check("Vulnerable runtime deps patched (postcss / grpc pinned; Capacitor CLI is a dev tool)", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.equal(pkg.overrides?.postcss, "^8.5.35");
    assert.equal(pkg.overrides?.["@grpc/grpc-js"], "^1.14.7");
    assert.ok(!pkg.dependencies["@capacitor/cli"] && pkg.devDependencies["@capacitor/cli"]);
  });

  await check("Office vault: stale edits are refused instead of overwriting a colleague's save", async () => {
    const src = read("src/ekip/bridge.ts");
    const t1 = "2026-12-20T10:00:00.000Z";
    const t2 = "2026-12-20T10:05:00.000Z";
    assert.equal(isStaleEdit(t1, t2), true, "server newer → conflict");
    assert.equal(isStaleEdit(t2, t2), false, "same → ok");
    assert.equal(isStaleEdit(null, t2), false, "unknown load time → do not block");
    assert.equal(tsIso({ toMillis: () => Date.parse(t1) }), t1);
    assert.equal(tsIso({ seconds: Date.parse(t2) / 1000 }), t2);
    assert.equal(tsIso(null), null);
    assert.ok(src.includes('throw new Error("ekip_conflict")') && src.includes('throw new Error("ekip_gone")'));
    assert.ok(src.includes("updatedAt: tsIso(data.updatedAt)"), "load time is remembered");
    const i18n = read("src/i18n.ts");
    assert.ok(i18n.includes('"err.ekip_conflict"') && i18n.includes('"err.ekip_gone"'));
    assert.ok(/void v\.saveItem\(editor\.email, next, editor\.item\)\.then\([\s\S]{0,120}?\}\)\.catch\(/.test(read("src/ui/App.tsx")), "editor shows save errors");
  });

  await check("Wider list on desktop; chips wrap (no cut chips / scrollbar); detail placeholder present", () => {
    const css = read("app/globals.css");
    assert.ok(css.includes("--list: clamp(380px, 36vw, 560px)"));
    assert.ok(/@media \(min-width: 901px\) \{ \.cat-chipbar \{ flex-wrap: wrap;/.test(css));
    assert.ok(read("src/ui/App.tsx").includes('v.t("detail.pick")'));
  });

  await check("Ekip-style rows: viewers + last updated by for office records; one-click multi-category", () => {
    const app = read("src/ui/App.tsx");
    for (const id of ["row-viewers", "row-last-by", "item-category-pill", "row-cat-pop", "<RowMeta item={item} />"]) assert.ok(app.includes(id), id);
    assert.ok(app.includes("chipKeysOf(item, allCats).some((k) => inGroup(k, chip))"), "a record shows under every one of its categories (and their parent group)");
    assert.ok(app.includes("setEkipItemCats(ownerId, item.id, names.slice(0, 8))"), "Ekip limit of 8 per record");
    assert.ok(read("src/ekip/bridge.ts").includes("export async function setEkipItemCats"));
    assert.ok(app.includes('onClick={(e) => e.stopPropagation()}'), "row meta clicks don't open the detail");
  });

  await check("Light theme polish + no purple in v1.2.8 styles", () => {
    const css = read("app/globals.css");
    assert.ok(css.includes('html[data-theme="light"] .mark { background: linear-gradient(180deg, #ecfdf5, #d1fae5)'));
    assert.ok(css.includes(".sidebar .navbtn { white-space: nowrap; }"));
    const block = css.slice(css.indexOf("v1.2.8 — Ekip-style row meta"), css.indexOf("v1.2.7 — office vault"));
    assert.ok(!/(#8b5cf6|#7c3aed|#a855f7|#6366f1|violet|purple|indigo)/i.test(block));
    const avatarTones = read("src/ui/App.tsx").match(/AVATAR_TONES = \[([^\]]+)\]/)?.[1] || "";
    assert.ok(!/(#8b5cf6|#7c3aed|#a855f7|#6366f1)/i.test(avatarTones), "avatar colors are brand colors");
  });

  console.log(`\nAll ${passed}/5 v1.2.8 tests passed!`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
