import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  [PASS] ${name}`); };

check("1. Extension menu: «Hesabı düzenle…» opens the app on that record (?edit=<itemId>, id checked)", () => {
  for (const dir of ["chromium", "firefox", "safari"]) {
    const content = fs.readFileSync(`extensions/${dir}/content.js`, "utf8");
    assert.ok(content.includes('type: "openApp", editItem: login.itemId'), `${dir} content.js has the edit button`);
    const bg = fs.readFileSync(`extensions/${dir}/background.js`, "utf8");
    assert.ok(bg.includes('u.searchParams.set("edit", edit)'), `${dir} background.js builds ?edit=`);
    assert.ok(bg.includes("/^[\\w-]{1,128}$/.test(message.editItem)"), `${dir} background.js validates the id`);
  }
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes("function EditDeepLink()") && app.includes("<EditDeepLink />"));
  assert.ok(app.includes('url.searchParams.delete("edit")'));
});

check("2. «Bu pencereye doldur» types a card: number, expiry, CVV with Tab between", () => {
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes('fields: card.filter((x, i) => i === 0 || x)'));
  const src = fs.readFileSync("desktop/autofill/bridge.cjs", "utf8");
  assert.ok(src.includes('fields.flatMap((f, i) => (i ? ["{TAB}", esc(f)] : [esc(f)]))'));
  assert.ok(fs.readFileSync("desktop/main.cjs", "utf8").includes("autotype({ username: payload?.username || \"\", password: payload?.password || \"\", fields,"));
  // the bridge module loads on this platform without side effects
  const req = createRequire(`${process.cwd()}/package.json`);
  const bridge = req("./desktop/autofill/bridge.cjs");
  assert.equal(typeof bridge.autotype, "function");
});

console.log(`v1.2.21 checks: ${passed}/2 passed`);
