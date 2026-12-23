// v1.2.40: sidebar order — record count first, empty types A→Z, own order after unlocking, weekly freeze.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as nav from "../src/client/navOrder";

const mem = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
};


let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

const names: Record<string, string> = { web: "Web Hesapları", identity: "Kimlikler", card: "Kartlar", bank: "Banka", wifi: "Wi-Fi", memo: "Notlar", app: "Uygulamalar", passkey: "Geçiş Anahtarları", bookmark: "Yer İmleri", calendar: "Takvim", documents: "Belgeler" };
const ids = Object.keys(names);
const name = (x: string) => names[x];

check("1. with records: most records first; without records: by name A→Z (Turkish)", () => {
  const counts: Record<string, number> = { web: 412, wifi: 3, card: 9, identity: 9, bank: 0 };
  const order = nav.smartOrder(ids, (x) => counts[x] ?? 0, name);
  assert.deepEqual(order.slice(0, 4), ["web", "identity", "card", "wifi"]); // ties keep default order
  assert.deepEqual(order.slice(4), ["bank", "documents", "app", "passkey", "memo", "calendar", "bookmark"].sort((a, b) => names[a].localeCompare(names[b], "tr")));
  assert.equal(order[4], "bank"); // Banka < Belgeler < Geçiş < Notlar < Takvim < Uygulamalar < Wi..< Yer
});

check("2. smart order is frozen for a week, empty ones always A→Z", () => {
  mem.clear();
  const t0 = 1_000_000;
  let counts: Record<string, number> = { web: 10, card: 5 };
  const first = nav.weeklySmartOrder("types", ids, (x) => counts[x] ?? 0, name, true, t0);
  assert.equal(first[0], "web");
  counts = { web: 10, card: 50 };
  const sameWeek = nav.weeklySmartOrder("types", ids, (x) => counts[x] ?? 0, name, true, t0 + 3 * 86400000);
  assert.equal(sameWeek[0], "web", "does not jump around within the week");
  const nextWeek = nav.weeklySmartOrder("types", ids, (x) => counts[x] ?? 0, name, true, t0 + 8 * 86400000);
  assert.equal(nextWeek[0], "card");
});

check("3. own order wins; hidden ones go under «Daha fazla»; new entries appended", () => {
  mem.clear();
  nav.saveNavPrefs("types", ["wifi", "web", "card"], ["card"]);
  const prefs = nav.readNavPrefs("types")!;
  const split = nav.applyCustom(["web", "card", "wifi", "bank"], prefs);
  assert.deepEqual(split.main, ["wifi", "web", "bank"]);
  assert.deepEqual(split.more, ["card"]);
  nav.resetNavPrefs("types");
  assert.equal(nav.readNavPrefs("types"), null);
});

check("4. drag move and tool usage counter (device only, no record data)", () => {
  assert.deepEqual(nav.moveId(["a", "b", "c", "d"], "d", 0), ["d", "a", "b", "c"]);
  assert.deepEqual(nav.moveId(["a", "b", "c"], "a", 9), ["b", "c", "a"]);
  mem.clear();
  nav.noteNavUse("generator"); nav.noteNavUse("generator"); nav.noteNavUse("security");
  assert.deepEqual(nav.navUses(), { generator: 2, security: 1 });
  assert.ok([...mem.keys()].every((k) => k.startsWith("pm169.nav")));
});

check("5. sidebar wiring: lock icon, edit mode, long press, trash pinned last", () => {
  const app = readFileSync("src/ui/App.tsx", "utf8");
  const css = readFileSync("app/globals.css", "utf8");
  assert.ok(app.includes('<SmartNavGroup id="types"') && app.includes('pinnedEnd={["trash"]}') && app.includes('<SmartNavGroup id="tools"') && app.includes("byUse"));
  assert.ok(app.includes("data-testid={`nav-lock-${id}`}") && app.includes("data-testid={`nav-done-${id}`}") && app.includes("data-testid={`nav-reset-${id}`}"));
  assert.ok(app.includes('e.pointerType !== "touch"') && app.includes("}, 500);"));
  assert.ok(css.includes(".nav-grip {") && css.includes("touch-action: none"));
  assert.ok(!/#(8b5cf6|7c3aed|a855f7|9333ea)/i.test(css.slice(css.indexOf("v1.2.40"))), "no purple");
});

check("6. same menu on every device: newest order from the account wins, encrypted blob in the account", () => {
  mem.clear();
  nav.saveNavPrefs("types", ["wifi", "web"], ["bank"], 5000);
  const fromPc = nav.exportNavState();
  assert.equal(fromPc.at, 5000);
  mem.clear(); // «the Mac»: nothing set yet
  assert.equal(nav.importNavState(fromPc), true);
  assert.deepEqual(nav.readNavPrefs("types")?.order, ["wifi", "web"]);
  assert.equal(nav.importNavState(fromPc), false, "same state twice changes nothing");
  nav.saveNavPrefs("types", ["web"], [], 9000); // newer local change on the Mac
  assert.equal(nav.importNavState(fromPc), false, "older account state never overwrites a newer local one");
  nav.resetNavPrefs("types", 9500);
  const back = nav.exportNavState();
  assert.equal(back.groups.types, null);
  const state = readFileSync("src/ui/state.tsx", "utf8");
  assert.ok(state.includes('"blobs/" + NAV_BLOB') && state.includes("importNavState(navState)") && state.includes("persistBlob(account, NAV_BLOB, state)"));
  assert.ok(readFileSync("src/ui/App.tsx", "utf8").includes("v.pushNavOrder();"));
});

console.log(`v1240: ${passed}/6 passed`);
