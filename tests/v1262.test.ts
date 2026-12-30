// v1.2.62: phone Notes/Books fixes — Books has its own «Diğer» entry, a whole book category goes to Favourites in one tap,
// author + category fill themselves from Open Library, books in Favourites show their cover and open the book window.
// run: tsx tests/v1262.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_BOOK_CATS_EN, DEFAULT_BOOK_CATS_TR, cleanPage, guessBookCat, openLibrarySearchUrl, parseOpenLibrary, parsePageNotes, serializePageNotes } from "../src/client/books";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
let passed = 0;
function check(name: string, fn: () => void) { fn(); passed += 1; console.log(`  [PASS] ${name}`); }

check("Open Library subjects are read and asked for", () => {
  const hits = parseOpenLibrary({ docs: [{ title: "Sapiens", cover_i: 5, subject: ["History", 3, "Science"] }] });
  assert.deepEqual(hits[0].subjects, ["History", "Science"]);
  assert.match(new URL(openLibrarySearchUrl("Sapiens")).searchParams.get("fields") || "", /subject/);
});

check("Category guess: votes win, non-fiction is not a novel, only categories the user has", () => {
  const tr = DEFAULT_BOOK_CATS_TR;
  const sapiens = ["Technology and civilization", "Historical Chronology", "World history", "History", "Non-Fiction", "Science", "SCIENCE / General", "Civilization, history"];
  assert.equal(guessBookCat(sapiens, tr), "Tarih");
  assert.equal(guessBookCat(["Fiction", "Turkish fiction", "Love stories"], tr), "Roman");
  assert.equal(guessBookCat(["Juvenile fiction", "JUVENILE FICTION / Love", "Fiction"], tr), "Çocuk");
  assert.equal(guessBookCat(["Poetry", "Turkish poetry"], tr), "Şiir");
  assert.equal(guessBookCat(["Philosophy", "Ethics"], DEFAULT_BOOK_CATS_EN), "Philosophy");
  assert.equal(guessBookCat(["History"], ["Roman"]), "");
  assert.equal(guessBookCat([], tr), "");
  assert.equal(guessBookCat(undefined, tr), "");
});

check("Phone «Diğer» has Notes and Books as two entries; Books opens the Books tab", () => {
  const app = read("src/ui/App.tsx");
  assert.match(app, /data-testid="more-books"/);
  assert.match(app, /pm169:notes-tab/);
  assert.match(read("src/ui/NotesView.tsx"), /addEventListener\("pm169:notes-tab"/);
});

check("Books: whole category to Favourites, own notes box first, open from Favourites", () => {
  const books = read("src/ui/BooksView.tsx");
  assert.match(books, /data-testid="books-group-fav"/);
  assert.match(books, /favorite: next, quickAccess: next/);
  assert.ok(books.indexOf('data-testid="book-review"') < books.indexOf('data-testid="book-desc"'), "own notes come before the description");
  assert.match(books, /pm169:open-book/);
  assert.match(books, /data-testid="book-card-note"/);
  assert.match(books, /body: text, fields: \{ \.\.\.item\.data\.fields, bookReviewHtml: html \}, modifiedAt/);
  const app = read("src/ui/App.tsx");
  assert.match(app, /if \(isBook\(item\.data\)\) \{ openBook\(v, item\.id\); return; \}/);
  assert.match(read("src/ui/marks.tsx"), /isBook\(item\.data\)/);
});

check("Note rows never squeeze on the phone; untitled notes say so", () => {
  const css = read("app/globals.css");
  assert.match(css, /\.notes-rows > \.note-row \{ flex-shrink: 0; \}/);
  assert.match(read("src/ui/NotesView.tsx"), /Başlıksız not/);
});

check("Page notes: sorted by page, bad rows dropped, empty text kept only while typing", () => {
  const raw = JSON.stringify([{ id: "a", page: 112, text: "Maria", at: "2" }, { id: "b", page: "23", text: "Raif", at: "1" }, { id: "c", page: 0, text: "x" }, { page: 5, text: 7 }, "x"]);
  const list = parsePageNotes(raw);
  assert.deepEqual(list.map((n) => n.page), [5, 23, 112]);
  const saved = JSON.parse(serializePageNotes(list));
  assert.deepEqual(saved.map((n: { page: number }) => n.page), [23, 112], "empty text is not saved");
  assert.equal(serializePageNotes([]), "");
  assert.deepEqual(parsePageNotes("not json"), []);
  assert.equal(cleanPage("s. 41"), 41);
  assert.equal(cleanPage("0"), 0);
  assert.equal(cleanPage("123456"), 0);
  assert.match(read("src/ui/BooksView.tsx"), /data-testid="page-notes"/);
});

check("Tapping a cover opens the full book page; it saves by itself and never overwrites edits made elsewhere", () => {
  const books = read("src/ui/BooksView.tsx");
  assert.match(books, /data-testid="book-page"/);
  assert.match(books, /onClick=\{\(\) => setReading\(\{ id: item\.id, accountId: owner \}\)\}/);
  assert.match(books, /window\.setTimeout\(\(\) => void flush\(\), 900\)/);
  assert.match(books, /r === seen\.current\.body \? body : r/);
  assert.match(books, /setReading\(\{ id: row\.item\.id, accountId: row\.accountId \}\)/, "Favourites open the book page");
});

check("Book notes have bold / underline / italic and keep only safe formatting", () => {
  const mini = read("src/ui/MiniRich.tsx");
  assert.match(mini, /document\.execCommand\(name\)/);
  assert.match(mini, /sanitizeNoteHtml\(el\.innerHTML\)/);
  assert.match(mini, /getData\("text\/plain"\)/, "paste is plain text");
  const books = read("src/ui/BooksView.tsx");
  assert.equal((books.match(/<MiniRich /g) || []).length, 5, "card note, book page, editor, new page note, page note rows (phones write in NoteWriter)");
  assert.match(books, /htmlToText\(html\)\.trim\(\) === body\.trim\(\)/, "falls back to plain text if it was edited elsewhere");
  const list = parsePageNotes(JSON.stringify([{ id: "a", page: 3, text: "Berlin", html: "<b>Berlin</b>" }]));
  assert.equal(list[0].html, "<b>Berlin</b>");
  assert.match(serializePageNotes(list), /<b>Berlin<\/b>/);
});

check("Book page: saves wait for each other, «Edit» opens the stored text, a new page note starts empty", () => {
  const books = read("src/ui/BooksView.tsx");
  assert.match(books, /const flush = useCallback\(\(\) => inLine\(store\)/);
  assert.match(books, /flush\(\)\.then\(\(\) => onEdit\(latest\.current\.item\)\)/);
  assert.match(books, /flush\(\)\.then\(onClose\)/);
  const add = books.slice(books.indexOf("function add() {"));
  assert.ok(add.indexOf("pageRef.current?.focus()") < add.indexOf("setDraft({ html"), "the text box is left before the draft is cleared");
});

console.log(`v1.2.62: ${passed}/9 passed`);
