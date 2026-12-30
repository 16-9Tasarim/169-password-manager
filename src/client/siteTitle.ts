// v1.2.12 — clean record titles: the site's own name first ("Ornek Market"), not the page that was open when it was saved
// ("Kablosuz Kulaklik X200 ... - Ornek Market", "User Login | ACMEPAY", "Authenticate to Examplesoft").

import { decodeEntities, isAdultRecord } from "@/client/autoCategory";

const SEP = /\s+[-–—|•·:»]\s+|\s*[|•·»]\s*/;
const GENERIC = [
  "login", "log in", "sign in", "signin", "sign up", "signup", "register", "registration", "welcome", "account", "my account",
  "authenticate to", "authentication", "dashboard", "home", "homepage", "anasayfa", "ana sayfa", "giriş", "giriş yap", "üye girişi",
  "kullanıcı girişi", "hesabım", "hesap", "oturum aç", "kayıt ol", "üye ol", "user login", "member login", "customer login",
  "create account", "reset password", "forgot password", "şifremi unuttum", "portal", "panel", "admin", "secure login",
];
const norm = (s: string) =>
  s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");

/** Main label of a host: "www.ornekmarket.com" → "ornekmarket", "id.examplesoft.com" → "examplesoft", "x.gov.tr" → "x". */
export function hostBrand(url?: string) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  let host = "";
  try { host = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase(); } catch { return ""; }
  const parts = host.replace(/^www\d?\./, "").split(".").filter(Boolean);
  if (parts.length < 2) return parts[0] || "";
  const second = ["com", "net", "org", "gov", "edu", "co", "gen", "av", "bel", "k12", "web", "biz", "info"];
  const tld2 = parts.length >= 3 && second.includes(parts[parts.length - 2]);
  return parts[parts.length - (tld2 ? 3 : 2)] || "";
}

const isGeneric = (seg: string) => {
  const n = seg.trim().toLocaleLowerCase("tr");
  return !n || GENERIC.includes(n) || GENERIC.some((g) => n === g || n.startsWith(g + " ") && n.length - g.length < 3);
};
const stripGeneric = (seg: string) => {
  let out = seg.trim();
  for (const g of ["authenticate to", "sign in to", "log in to", "login to", "welcome to", "giriş yap", "sign in", "log in", "login"]) {
    const re = new RegExp(`^${g}\\s+`, "i");
    if (re.test(out)) out = out.replace(re, "");
  }
  return out.trim();
};
const titleCase = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

/** Suggested clean title, or null when the current one is already fine. (HTML entities are always decoded.) */


export function cleanTitle(name: string, url?: string): string | null {
  const original = String(name || "").replace(/\s+/g, " ").trim();
  const raw = decodeEntities(original);
  const decodedOnly = raw !== original ? raw : null;
  const title = raw.replace(/[\s\-–—|•·:»]+$/, "").trim();
  if (title !== raw && title && !title.split(SEP).slice(1).length) return title;
  const brand = hostBrand(url);
  const nb = norm(brand);
  const segs = title.split(SEP).map((s) => s.trim()).filter(Boolean);
  // 1) a part of the title that is the site's own name (Ornek Market ↔ ornekmarket)
  if (nb && segs.length > 1) {
    const hit = segs.find((s) => { const ns = norm(stripGeneric(s)); return ns && (ns === nb || (ns.length >= 4 && (nb.includes(ns) || ns.includes(nb)))); });
    if (hit) { const clean = stripGeneric(hit); return clean && clean !== title ? clean : decodedOnly; }
  }
  // 2) "Authenticate to Examplesoft", "Login - Site" → drop the generic words
  const kept = segs.map(stripGeneric).filter((s) => s && !isGeneric(s));
  if (segs.length > 1 && kept.length === 1) return kept[0] !== title ? kept[0] : decodedOnly;
  if (segs.length === 1 && title.length > 40 && nb && norm(title).includes(nb)) return titleCase(brand);
  if (segs.length === 1) {
    const s = stripGeneric(title);
    if (s && s !== title && !isGeneric(s)) return s;
    if (isGeneric(title) && brand) return titleCase(brand);
    return decodedOnly;
  }
  // 3) several meaningful parts, none is the site name → the site name itself when the title is long
  if (brand && title.length > 28) return titleCase(brand);
  return decodedOnly;
}

const TLD_TAIL = /\.(com\.tr|net\.tr|org\.tr|gov\.tr|co\.uk|com|net|org|io|co|app|ai|tv|me|dev|tr)$/i;

const PAGE_MAX = 40;
const SITE_MAX = 30;
/** Cut at a word end, "…" included in the limit. */
export function shortenText(text: string, max = PAGE_MAX): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s\-–—|•·:»,.;]+$/, "")}…`;
}

/** v1.2.53: a bookmark keeps its page title (it is what was saved) but the site's own name comes first:
 *  "Kablosuz Kulaklık X200 - Ornek Market" → "Ornek Market · Kablosuz Kulaklık X200", "Video - Example.com" → "Example · Video".
 *  A title that is only page clutter ("Login | Ornek") becomes the site's name. Null when it is already fine.
 *  v1.2.69: a long page title is shortened, and an adult site keeps only the site's name. */
export function bookmarkTitle(name: string, url?: string): string | null {
  const original = String(name || "").replace(/\s+/g, " ").trim();
  const title = decodeEntities(original).replace(/[\s\-–—|•·:»]+$/, "").trim();
  const brand = hostBrand(url);
  const nb = norm(brand);
  if (!nb) return title !== original && title ? title : null;
  const segs = title.split(SEP).map((s) => s.trim()).filter(Boolean);
  const isBrand = (s: string) => { const ns = norm(stripGeneric(s)); return Boolean(ns) && (ns === nb || ns === `${nb}com` || (ns.length >= 4 && (nb.includes(ns) || ns.includes(nb)))); };
  const hitIdx = segs.findIndex(isBrand);
  const own = hitIdx >= 0 ? stripGeneric(segs[hitIdx]).replace(TLD_TAIL, "") : "";
  const siteName = own && own.length <= SITE_MAX ? own : titleCase(brand);
  if (isAdultRecord({ name: title, url: url || "", logins: [], note: "" })) return siteName !== original ? siteName : null;
  const rest = segs.filter((s, i) => i !== hitIdx && !isGeneric(stripGeneric(s))).map(stripGeneric).filter(Boolean);
  const page = rest.join(" - ");
  const next = page ? `${siteName} · ${shortenText(page)}` : siteName;
  if (!next || next === original) return null;
  // already "Site · …" / "Site - …": leave it
  if (hitIdx === 0 && segs.length > 1 && siteName === own && page.length <= PAGE_MAX && original.startsWith(segs[0]) && !TLD_TAIL.test(segs[0])) return title !== original ? title : null;
  return next;
}

/**
 * v1.2.45: the record's name as shown under the account in the phone's fill list, in one style: the user name and
 * e-mail addresses are taken out ("Google Mail user@example.com" → "Google Mail"), page clutter is
 * cleaned ("Login | Ornek Muhasebe" → "Ornek Muhasebe"), and an empty result falls back to the site's own name.
 */
export function fillName(name: string, url: string | undefined, user: string) {
  let text = String(name || "").replace(/\s+/g, " ").trim();
  text = text.replace(/[^\s()<>[\]]+@[^\s()<>[\]]+\.[a-z]{2,}/gi, " ");
  // Only as a whole word: the user "ali" must not turn "Kaliteli Market" into "K teli Market".
  if (user && user.length >= 3) text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu"), " ");
  text = text.replace(/\(\s*\)|\[\s*\]|<\s*>/g, " ");
  text = text.replace(/\s+/g, " ").replace(/^[\s\-–—|•·:»,]+|[\s\-–—|•·:»,]+$/g, "").trim();
  text = cleanTitle(text, url) ?? text;
  if (text) return text;
  const brand = hostBrand(url);
  return brand ? brand.charAt(0).toLocaleUpperCase("tr") + brand.slice(1) : "";
}
