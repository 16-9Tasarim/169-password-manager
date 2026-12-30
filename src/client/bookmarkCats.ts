// v1.2.17: bookmarks have their OWN categories (field «bmCat»), separate from password categories.
// Imported browser folders become the starting category; auto-sort reuses the on-device rules.
import { fallbackCategory, MISC_CATEGORY, planCategoryFixes, suggestCategory } from "@/client/autoCategory";
import type { EntryData } from "@/client/types";

export const BM_FIELD = "bmCat";
export const BM_SEP = " › ";

// Browser root folders carry no meaning («Yer işaretleri çubuğu», «Other bookmarks» …).
const ROOTS = new Set([
  "bookmarks bar", "bookmarks toolbar", "bookmarks menu", "other bookmarks", "mobile bookmarks", "favorites bar", "favourites bar", "favorites", "favourites",
  "yer işaretleri çubuğu", "yer imleri çubuğu", "diğer yer işaretleri", "diğer yer imleri", "mobil yer işaretleri", "sık kullanılanlar çubuğu", "sık kullanılanlar",
  "169 password manager", "imported", "içe aktarılanlar", "menu", "toolbar", "unfiled",
  // v1.2.69: the names desktop/bookmarks.cjs gives Chromium's own roots; they hid every bookmark in them from the auto-sort.
  "synced", "other",
]);

/** «Yer işaretleri çubuğu / İş / Bankalar» → «İş › Bankalar». */
export function folderToCat(folder: string): string {
  const parts = String(folder || "").split(/\s*[\/›]\s*/).map((p) => p.trim()).filter(Boolean);
  while (parts.length && ROOTS.has(parts[0].toLocaleLowerCase("tr"))) parts.shift();
  return parts.slice(0, 3).join(BM_SEP).slice(0, 80);
}

export function bmCatOf(data: Pick<EntryData, "fields">): string {
  const own = (data.fields?.[BM_FIELD] || "").trim();
  if (own) return own === "-" ? "" : own; // «-» = deliberately uncategorized
  return folderToCat(data.fields?.importedFolder || "");
}

export function bmParent(cat: string) {
  return cat.split(BM_SEP)[0] || cat;
}

/** Category counts of a bookmark list, top level only (sub-folders roll up), A-Z. */
export function bmCounts(rows: { data: Pick<EntryData, "fields"> }[]) {
  const map = new Map<string, number>();
  let none = 0;
  for (const r of rows) {
    const c = bmCatOf(r.data);
    if (!c) { none += 1; continue; }
    const p = bmParent(c);
    map.set(p, (map.get(p) || 0) + 1);
  }
  return { named: [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr")), none };
}

export function inBmCat(data: Pick<EntryData, "fields">, cat: string) {
  const c = bmCatOf(data);
  if (cat === "__none") return !c;
  return c === cat || c.startsWith(cat + BM_SEP);
}

/** v1.2.53: who set the bookmark's category: "auto" (auto-sort) or "user" (by hand; never changed automatically again). */
export const BM_BY = "bmCatBy";

/** Suggestions for uncategorized bookmarks, grouped by category (largest first).
 *  v1.2.53: what fits no rule goes to «Çeşitli» (v1.2.69: adult sites to «Özel»); a bookmark left uncategorized on purpose («-») is skipped. */
export function bmSuggestions<T extends { id: string; data: Pick<EntryData, "name" | "url" | "logins" | "note" | "fields"> }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    if (bmCatOf(r.data) || (r.data.fields?.[BM_FIELD] || "").trim() === "-" || r.data.fields?.[BM_BY] === "user") continue;
    const s = suggestCategory(r.data) || fallbackCategory(r.data);
    const list = groups.get(s) || [];
    list.push(r);
    groups.set(s, list);
  }
  return [...groups.entries()].sort((a, b) => (a[0] === MISC_CATEGORY ? 1 : b[0] === MISC_CATEGORY ? -1 : b[1].length - a[1].length));
}

/** v1.2.53 «Yanlış kategorileri düzelt» for bookmarks: only those the auto-sort placed, never one moved by hand. */
export function bmFixes<T extends { id: string; data: Pick<EntryData, "name" | "url" | "logins" | "note" | "fields"> }>(rows: T[]) {
  return planCategoryFixes(rows.filter((r) => r.data.fields?.[BM_BY] === "auto"), (r) => bmCatOf(r.data));
}
