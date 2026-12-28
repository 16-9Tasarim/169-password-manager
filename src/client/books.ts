// v1.2.60: «Kitaplar» — books are notes (kind memo, template «book») so they are encrypted, synced and backed up like
// every other record. Cover pictures are stored INSIDE the record (small JPEG data URL), never as a link.
import type { EntryData } from "@/client/types";

export const BOOK_TEMPLATE = "book";
export const BOOK_FIELDS = ["bookAuthor", "bookCover", "bookCoverOff", "bookCat", "bookStatus", "bookRating", "bookDesc", "bookYear"] as const;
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

export type CoverHit = { title: string; author: string; year: string; coverId: number };

/** Open Library search answer → cover candidates (only results that HAVE a cover). */
export function parseOpenLibrary(json: unknown): CoverHit[] {
  const docs = (json && typeof json === "object" && Array.isArray((json as { docs?: unknown }).docs)) ? (json as { docs: unknown[] }).docs : [];
  const out: CoverHit[] = [];
  const seen = new Set<number>();
  for (const d of docs) {
    if (!d || typeof d !== "object") continue;
    const row = d as { title?: unknown; author_name?: unknown; cover_i?: unknown; first_publish_year?: unknown };
    const coverId = Number(row.cover_i);
    if (!Number.isInteger(coverId) || coverId <= 0 || seen.has(coverId)) continue;
    seen.add(coverId);
    out.push({
      title: typeof row.title === "string" ? row.title.slice(0, 200) : "",
      author: Array.isArray(row.author_name) && typeof row.author_name[0] === "string" ? row.author_name[0].slice(0, 120) : "",
      year: Number.isInteger(Number(row.first_publish_year)) ? String(row.first_publish_year) : "",
      coverId,
    });
    if (out.length >= 8) break;
  }
  return out;
}

export function openLibrarySearchUrl(title: string, author = "") {
  const q = new URLSearchParams({ title: title.trim().slice(0, 120), limit: "12", fields: "title,author_name,cover_i,first_publish_year" });
  if (author.trim()) q.set("author", author.trim().slice(0, 80));
  return `https://openlibrary.org/search.json?${q.toString()}`;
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
