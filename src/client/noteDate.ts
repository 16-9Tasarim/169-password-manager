// v1.2.18: find an end date written inside a note / comment ("5 Ağustos 2027 tarihine kadar", "05.08.2027",
// "2027-08-05") so the detail view can offer «Bu tarihi bitiş tarihi olarak kaydet». On-device only.

const MONTHS: Record<string, number> = {
  ocak: 1, şubat: 2, subat: 2, mart: 3, nisan: 4, mayıs: 5, mayis: 5, haziran: 6, temmuz: 7, ağustos: 8, agustos: 8,
  eylül: 9, eylul: 9, ekim: 10, kasım: 11, kasim: 11, aralık: 12, aralik: 12,
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** All dates found in the text, in order of appearance (ISO yyyy-mm-dd). */
export function datesInText(text: string): string[] {
  const src = String(text || "").toLocaleLowerCase("tr");
  const found: { at: number; iso: string }[] = [];
  const named = /(\d{1,2})\s*\.?\s*([a-zçğıöşü]+)\s*,?\s*(\d{4})/g;
  for (let m = named.exec(src); m; m = named.exec(src)) {
    const mon = MONTHS[m[2]];
    const v = mon ? iso(Number(m[3]), mon, Number(m[1])) : null;
    if (v) found.push({ at: m.index, iso: v });
  }
  const numeric = /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/g;
  for (let m = numeric.exec(src); m; m = numeric.exec(src)) {
    const v = iso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (v) found.push({ at: m.index, iso: v });
  }
  const isoRe = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  for (let m = isoRe.exec(src); m; m = isoRe.exec(src)) {
    const v = iso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (v) found.push({ at: m.index, iso: v });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.iso).filter((v, i, all) => all.indexOf(v) === i);
}

/** The date to suggest as the end date: the first one that is not long past (from 30 days ago on). */
export function suggestedEndDate(text: string, today = new Date()): string | null {
  const floor = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - 30 * 86_400_000).toISOString().slice(0, 10);
  return datesInText(text).find((d) => d >= floor) || null;
}

/** «auth.services.adobe.com/tr_TR/…» — long addresses shortened for display only. */
export function shortUrl(url: string, max = 48): string {
  const raw = String(url || "").trim();
  if (raw.length <= max) return raw;
  let host = "", path = "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    host = u.hostname.replace(/^www\./, "");
    path = u.pathname.split("/").filter(Boolean)[0] || "";
  } catch {
    return `${raw.slice(0, max - 1)}…`;
  }
  const out = path ? `${host}/${path}/…` : `${host}/…`;
  return out.length <= max + 10 ? out : `${host}/…`;
}
