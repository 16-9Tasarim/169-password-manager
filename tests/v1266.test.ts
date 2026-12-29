// v1.2.66: «Kitaplar» is a sub-row of «Notlar» in the side menu's record types.
// Run: tsx tests/v1266.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed += 1; console.log(`ok ${name}`); };
const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

check("1. the side menu shows Kitaplar right under Notlar, each opening its own tab", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes('data-testid="nav-memo"') && app.includes('data-testid="nav-books"'));
  assert.ok(app.indexOf('data-testid="nav-memo"') < app.indexOf('data-testid="nav-books"'));
  assert.ok(/open\("notes"\)/.test(app) && /open\("books"\)/.test(app));
  assert.ok(app.includes("navbtn nav-sub"));
  assert.ok(read("app/globals.css").includes(".navbtn.nav-sub"));
});

check("2. counts are split: Notlar without books, Kitaplar only books", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(/id === "memo"\) return items\.filter\(\(item\) => item\.data\.kind === "memo" && !isWifiItem\(item\) && !isBook\(item\.data\)\)/.test(app));
  assert.ok(/id === "books"\) return items\.filter\(\(item\) => item\.data\.kind === "memo" && isBook\(item\.data\)\)/.test(app));
});

check("3. the Notes screen tabs and the side menu stay in step", () => {
  assert.ok(read("src/ui/NotesView.tsx").includes('window.dispatchEvent(new CustomEvent("pm169:notes-tab", { detail: t }))'));
  assert.ok(read("src/ui/App.tsx").includes("function useNotesTab()"));
});

console.log(`v1266: ${passed}/3 passed`);
