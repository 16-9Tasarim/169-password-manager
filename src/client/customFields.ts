// v1.2.18: «+ Alan ekle» — fields the user adds with their own title (KEP adresi, IBAN, kapı şifresi …) on any record.
// Stored encrypted inside the record as JSON in `fields.customFields`; Ekip Merkezi carries it in the full `pm169` copy.

export type CustomField = { l: string; v: string; s?: boolean };
export const CUSTOM_KEY = "customFields";
const MAX = 40;

export function parseCustomFields(raw: string | undefined): CustomField[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((f) => f && typeof f === "object")
      .map((f) => ({ l: String(f.l ?? "").slice(0, 60), v: String(f.v ?? "").slice(0, 4000), ...(f.s ? { s: true } : {}) }))
      .slice(0, MAX);
  } catch {
    return [];
  }
}

/** Empty rows (no title and no value) are dropped; a value without a title gets «Alan». */
export function serializeCustomFields(list: CustomField[], en = false): string {
  const clean = list
    .map((f) => ({ l: f.l.replace(/\s+/g, " ").trim().slice(0, 60), v: f.v.slice(0, 4000), ...(f.s ? { s: true } : {}) }))
    .filter((f) => f.l || f.v.trim())
    .map((f) => ({ ...f, l: f.l || (en ? "Field" : "Alan") }))
    .slice(0, MAX);
  return clean.length ? JSON.stringify(clean) : "";
}

export function moveField(list: CustomField[], index: number, dir: -1 | 1): CustomField[] {
  const to = index + dir;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** One address as a single block of text for pasting into forms that are not filled automatically. */
export function addressText(fields: Record<string, string>, prefix: "" | "bill" = ""): string {
  const k = (name: string) => (prefix ? `${prefix}${name[0].toUpperCase()}${name.slice(1)}` : name);
  const line1 = (fields[k("address1")] || "").trim();
  const zipCity = [fields[k("zip")], fields[k("city")]].map((x) => (x || "").trim()).filter(Boolean).join(" ");
  const stateCountry = [fields[k("state")], fields[k("country")]].map((x) => (x || "").trim()).filter(Boolean).join(" / ");
  return [line1, [zipCity, stateCountry].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
}
