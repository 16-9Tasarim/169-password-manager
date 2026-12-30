// v1.2.69: «Favoriler / Hızlı Erişim» lists every record type as its own section (A-Z), so the categories of
// passwords, bookmarks and books never mix.
import { isBook } from "@/client/books";
import { isExpiryReminderEntry, type EntryData } from "@/client/types";

type Row = { data: Pick<EntryData, "kind" | "template" | "fields"> };

/** Section id of a record; the same ids as the menu on the left («book» sits under notes there). */
export function sectionOf(row: Row): string {
  if (isBook(row.data)) return "book";
  if (isExpiryReminderEntry(row.data)) return "expiry";
  if (row.data.kind === "memo" && (row.data.template === "wifi" || row.data.fields?.ssid)) return "wifi";
  return row.data.kind;
}

/** Types that have at least one record, by their label A-Z. */
export function typeSections(rows: Row[], label: (id: string) => string, lang = "tr") {
  const counts = new Map<string, number>();
  for (const row of rows) { const id = sectionOf(row); counts.set(id, (counts.get(id) || 0) + 1); }
  return [...counts.entries()].map(([id, n]) => ({ id, n, label: label(id) })).sort((a, b) => a.label.localeCompare(b.label, lang));
}

/** Types without password categories: bookmarks and books keep their own, cards / banks / identities have none. */
export const NO_PASSWORD_CATS = new Set(["card", "bank", "identity", "bookmark", "book"]);
