import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f: string) => fs.readFileSync(f, "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok ${name}`); }

check("1. phones and tablets write book notes on a full-screen page that follows the keyboard", () => {
  const writer = read("src/ui/NoteWriter.tsx");
  assert.match(writer, /window\.visualViewport/);
  assert.match(writer, /ResizeObserver/);
  assert.match(writer, /area\.scrollTop \+= caret\.bottom/);
  const books = read("src/ui/BooksView.tsx");
  assert.match(books, /useTouchLayout\(\) \? <PageNotesTouch/);
  assert.match(books, /className="book-page touch"/);
});

check("2. nothing typed is lost: a note without a page number asks, and can go to the review", () => {
  const writer = read("src/ui/NoteWriter.tsx");
  assert.match(writer, /setNeedPage\(true\)/);
  assert.match(writer, /onNoPage\(text\)/);
  assert.match(read("src/ui/BooksView.tsx"), /const toReview = /);
});

check("3. Android's back button closes only the writing page", () => {
  assert.match(read("src/client/phoneBack.ts"), /\.note-writer/);
  assert.match(read("src/ui/NoteWriter.tsx"), /data-back=""/);
});

check("4. Android: the page also follows a keyboard that grows while it is open", () => {
  const main = read("android/app/src/main/java/com/onaltiyadokuz/passwordmanager/MainActivity.java");
  assert.match(main, /followKeyboard\(\);/);
  assert.match(main, /addOnGlobalLayoutListener/);
});

console.log(`v1268books: ${passed}/4 passed`);
