// v1.2.64: add / edit windows save when they are closed. These rules decide what «closing» has to do:
// nothing changed → just close, something typed → save it (with a sensible name if the user left it empty).
import { emptyEntry, type EntryData } from "@/client/types";

type Draft = Pick<EntryData, "name" | "kind" | "url" | "note" | "body" | "fields" | "logins"> & Partial<EntryData>;

/** Values the form puts in by itself; they are not something the user typed. */
const AUTO_FIELDS = new Set(["currency", "accountType", "idKind", "billSame", "docType", "bookStatus", "catBy"]);

function filled(key: string, raw: unknown): boolean {
  const value = String(raw ?? "").trim();
  if (!value || value === "[]" || value === "{}") return false;
  if (/^\+90\s*$/.test(value)) return false; // the ready-made phone prefix
  if (/html$/i.test(key)) return /<img/i.test(value) || Boolean(value.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim());
  return true;
}

/** Did the user type anything into a brand-new record? */
export function draftHasContent(d: Draft, readyNames: string[] = []): boolean {
  const name = d.name.trim();
  if (name && !readyNames.includes(name)) return true;
  if (d.url.trim() || d.note.trim() || d.body.trim()) return true;
  if (d.logins.some((l) => l.user.trim() || l.pass.trim() || (l.totp || "").trim() || (l.description || "").trim())) return true;
  return Object.entries(d.fields).some(([k, v]) => !AUTO_FIELDS.has(k) && filled(k, v));
}

function comparable(d: Draft): string {
  // the same key order for both sides (older records may miss a key or keep them in another order)
  const full = { ...emptyEntry(d.kind), ...d } as Record<string, unknown>;
  const rest: Record<string, unknown> = {};
  for (const key of Object.keys(full).sort()) {
    if (key === "modifiedAt" || key === "createdAt" || key === "expiresOnSafe" || key === "fields") continue;
    rest[key] = full[key];
  }
  const fields = Object.entries(d.fields).filter(([k, v]) => filled(k, v)).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([rest, fields]);
}

/** Does closing this window have something to save? */
export function draftNeedsSave(start: Draft, now: Draft, isNew: boolean, readyNames: string[] = []): boolean {
  if (isNew) return draftHasContent(now, readyNames);
  return comparable(start) !== comparable(now);
}

function hostOf(url: string): string {
  const raw = url.trim();
  if (!raw) return "";
  try { return new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, ""); } catch { return raw.slice(0, 60); }
}

/** A record saved without a name still has to be findable in the list. */
export function nameOrFallback(d: Draft, en: boolean): string {
  const name = d.name.trim();
  if (name) return name;
  const f = d.fields;
  if (d.kind === "identity") {
    const full = `${f.firstName || ""} ${f.lastName || ""}`.trim();
    if (full) return full;
  }
  if (d.template === "wifi" && f.ssid?.trim()) return f.ssid.trim();
  if (d.kind === "document" && f.fileName?.trim()) return f.fileName.trim().replace(/\.[^.]+$/, "");
  const host = hostOf(d.url);
  if (host) return host;
  const user = d.logins.find((l) => l.user.trim())?.user.trim();
  if (user) return user;
  if (d.kind === "memo" && d.template !== "wifi") return en ? "Untitled note" : "Başlıksız not";
  return en ? "Untitled record" : "Adsız kayıt";
}
