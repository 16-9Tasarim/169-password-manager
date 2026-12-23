export type AddressSuggestion = {
  label: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  country: string;
};

export type AddressHint = { city?: string; state?: string };

type PhotonFeature = {
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
};

export type NormalizedAddressQuery = {
  /** Query sent to the geocoder (unit suffixes removed, "no 72" -> "72"). */
  query: string;
  /** Same query without the house number (fallback when numbered query is weak). */
  streetOnly: string;
  houseNumber: string;
  /** Unit suffix preserved from user input, e.g. "Daire: 5", "Kat: 3". */
  suffix: string;
};

const UNIT_PATTERNS: { re: RegExp; label: (m: RegExpMatchArray) => string }[] = [
  { re: /(?:^|[\s,])i[çc]\s*kap[ıi]\s*(?:no)?[:.\s]*(\d+\s*[a-zA-Z]?)(?=$|[\s,])/iu, label: (m) => `İç Kapı No: ${m[1].trim()}` },
  { re: /(?:^|[\s,])daire(?:\s*no)?[:.\s]*(\d+\s*[a-zA-Z]?)(?=$|[\s,])/iu, label: (m) => `Daire: ${m[1].trim()}` },
  { re: /(?:^|[\s,])d[:.\s]+(\d+\s*[a-zA-Z]?)(?=$|[\s,])/iu, label: (m) => `Daire: ${m[1].trim()}` },
  { re: /(?:^|[\s,])d:(\d+[a-zA-Z]?)(?=$|[\s,])/iu, label: (m) => `Daire: ${m[1].trim()}` },
  { re: /(?:^|[\s,])kat[:.\s]*(-?\d+)(?=$|[\s,])/iu, label: (m) => `Kat: ${m[1].trim()}` },
  { re: /(?:^|[\s,])k[:.\s]+(-?\d+)(?=$|[\s,])/iu, label: (m) => `Kat: ${m[1].trim()}` },
  { re: /(?:^|[\s,])k:(-?\d+)(?=$|[\s,])/iu, label: (m) => `Kat: ${m[1].trim()}` },
  { re: /(?:^|[\s,])blok[:.\s]*([a-zA-Z0-9]+)(?=$|[\s,])/iu, label: (m) => `Blok: ${m[1].toLocaleUpperCase("tr-TR")}` },
];

/** Extract apartment / floor / block suffixes so geocoders don't choke on them. */
export function extractUnitSuffix(input: string): { base: string; suffix: string } {
  let base = ` ${String(input || "")} `;
  const found: string[] = [];
  for (const { re, label } of UNIT_PATTERNS) {
    const m = base.match(re);
    if (m) {
      found.push(label(m));
      base = base.replace(re, " ");
    }
  }
  // Trailing bare "daire", "kat", "blok" while the user is still typing the number.
  base = base.replace(/(?:^|[\s,])(?:daire|kat|blok|i[çc]\s*kap[ıi])\s*[:.]?\s*$/iu, " ");
  base = base.replace(/(?:^|[\s,])apt\.?(?=$|[\s,])/giu, " ");
  base = base.replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, "");
  return { base, suffix: found.join(" ") };
}

/** Normalize a Turkish address for geocoder search and remember house no + unit suffix. */
export function normalizeTurkishAddressQuery(input: string): NormalizedAddressQuery {
  const { base, suffix } = extractUnitSuffix(input);
  let houseNumber = "";
  let query = base;
  const noMatch = base.match(/(?:^|[\s,])(?:no|numara)[:.\s]*(\d+\s*(?:[\/\-]\s*[\da-zA-Z]+)?\s*[a-zA-Z]?)(?=$|[\s,])/iu);
  if (noMatch) {
    houseNumber = noMatch[1].replace(/\s+/g, "");
    query = base.replace(noMatch[0], ` ${houseNumber} `);
  } else {
    const tail = base.match(/(?:^|\s)(\d+(?:[\/\-][\da-zA-Z]+)?[a-zA-Z]?)\s*$/u);
    if (tail) houseNumber = tail[1];
  }
  query = query.replace(/\s+/g, " ").trim();
  let streetOnly = query;
  if (houseNumber) {
    const escaped = houseNumber.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    streetOnly = query.replace(new RegExp(`(?:^|\\s)${escaped}\\s*$`, "u"), "").trim() || query;
  }
  return { query, streetOnly, houseNumber, suffix };
}

function foldTr(text: string): string {
  return String(text || "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STREET_WORDS = new Set(["caddesi", "cad", "cd", "sokak", "sok", "sk", "bulvari", "bulvar", "blv", "mahallesi", "mah"]);

function streetTokens(query: string): string[] {
  return foldTr(query)
    .split(" ")
    .filter((t) => t && !STREET_WORDS.has(t) && !/^\d/.test(t));
}

export function parsePhotonFeatures(features: unknown[]): AddressSuggestion[] {
  if (!Array.isArray(features)) return [];
  const out: AddressSuggestion[] = [];
  const seen = new Set<string>();
  for (const raw of features) {
    if (!raw || typeof raw !== "object") continue;
    const p = (raw as PhotonFeature).properties;
    if (!p || typeof p !== "object") continue;
    if (p.country && !/t[üu]rkiye|turkey/i.test(p.country)) continue;
    const streetLine = [p.street || p.name || "", p.housenumber || ""].filter(Boolean).join(" ").trim();
    const district = p.district || p.locality || "";
    const addressParts = [streetLine, district].filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx);
    const address = addressParts.join(", ");
    // Photon in Turkey: state = il, city/county = ilçe.
    const il = String(p.state || "").trim();
    const ilce = String(p.city || p.county || "").trim();
    const city = il || ilce;
    const ilceTr = ilce === "Istanbul" ? "İstanbul" : ilce;
    const state = ilceTr && ilceTr !== il ? ilceTr : String(p.county && p.county !== ilce ? p.county : "").trim();
    const zip = String(p.postcode || "").trim();
    const country = p.country ? (/turkey/i.test(p.country) ? "Türkiye" : String(p.country).trim()) : "";
    const label = [address || p.name || "", state && state !== city ? state : "", city, zip, country]
      .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
      .join(", ");
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, address: address || String(p.name || "").trim(), city, state, zip, country });
  }
  return out;
}

type NominatimRow = {
  display_name?: string;
  name?: string;
  address?: Record<string, string>;
};

export function parseNominatimResults(rows: unknown): AddressSuggestion[] {
  if (!Array.isArray(rows)) return [];
  const out: AddressSuggestion[] = [];
  for (const raw of rows as NominatimRow[]) {
    if (!raw || typeof raw !== "object") continue;
    const a = raw.address || {};
    const road = a.road || a.pedestrian || a.highway || raw.name || "";
    const nameIsRoad = raw.name && road && raw.name === road;
    const place = raw.name && !nameIsRoad && raw.name !== road ? raw.name : "";
    const mahalle = a.neighbourhood && /mahalle/i.test(a.neighbourhood) ? a.neighbourhood : a.suburb || a.neighbourhood || a.quarter || "";
    const streetLine = [road, a.house_number || ""].filter(Boolean).join(" ");
    const address = [place, streetLine, mahalle].filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx).join(", ");
    const city = String(a.province || a.state || a.city || "").trim();
    const state = String(a.town || a.city_district || a.county || a.district || (a.city && a.city !== city ? a.city : "")).trim();
    const zip = String(a.postcode || "").trim();
    const country = String(a.country || "Türkiye").trim();
    if (!address && !raw.display_name) continue;
    out.push({ label: raw.display_name || address, address: address || String(raw.display_name || ""), city, state: state === city ? "" : state, zip, country });
  }
  return out;
}

function dedupeKey(s: AddressSuggestion): string {
  return foldTr([s.address, s.state, s.city, s.zip].join("|"));
}

export function rankAddressSuggestions(rows: AddressSuggestion[], norm: NormalizedAddressQuery, hint: AddressHint = {}): AddressSuggestion[] {
  const tokens = streetTokens(norm.streetOnly || norm.query);
  const wantIl = foldTr(hint.city || "");
  const wantIlce = foldTr(hint.state || "");
  const scored = rows.map((row, index) => {
    const hay = foldTr(`${row.address} ${row.label}`);
    let score = 0;
    let hits = 0;
    for (const t of tokens) {
      if (hay.includes(t)) hits++;
    }
    score += tokens.length ? (hits / tokens.length) * 100 : 0;
    if (wantIlce && foldTr(`${row.state} ${row.label}`).includes(wantIlce)) score += 30;
    if (wantIl && foldTr(`${row.city} ${row.label}`).includes(wantIl)) score += 20;
    if (!wantIl && foldTr(row.city) === "istanbul") score += 5;
    if (row.zip) score += 2;
    return { row, score, hits, index };
  });
  const strong = tokens.length ? scored.filter((s) => s.hits > 0) : scored;
  const pool = strong.length ? strong : scored;
  pool.sort((a, b) => b.score - a.score || a.index - b.index);
  const seen = new Set<string>();
  const out: AddressSuggestion[] = [];
  for (const { row } of pool) {
    const key = dedupeKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out.slice(0, 8);
}

function withHint(query: string, hint: AddressHint): string {
  const folded = foldTr(query);
  const extra: string[] = [];
  for (const part of [hint.state, hint.city]) {
    const p = String(part || "").trim();
    if (p && !folded.includes(foldTr(p))) extra.push(p);
  }
  return [query, ...extra].join(", ");
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  return res.json();
}

async function nominatim(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  try {
    const data = await fetchJson(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=tr&accept-language=tr&limit=8&q=${encodeURIComponent(query)}`,
      signal,
    );
    return parseNominatimResults(data);
  } catch {
    return [];
  }
}

async function photon(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  try {
    const data = (await fetchJson(
      `https://photon.komoot.io/api/?lat=41.0082&lon=28.9784&limit=8&q=${encodeURIComponent(query)}`,
      signal,
    )) as { features?: unknown[] } | null;
    return parsePhotonFeatures(data?.features || []);
  } catch {
    return [];
  }
}

/** Append the user's house number (if the result has none) and preserved unit suffix. */
export function composeSelectedAddress(s: AddressSuggestion, norm: NormalizedAddressQuery): string {
  let address = String(s.address || "").trim();
  if (norm.houseNumber) {
    const first = address.split(",")[0] || "";
    if (!/\d/.test(first)) {
      const parts = address.split(",");
      parts[0] = `${first.trim()} No: ${norm.houseNumber}`;
      address = parts.join(",");
    }
  }
  if (norm.suffix) address = `${address} ${norm.suffix}`.trim();
  return address;
}

export async function searchAddressSuggestions(query: string, signal?: AbortSignal, hint: AddressHint = {}): Promise<AddressSuggestion[]> {
  const norm = normalizeTurkishAddressQuery(query);
  if (norm.query.length < 3) return [];
  const primary = withHint(norm.query, hint);
  let rows = await nominatim(primary, signal);
  if (signal?.aborted) return [];
  if (rows.length < 2 && norm.streetOnly && norm.streetOnly !== norm.query) {
    const more = await nominatim(withHint(norm.streetOnly, hint), signal);
    rows = [...rows, ...more];
  }
  if (signal?.aborted) return [];
  let ranked = rankAddressSuggestions(rows, norm, hint);
  if (ranked.length < 3) {
    const extra = await photon(withHint(norm.streetOnly || norm.query, hint), signal);
    ranked = rankAddressSuggestions([...ranked, ...extra], norm, hint);
  }
  return ranked;
}
