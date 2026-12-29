// v1.2.65: «Kitap» in the general add window opens the book window (name carried over).
// Run: tsx tests/v1265.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed += 1; console.log(`ok ${name}`); };
const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

check("1. the add window has a Kitap choice that hands over to the Books tab", () => {
  const app = read("src/ui/App.tsx");
  assert.ok(app.includes('data-testid="kind-tab-book"'));
  assert.ok(/v\.setEditor\(null\); newBook\(v, name, account\)/.test(app), "closes the add window, then opens the book");
  assert.ok(app.includes('sessionStorage.setItem("pm169.newBook"'));
  assert.ok(app.includes('new Event("pm169:new-book")'));
});

check("2. the Books tab opens a new book with the typed name, in an unlocked account", () => {
  const books = read("src/ui/BooksView.tsx");
  assert.ok(books.includes('window.addEventListener("pm169:new-book", start)'));
  assert.ok(books.includes('sessionStorage.removeItem("pm169.newBook")'), "used once");
  assert.ok(/a\.accountId === req\.account && !a\.locked/.test(books));
  assert.ok(/if \(initialName\) d\.name = initialName;/.test(books));
});

console.log(`v1265: ${passed}/2 passed`);
