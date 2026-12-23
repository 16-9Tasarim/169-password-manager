// v1.2.7 checks: category chips, Ekip key prompt on top, tray icons, note screenshots.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeSharePick, defaultOfficeAllowed, encodeSharePick, officeAllowed, sameSet } from "../src/ekip/officeShare";
import { accessDiff } from "../src/ekip/vaultLogic";
import { NOTE_IMAGES_MAX_TOTAL, noteImagesSize, parseNoteImages, serializeNoteImages } from "../src/client/noteImages";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${passed}. ${name}`);
}

check("Category chip bar (All / categories / Uncategorized / + Category) above vault lists", () => {
  const app = read("src/ui/App.tsx");
  for (const id of ["cat-chipbar", "cat-chip-all", "cat-chip-none", "cat-chip-add"]) assert.ok(app.includes(id), id);
  assert.ok(app.includes("chipKeyOf"), "chip key helper");
  assert.ok(app.includes("ekipCats"), "Ekip categories become chips too");
  const css = read("app/globals.css");
  assert.ok(/\.cat-chip\.on\s*\{[^}]*16, 185, 129/.test(css), "active chip is emerald");
  assert.ok(!/(#8b5cf6|#7c3aed|#a855f7|violet|purple)/i.test(css.slice(css.indexOf("v1.2.7"))), "no purple in v1.2.7 styles");
});

check("Ekip vault-key prompt renders above lock / password screens", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes('className="modal-back key-top-back" data-testid="ekip-vault-modal"'));
  const css = read("app/globals.css");
  const z = Number(/\.modal-back\.key-top-back\s*\{\s*z-index:\s*(\d+)/.exec(css)?.[1]);
  const onboarding = Number(/\.modal-back\.onboarding-back\s*\{\s*z-index:\s*(\d+)/.exec(css)?.[1]);
  assert.ok(z > onboarding && z > 20, "key prompt z-index above onboarding (40) and modals (20)");
});

check("Tray icons exist (gray locked / emerald unlocked, 1x + 2x) and are packaged", () => {
  for (const f of ["icon.png", "tray-locked.png", "tray-unlocked.png", "tray-locked@2x.png", "tray-unlocked@2x.png"]) {
    const buf = fs.readFileSync(path.join(root, "desktop/build", f));
    assert.equal(buf.subarray(1, 4).toString(), "PNG", f);
  }
  const yml = read("desktop/electron-builder.yml");
  assert.ok(yml.includes("tray-locked@2x.png") && yml.includes("tray-unlocked@2x.png"));
  assert.ok(read("desktop/main.cjs").includes("do not resize it"), "tray art is not squashed");
});

check("Note screenshots: parse/serialize round-trip, size budget, paste + drop + picker wired", () => {
  const imgs = ["data:image/webp;base64,AAAA", "data:image/jpeg;base64,BBBB"];
  assert.deepEqual(parseNoteImages(serializeNoteImages(imgs)), imgs);
  assert.deepEqual(parseNoteImages(""), []);
  assert.deepEqual(parseNoteImages("not json"), []);
  assert.deepEqual(parseNoteImages(JSON.stringify(["javascript:alert(1)", 5])), [], "only data:image URLs accepted");
  assert.equal(serializeNoteImages([]), "");
  assert.equal(noteImagesSize(imgs), imgs[0].length + imgs[1].length);
  assert.ok(NOTE_IMAGES_MAX_TOTAL < 700_000, "fits encrypted Firestore doc budget");
  const notes = read("src/ui/NotesView.tsx");
  for (const hook of ["onPaste", "onDrop", "note-add-image", "noteImages: serializeNoteImages", "ClipboardItem"]) assert.ok(notes.includes(hook), hook);
});

check("README no longer mentions the removed demo button", () => {
  assert.ok(!read("README.md").includes("Demo: 2 Hesapla Dene"));
});

check("E2E scripts find Chrome/Edge on Windows too", () => {
  for (const n of ["123", "124", "125", "126"]) {
    const s = read(`scripts/e2e-v${n}.mjs`);
    assert.ok(s.includes("chromePath()") && !s.includes('"/usr/bin/google-chrome"'), n);
  }
});

check("Office vault: new records seen by admin + the two office mails only (never other staff)", () => {
  const ADMIN = "owner@example.com";
  const fromStudyo = defaultOfficeAllowed("office1@example.com");
  assert.deepEqual(fromStudyo, [ADMIN, "office1@example.com", "office2@example.com"]);
  assert.deepEqual(defaultOfficeAllowed("owner@example.com"), [ADMIN, "office1@example.com", "office2@example.com"], "admin writer, deduped");
  assert.ok(fromStudyo.includes(ADMIN), "Ekip rules require the admin in allowed");
  assert.deepEqual(officeAllowed("office1@example.com", []), [ADMIN, "office1@example.com"], "picker can narrow to admin + writer");
  assert.deepEqual(decodeSharePick(encodeSharePick(["office2@example.com"])), ["office2@example.com"]);
  assert.equal(decodeSharePick(undefined), null);
  assert.ok(sameSet(["a@x", "b@x"], ["B@x", "a@x"]));
  assert.equal(accessDiff(fromStudyo, officeAllowed("office1@example.com", [])).rekey, true, "removing someone re-keys");
});

check("Editing keeps Ekip staff access; removal re-keys; picker shown only for office vault", () => {
  const bridge = read("src/ekip/bridge.ts");
  assert.ok(bridge.includes("!OFFICE_SHARE_PICKS.includes(em) && em !== me"), "non-office members already on a record are preserved");
  assert.ok(bridge.includes("changed && diff.rekey") && bridge.includes("sealEntry(payload, pubsFor(nextAllowed))"), "fresh key on removal");
  assert.ok(bridge.includes("...(changed ? { allowed: nextAllowed } : {})"), "allowed written only when it changed (Ekip v4.10.2)");
  assert.ok(!bridge.includes("wraps: existing.wraps,"), "no blind wrap copy");
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes("ekip-share-box") && app.includes("isEkipOwner ? cat.name : cat.id"));
});

console.log(`\nAll ${passed}/8 v1.2.7 tests passed!`);
