// v1.2.60: Books tab (covers, categories), OneNote-like notes (pictures inside the text only from the device),
// and the Sticky-like extension window that works only through the open desktop app.
// run: tsx tests/v1260.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { bookCatCounts, cleanCat, isBook, mergeBookCats, openLibrarySearchUrl, parseOpenLibrary, planCatChange } from "../src/client/books";
import { NOTE_IMG_RE, htmlToText } from "../src/client/noteHtml";

const require = createRequire(path.join(process.cwd(), "tests", "v1260.test.ts"));
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("Open Library answer → only results with a cover, no duplicates, at most 8", () => {
  const docs = [
    { title: "Kürk Mantolu Madonna", author_name: ["Sabahattin Ali"], cover_i: 123, first_publish_year: 1943 },
    { title: "No cover", author_name: ["X"] },
    { title: "Dup", cover_i: 123 },
    ...Array.from({ length: 20 }, (_, i) => ({ title: `B${i}`, cover_i: 1000 + i })),
  ];
  const hits = parseOpenLibrary({ docs });
  assert.equal(hits[0].author, "Sabahattin Ali");
  assert.equal(hits[0].year, "1943");
  assert.equal(hits.length, 8);
  assert.equal(new Set(hits.map((h) => h.coverId)).size, 8);
  assert.deepEqual(parseOpenLibrary(null), []);
  assert.deepEqual(parseOpenLibrary({ docs: "x" }), []);
});

check("Only the title (and author) are sent to Open Library", () => {
  const url = new URL(openLibrarySearchUrl("  Sapiens ", "Harari"));
  assert.equal(url.origin, "https://openlibrary.org");
  assert.deepEqual([...url.searchParams.keys()].sort(), ["author", "fields", "limit", "title"]);
  assert.equal(url.searchParams.get("title"), "Sapiens");
});

check("Book categories: own order kept, used ones added, rename / delete plan", () => {
  const books = [{ id: "a", data: { fields: { bookCat: "Roman" } } }, { id: "b", data: { fields: { bookCat: "roman " } } }, { id: "c", data: { fields: { bookCat: "Bilim" } } }];
  assert.deepEqual(mergeBookCats(["Tarih", "Roman"], books.map((b) => b.data)), ["Tarih", "Roman", "Bilim"]);
  assert.equal(bookCatCounts(books.map((b) => b.data)).get("Roman"), 1);
  assert.deepEqual(planCatChange(books, "ROMAN", "Edebiyat").map((x) => x.id), ["a", "b"]);
  assert.equal(planCatChange(books, "Bilim", "")[0].fields.bookCat, "");
  assert.equal(cleanCat("  a   b ".padEnd(80, "x")).length <= 40, true);
  assert.equal(isBook({ kind: "memo", template: "book" } as never), true);
  assert.equal(isBook({ kind: "memo", template: "freeform" } as never), false);
});

check("Pictures inside notes: only pictures already on the device (data URL), never a web address", () => {
  assert.equal(NOTE_IMG_RE.test("data:image/webp;base64,AAAA"), true);
  assert.equal(NOTE_IMG_RE.test("https://evil.example/track.png"), false);
  assert.equal(NOTE_IMG_RE.test("data:image/svg+xml;base64,AAAA"), false);
  assert.equal(NOTE_IMG_RE.test("data:text/html;base64,AAAA"), false);
  assert.equal(htmlToText('Gündem<img src="data:image/png;base64,AA"><table><tr><td>a</td><td>b</td></tr></table>').includes("a\tb"), true);
});

check("Cover service allowed in every CSP (web, dev, desktop)", () => {
  for (const f of ["firebase.json", "middleware.ts", "desktop/embeddedServer.cjs"]) assert.ok(read(f).includes("https://covers.openlibrary.org"), f);
});

check("Extension window: no own sign-in, fills only the open site's record, no raw HTML", () => {
  const popup = read("extensions/chromium/popup.js");
  const bg = read("extensions/chromium/background.js");
  assert.ok(!/innerHTML/.test(popup));
  assert.ok(bg.includes('type === "desktopFill"') && bg.includes("not_for_site"));
  assert.ok(read("extensions/chromium/classic.html").includes("classic.js"));
});

check("Native host starts only its own app; desktop copy goes through the guarded clipboard", () => {
  const host = read("desktop/native-host.cjs");
  assert.ok(host.includes("spawn(process.execPath"));
  assert.ok(typeof require("../desktop/native-host.cjs").launchDesktopApp === "function");
  const main = read("desktop/main.cjs");
  const copy = main.slice(main.indexOf('action === "copy-secret"'), main.indexOf('action === "save-note"'));
  assert.ok(copy.includes("writeSecretToClipboard") && copy.includes("clearClipboardIfExactMatch"));
  const search = main.slice(main.indexOf('action === "search-entries"'), main.indexOf('action === "copy-secret"'));
  assert.ok(!/pass:\s*e\.pass/.test(search), "search never returns passwords");
});

check("One-click store install is on (Chrome Web Store approved)", () => {
  const ext = read("desktop/extensions.cjs");
  assert.ok(/const CHROME_STORE_LIVE = true;/.test(ext));
  assert.ok(ext.includes('"edge"'));
});

check("Who may call: only our extension IDs launch the native host, port 16945 needs a paired session, locked vault refuses", () => {
  const ext = read("desktop/extensions.cjs");
  const manifest = ext.slice(ext.indexOf("function writeHostManifest"), ext.indexOf("function writeHostManifest") + 900);
  assert.ok(manifest.includes("allowed_extensions: [FIREFOX_ID]") && manifest.includes("allowed_origins: CHROMIUM_IDS.map((id) => `chrome-extension://${id}/`)"), "allowed list");
  const main = read("desktop/main.cjs");
  assert.ok(main.includes("bridgePairing.decryptFromClient(envelope)") && main.includes('error: "authentication_required"'), "HTTP bridge only with pairing");
  const block = main.slice(main.indexOf('action === "search-entries"'), main.indexOf('action === "save-note"') + 400);
  assert.ok(/search-entries"\) \{\s*if \(!vaultState\.unlocked\) return/.test(block), "search locked");
  assert.ok(/copy-secret"\) \{\s*if \(!vaultState\.unlocked\) return \{ ok: false, locked: true \}/.test(block), "copy locked");
  assert.ok(/save-note"\) \{\s*if \(!vaultState\.unlocked\)/.test(block), "note locked");
  const bg = read("extensions/chromium/background.js");
  assert.ok(bg.includes('result.error === "unknown_action"') && bg.includes("open_by_hand"), "older app → asks for an update");
});

check("phone: «Diğer» lists every section the hidden sidebar has, Notes and Books included", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes("<MobileMore />") && !app.includes('className="navbtn" onClick={() => v.setView("import")}'), "opens the list, not import");
  assert.ok(app.includes('items: VAULT_NAV.slice(2) }') && app.includes('{ id: "memo", key: "nav.notes"'), "notes in the list");
  assert.ok(app.includes('const MOBILE_MORE_HIDDEN = ["security", "extensions", "eco"];'), "only computer sections left out");
  assert.ok(!/@media \(max-width: 1400px\) \{ \.notes-layout/.test(read("app/globals.css")), "notes stay in one column on a phone");
});

console.log(`v1.2.60: ${passed}/10 passed`);
