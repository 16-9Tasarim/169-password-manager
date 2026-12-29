// v1.2.60: «Kitaplar» — books are notes (kind memo, template «book») so they are encrypted, synced and backed up like
// every other record. Cover pictures are stored INSIDE the record (small JPEG data URL), never as a link.
import type { EntryData } from "@/client/types";

export const BOOK_TEMPLATE = "book";
export const BOOK_FIELDS = ["bookAuthor", "bookCover", "bookCoverOff", "bookCat", "bookStatus", "bookRating", "bookDesc", "bookYear", "bookPages", "bookReviewHtml"] as const;
export type BookStatus = "want" | "reading" | "done";

export const BOOK_STATUS: { id: BookStatus; tr: string; en: string }[] = [
  { id: "want", tr: "Okunacak", en: "To read" },
  { id: "reading", tr: "Okunuyor", en: "Reading" },
  { id: "done", tr: "Okundu", en: "Read" },
];

export const DEFAULT_BOOK_CATS_TR = ["Roman", "Kişisel Gelişim", "Tarih", "Bilim", "Felsefe", "Şiir", "İş & Ekonomi", "Çocuk"];
export const DEFAULT_BOOK_CATS_EN = ["Novel", "Self-help", "History", "Science", "Philosophy", "Poetry", "Business", "Children"];

export function isBook(data: Pick<EntryData, "kind" | "template">) {
  return data.kind === "memo" && data.template === BOOK_TEMPLATE;
}

export function bookStatus(data: Pick<EntryData, "fields">): BookStatus {
  const s = data.fields?.bookStatus;
  return s === "reading" || s === "done" ? s : "want";
}

export function bookRating(data: Pick<EntryData, "fields">): number {
  const n = Math.round(Number(data.fields?.bookRating || 0));
  return Number.isFinite(n) ? Math.max(0, Math.min(5, n)) : 0;
}

export function cleanCat(name: string) {
  return String(name || "").replace(/\s+/g, " ").trim().slice(0, 40);
}

/** Category list: the user's own list (in this order) + any category a book still uses, no duplicates (case-insensitive). */
export function mergeBookCats(own: string[], books: Pick<EntryData, "fields">[]) {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const c = cleanCat(raw);
    const k = c.toLocaleLowerCase("tr");
    if (!c || seen.has(k)) return;
    seen.add(k);
    out.push(c);
  };
  own.forEach(add);
  books.forEach((b) => add(b.fields?.bookCat || ""));
  return out;
}

export function bookCatCounts(books: Pick<EntryData, "fields">[]) {
  const map = new Map<string, number>();
  for (const b of books) {
    const c = cleanCat(b.fields?.bookCat || "");
    if (c) map.set(c, (map.get(c) || 0) + 1);
  }
  return map;
}

/** Books whose category must change when a category is renamed (to) or deleted (to = ""). */
export function planCatChange<T extends { id: string; data: Pick<EntryData, "fields"> }>(books: T[], from: string, to: string) {
  const k = cleanCat(from).toLocaleLowerCase("tr");
  return books
    .filter((b) => cleanCat(b.data.fields?.bookCat || "").toLocaleLowerCase("tr") === k)
    .map((b) => ({ id: b.id, fields: { bookCat: cleanCat(to) } }));
}

export type CoverHit = { title: string; author: string; year: string; coverId: number; subjects?: string[] };

/** Open Library search answer → cover candidates (only results that HAVE a cover). */
export function parseOpenLibrary(json: unknown): CoverHit[] {
  const docs = (json && typeof json === "object" && Array.isArray((json as { docs?: unknown }).docs)) ? (json as { docs: unknown[] }).docs : [];
  const out: CoverHit[] = [];
  const seen = new Set<number>();
  for (const d of docs) {
    if (!d || typeof d !== "object") continue;
    const row = d as { title?: unknown; author_name?: unknown; cover_i?: unknown; first_publish_year?: unknown; subject?: unknown };
    const coverId = Number(row.cover_i);
    if (!Number.isInteger(coverId) || coverId <= 0 || seen.has(coverId)) continue;
    seen.add(coverId);
    out.push({
      title: typeof row.title === "string" ? row.title.slice(0, 200) : "",
      author: Array.isArray(row.author_name) && typeof row.author_name[0] === "string" ? row.author_name[0].slice(0, 120) : "",
      year: Number.isInteger(Number(row.first_publish_year)) ? String(row.first_publish_year) : "",
      coverId,
      subjects: Array.isArray(row.subject) ? row.subject.filter((x): x is string => typeof x === "string").slice(0, 40).map((x) => x.slice(0, 80)) : [],
    });
    if (out.length >= 8) break;
  }
  return out;
}

export function openLibrarySearchUrl(title: string, author = "") {
  const q = new URLSearchParams({ title: title.trim().slice(0, 120), limit: "12", fields: "title,author_name,cover_i,first_publish_year,subject" });
  if (author.trim()) q.set("author", author.trim().slice(0, 80));
  return `https://openlibrary.org/search.json?${q.toString()}`;
}

// v1.2.62: Open Library subjects → one of the default book categories (index into DEFAULT_BOOK_CATS_*). Checked in this
// order, so «historical fiction» is a novel and a children's novel is «Çocuk».
const CAT_RULES: { index: number; re: RegExp }[] = [
  { index: 7, re: /\b(juvenile|children'?s|picture books?)\b|çocuk/i },
  { index: 5, re: /\b(poetry|poems?)\b|şiir/i },
  { index: 0, re: /\b(fiction|novels?|roman)\b/i },
  { index: 4, re: /\b(philosophy|philosophers?|ethics)\b|felsefe/i },
  { index: 1, re: /\b(self-help|self-improvement|self-actualization|personal development|success|happiness|motivation)\b|kişisel gelişim/i },
  { index: 6, re: /\b(business|economics|management|finance|marketing|entrepreneurship|investing)\b|ekonomi/i },
  { index: 3, re: /\b(science|physics|biology|chemistry|mathematics|astronomy|evolution|cosmology)\b|bilim/i },
  { index: 2, re: /\b(history|historical)\b|tarih/i },
];

/** The category to suggest for a found book, only if the user's category list has it. */
export function guessBookCat(subjects: string[] | undefined, cats: string[]): string {
  // Each subject votes; the category with most votes wins, ties go to the earlier rule. «Non-fiction» is not fiction.
  const list = (subjects || []).map((x) => x.replace(/non-?\s?fiction/gi, " "));
  let best = -1;
  let bestVotes = 0;
  CAT_RULES.forEach((rule, order) => {
    // «Juvenile …» subjects count double: a children's novel belongs to «Çocuk», not «Roman».
    const votes = list.filter((x) => rule.re.test(x)).length * (rule.index === 7 ? 2 : 1);
    if (votes > bestVotes) { best = order; bestVotes = votes; }
  });
  if (best < 0) return "";
  const index = CAT_RULES[best].index;
  const names = [DEFAULT_BOOK_CATS_TR[index], DEFAULT_BOOK_CATS_EN[index]].map((n) => n.toLocaleLowerCase("tr"));
  return cats.find((c) => names.includes(cleanCat(c).toLocaleLowerCase("tr"))) || "";
}

export function openLibraryCoverUrl(coverId: number) {
  return `https://covers.openlibrary.org/b/id/${Math.floor(coverId)}-M.jpg`;
}

/** Only the book's title (and author) leave the device, to Open Library; the picture is then kept inside the record. */
export async function searchCovers(title: string, author = "", signal?: AbortSignal): Promise<CoverHit[]> {
  if (title.trim().length < 2) return [];
  const res = await fetch(openLibrarySearchUrl(title, author), { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error("cover_search");
  return parseOpenLibrary(await res.json());
}

export async function downloadCover(coverId: number, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(openLibraryCoverUrl(coverId), { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error("cover_download");
  const blob = await res.blob();
  // Open Library answers a 1×1 GIF when it has no picture.
  if (!blob.type.startsWith("image/") || blob.size < 1200) throw new Error("cover_empty");
  return blob;
}

export function bookInitials(title: string) {
  return String(title || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toLocaleUpperCase("tr") || "?";
}

/** Stable colour pair for a cover without a picture. */
export function bookHue(title: string) {
  let h = 0;
  for (const ch of String(title || "")) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// v1.2.62: notes tied to a page («Sayfa 41: …»). Kept as JSON in the encrypted field «bookPages», sorted by page.
export type PageNote = { id: string; page: number; text: string; at: string; html?: string };
export const PAGE_NOTE_MAX = 500;
export const PAGE_NOTE_TEXT_MAX = 4000;

export function cleanPage(raw: unknown): number {
  const n = Math.floor(Number(String(raw ?? "").replace(/[^\d]/g, "")));
  return Number.isFinite(n) && n >= 1 && n <= 99999 ? n : 0;
}

export function sortPageNotes(list: PageNote[]): PageNote[] {
  return [...list].sort((a, b) => a.page - b.page || a.at.localeCompare(b.at));
}

export function parsePageNotes(raw: string | undefined): PageNote[] {
  if (!raw) return [];
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const out: PageNote[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const r = row as { id?: unknown; page?: unknown; text?: unknown; at?: unknown; html?: unknown };
    const page = cleanPage(r.page);
    const text = typeof r.text === "string" ? r.text.slice(0, PAGE_NOTE_TEXT_MAX) : "";
    if (!page) continue; // empty text is kept while typing; serializePageNotes drops it
    const html = typeof r.html === "string" ? r.html.slice(0, PAGE_NOTE_TEXT_MAX * 4) : "";
    out.push({ id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : `p${out.length}`, page, text, at: typeof r.at === "string" ? r.at.slice(0, 40) : "", ...(html ? { html } : {}) });
    if (out.length >= PAGE_NOTE_MAX) break;
  }
  return sortPageNotes(out);
}

export function serializePageNotes(list: PageNote[]): string {
  const clean = sortPageNotes(list.filter((n) => cleanPage(n.page) && n.text.trim())).slice(0, PAGE_NOTE_MAX)
    .map((n) => ({ id: n.id, page: cleanPage(n.page), text: n.text.slice(0, PAGE_NOTE_TEXT_MAX), at: n.at, ...(n.html ? { html: n.html.slice(0, PAGE_NOTE_TEXT_MAX * 4) } : {}) }));
  return clean.length ? JSON.stringify(clean) : "";
}
