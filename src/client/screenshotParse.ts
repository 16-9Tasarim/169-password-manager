// v1.2.23: turns the text read from a screenshot (on this device) into a record: it decides what the picture is
// (card, bank account, identity, Wi-Fi, subscription / membership, or a web login) and which value goes in which field.
// Pure functions only — no network, no storage. The user always sees and confirms the result before anything is saved.
import { emptyEntry, type EntryData, type Kind } from "@/client/types";

export type ShotKind = "web" | "card" | "bank" | "identity" | "wifi" | "membership";
export type ShotField = { key: string; label: string; value: string; secret?: boolean };
export type ShotResult = { kind: ShotKind; name: string; url: string; user: string; pass: string; fields: Record<string, string>; found: ShotField[] };

export const SHOT_KIND_LABELS: Record<ShotKind, { tr: string; en: string }> = {
  web: { tr: "Web hesabı / giriş", en: "Web login" },
  card: { tr: "Kredi / banka kartı", en: "Payment card" },
  bank: { tr: "Banka hesabı", en: "Bank account" },
  identity: { tr: "Kimlik", en: "Identity" },
  wifi: { tr: "Wi-Fi", en: "Wi-Fi" },
  membership: { tr: "Süreli üyelik / abonelik", en: "Membership / subscription" },
};

const LABELS: Record<string, string> = {
  name: "Başlık", url: "Site adresi", user: "Kullanıcı adı / e-posta", pass: "Şifre",
  cardNumber: "Kart numarası", cardHolder: "Kart üzerindeki isim", cardExpiry: "Son kullanma", cvv: "CVV", issuingBank: "Banka", cardType: "Kart türü",
  iban: "IBAN", bankName: "Banka adı", holder: "Hesap sahibi", accountNo: "Hesap numarası", swift: "SWIFT / BIC", branch: "Şube", currency: "Para birimi",
  firstName: "Ad", lastName: "Soyad", motherName: "Anne adı", fatherName: "Baba adı", docNo: "Seri / belge no", gender: "Cinsiyet", idNumber: "T.C. kimlik no", birthDate: "Doğum tarihi", passportNo: "Pasaport no", email: "E-posta", phoneMobile: "Cep telefonu", address1: "Adres", membership: "Geçerlilik / bitiş tarihi",
  ssid: "Ağ adı (SSID)", password: "Wi-Fi şifresi", security: "Güvenlik türü",
  subPrice: "Ücret", subCurrency: "Para birimi", subCycle: "Ödeme sıklığı", subRenew: "Sonraki yenileme",
};
const SECRET = new Set(["pass", "password", "cvv", "cardNumber"]);

const TR_BANKS = ["Ziraat Bankası", "Halkbank", "VakıfBank", "İş Bankası", "Garanti BBVA", "Akbank", "Yapı Kredi", "QNB", "Denizbank", "TEB", "ING", "HSBC", "Şekerbank", "Fibabanka", "Odeabank", "Kuveyt Türk", "Albaraka", "Türkiye Finans", "Vakıf Katılım", "Ziraat Katılım", "Enpara", "Papara", "Burgan Bank", "Alternatifbank", "Anadolubank", "ICBC Turkey", "Emlak Katılım", "Colendi", "Param", "Tosla"];
const bankKey = (s: string) => s.toLocaleLowerCase("tr").replace(/[^a-zçğıöşü0-9]/g, "");
// Short spellings people and apps use: «Garanti», «İşbank», «YKB», «Vakıflar».
const BANK_ALIASES: [RegExp, string][] = [
  [/garanti/, "Garanti BBVA"], [/i̇?ş\s?bank|isbank|türkiye iş/, "İş Bankası"], [/yap[ıi] ?kredi|\bykb\b/, "Yapı Kredi"], [/vak[ıi]f ?bank|vak[ıi]flar/, "VakıfBank"],
  [/ziraat ?kat/, "Ziraat Katılım"], [/ziraat/, "Ziraat Bankası"], [/halk ?bank/, "Halkbank"], [/akbank/, "Akbank"], [/qnb|finansbank/, "QNB"], [/deniz ?bank/, "Denizbank"],
  [/kuveyt/, "Kuveyt Türk"], [/enpara/, "Enpara"], [/papara/, "Papara"], [/\bteb\b/, "TEB"], [/\bing\b/, "ING"], [/hsbc/, "HSBC"],
];

export function findBank(text: string): string {
  const low = text.toLocaleLowerCase("tr");
  for (const b of TR_BANKS) if (low.includes(b.toLocaleLowerCase("tr"))) return b;
  for (const [re, name] of BANK_ALIASES) if (re.test(low)) return name;
  const k = bankKey(text);
  return TR_BANKS.find((b) => k.includes(bankKey(b))) || "";
}

/** OCR often reads 0 as O, 1 as l/I, 5 as S, 8 as B inside number groups. Only fixes tokens that are mostly digits. */
export function fixDigits(token: string) {
  const digits = (token.match(/\d/g) || []).length;
  if (digits < Math.max(2, token.replace(/[\s-]/g, "").length * 0.6)) return token;
  return token.replace(/[Oo]/g, "0").replace(/[lI|]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
}

export function luhnOk(num: string) {
  const d = num.replace(/\D/g, "");
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

export function ibanOk(iban: string) {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const c of v) rem = (rem * 10 + Number(c)) % 97;
  }
  return rem === 1;
}

/** T.C. kimlik no checksum (11 digits, first not 0). */
export function tcknOk(id: string) {
  if (!/^[1-9]\d{10}$/.test(id)) return false;
  const d = id.split("").map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  if ((((odd * 7 - even) % 10) + 10) % 10 !== d[9]) return false;
  return d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

const pad = (n: string) => n.padStart(2, "0");
const TR_MONTHS: Record<string, string> = { oca: "01", jan: "01", şub: "02", sub: "02", feb: "02", mar: "03", nis: "04", apr: "04", may: "05", haz: "06", jun: "06", tem: "07", jul: "07", ağu: "08", agu: "08", aug: "08", eyl: "09", sep: "09", eki: "10", oct: "10", kas: "11", nov: "11", ara: "12", dec: "12" };

/** Every full date in a line, as YYYY-MM-DD: 31.12.2026, 31/12/2026, 2026-12-31, 31 Aralık 2026, Dec 31, 2026. */
export function datesIn(line: string): string[] {
  const out: string[] = [];
  const ok = (y: string, m: string, d: string) => {
    const Y = Number(y), M = Number(m), D = Number(d);
    if (Y >= 1900 && Y <= 2100 && M >= 1 && M <= 12 && D >= 1 && D <= 31) out.push(`${Y}-${pad(m)}-${pad(d)}`);
  };
  // v1.2.25: OCR reads digits in a date as look-alike letters (O3.O9.l988, 3O.O5.2O31): put the digits back first
  line = line.replace(/[0-9OoIlSB]{1,4}(?:[./-][0-9OoIlSB]{1,4}){2}/g, (d) => (/\d/.test(d) ? d.replace(/[Oo]/g, "0").replace(/[Il]/g, "1").replace(/S/g, "5").replace(/B/g, "8") : d));
  for (const m of line.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g)) ok(m[3], m[2], m[1]);
  for (const m of line.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) ok(m[1], m[2], m[3]);
  for (const m of line.matchAll(/\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,})\.?\s+(\d{4})\b/g)) { const mo = TR_MONTHS[m[2].toLocaleLowerCase("tr").slice(0, 3)]; if (mo) ok(m[3], mo, m[1]); }
  for (const m of line.matchAll(/\b([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})\b/g)) { const mo = TR_MONTHS[m[1].toLowerCase().slice(0, 3)]; if (mo) ok(m[3], mo, m[2]); }
  return out;
}

// JavaScript's \b does not know Turkish letters (ı, ş, ğ…): «Adı:» would never end a word. Use a letter-aware boundary.
const L = "[\\wçğıöşüÇĞİÖŞÜ]";
const WB = `(?:(?<!${L})(?=${L})|(?<=${L})(?!${L}))`;
const trb = (re: RegExp) => new RegExp(re.source.replace(/\\b/g, WB), re.flags);
const LBL_RAW = {
  user: /^(kullan[ıi]c[ıi]\s*ad[ıi]|kullan[ıi]c[ıi]|user\s*name|username|user|login|giri[şs]\s*ad[ıi]|e-?posta|e-?mail|email|mail|hesap|account)\b/i,
  pass: /^(şifre|sifre|parola|password|pass(code)?|passwd|pwd|wi-?fi\s*şifresi|anahtar|key|wpa\s*key|network\s*key|ağ\s*anahtar[ıi])\b/i,
  ssid: /^(ssid|a[ğg]\s*ad[ıi]|network(\s*name)?|wi-?fi(\s*ad[ıi]|\s*name)?|wlan|kablosuz\s*a[ğg])\b/i,
  security: /^(g[üu]venlik(\s*t[üu]r[üu])?|security(\s*type)?|şifreleme|encryption|authentication)\b/i,
  cvv: /\b(cvv2?|cvc2?|g[üu]venlik\s*kodu|security\s*code)\b/i,
  expiry: /\b(son\s*kul+an[ıi]m|skt|valid\s*(thru|through|until)|exp(iry|ires|\.)?|ge[çc]erlilik)\b/i,
  holder: /^(hesap\s*sahibi|al[ıi]c[ıi](\s*ad[ıi])?|ad\s*soyad|unvan|account\s*holder|beneficiary|kart\s*sahibi|name\s*on\s*card|cardholder)\b/i,
  accountNo: /^(hesap\s*(no|numaras[ıi])|account\s*(no|number))\b/i,
  swift: /\b(swift|bic)\b/i,
  branch: /^(şube|sube|branch)\b/i,
  surname: /^(soyad[ıi]|surname|last\s*name)\b/i,
  given: /^(ad[ıi]|given\s*name\(?s?\)?|first\s*name|isim)\b/i,
  tckn: /\b(t\.?\s*c\.?\s*kimlik|kimlik\s*no|tckn|identity\s*no|id\s*no)\b/i,
  birth: /\b(do[ğg]um\s*tarihi|date\s*of\s*birth|birth\s*date|d\.?\s*tarihi)\b/i,
  passport: /\b(pasaport\s*no|passport\s*no)\b/i,
  phone: /\b(cep|telefon|gsm|phone|mobile)\b/i,
  mother: /\b(anne\s*ad[ıi]|mother.?s\s*name)\b/i,
  father: /\b(baba\s*ad[ıi]|father.?s\s*name)\b/i,
  docNo: /\b(seri\s*no|document\s*no|belge\s*no)\b/i,
  gender: /\b(cinsiyeti?|gender)\b/i,
  address: /^(adres|address)\b/i,
  valid: /\b(ge[çc]erlilik(\s*tarihi)?|valid\s*until|date\s*of\s*expiry|biti[şs](\s*tarihi)?|son\s*ge[çc]erlilik|expires?|expiry\s*date|biti[şs]i?)\b/i,
  renew: /\b(yenileme|yenilenir|yenilenecek|renews?|renewal|next\s*(billing|payment)|sonraki\s*(ödeme|fatura|yenileme)|fatura\s*tarihi|billing\s*date)\b/i,
  sub: /(?:\b(abonelik|abone|üyelik|uyelik|subscription|membership|premium|plan[ıi]?|paket|aylık|yıllık|monthly|yearly|annual|per\s*month)\b|\/\s*(ay|yıl|mo|yr)\b)/i,
};
const LBL = Object.fromEntries(Object.entries(LBL_RAW).map(([k, re]) => [k, trb(re)])) as Record<keyof typeof LBL_RAW, RegExp>;

/** The value after a label on the same line («Şifre: abc»), or the next non-empty line when the label stands alone. */
// First pass: a real «label: value» or a label alone on its line. Second pass: the label anywhere («Wi-Fi ayarları» is a title, not a label).
function valueAfter(lines: string[], re: RegExp): string {
  return valueAfterPass(lines, re, true) || valueAfterPass(lines, re, false);
}
function valueAfterPass(lines: string[], re: RegExp, strict: boolean): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(re);
    if (!m) continue;
    const after = line.slice((m.index || 0) + m[0].length);
    if (strict && after.trim() && !/^\s*(?:\([^)]*\))?\s*(?:\/[^:=]*)?[:=]/.test(after) && !/^\s*\/\s*[A-Za-z .()'’]+$/.test(after)) continue;
    const rest = after.replace(/^[\s:=\-–—|/]+/, "").replace(/^\(?s?\)?\s*/, "").trim();
    // «Soyadı / Surname» style double labels: skip the second label word.
    const cleaned = rest
      .replace(new RegExp(`^(surname|given\\s*names?(\\(s\\))?|first\\s*name|last\\s*name|date\\s*of\\s*birth|tr\\s*identity\\s*no|identity\\s*no|document\\s*no|valid\\s*until|mother.?s\\s*name|father.?s\\s*name|issued\\s*by|gender|nationality|signature|name|no|number|numaras[ıi])(?!${L})[\\s:.]*`, "i"), "")
      .trim();
    if (cleaned) return cleaned;
    for (let j = i + 1; j < Math.min(lines.length, i + 3); j++) if (lines[j].trim()) return lines[j].trim();
  }
  return "";
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const URL_RE = /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|app|dev|co|tr|com\.tr|gov\.tr|edu\.tr|de|uk|me|tv|ai|info|biz|store|shop|online|site)(?:\/[^\s]*)?)\b/i;
const MONEY = /(?:([₺$€£])\s?(\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?))|(?:(\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(₺|TL|TRY|USD|\$|EUR|€|GBP|£))/i;
const CUR: Record<string, string> = { "₺": "TRY", tl: "TRY", try: "TRY", $: "USD", usd: "USD", "€": "EUR", eur: "EUR", "£": "GBP", gbp: "GBP" };

function prettyName(host: string) {
  const h = host.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  const base = h.split(".")[0] || h;
  return base ? base[0].toUpperCase() + base.slice(1) : ""; // brand names: «Instagram», not «İnstagram»
}

/** A Title-Case person name from an all-caps ID / card line: «ADA YILMAZ» → «Ada Yılmaz». */
import { restoreTurkish } from "./trNames";
function titleCase(s: string) {
  return s.toLocaleLowerCase("tr").replace(/(^|\s)(\S)/g, (_m, sp: string, ch: string) => sp + ch.toLocaleUpperCase("tr"));
}

const isNameLine = (s: string) => /^[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ.'-]+(\s+[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ.'-]+){1,3}$/.test(s.trim())
  && !/\b(VISA|MASTERCARD|MAESTRO|TROY|AMEX|BANK|BANKASI|CARD|KART|DEBIT|CREDIT|KREDI|VALID|THRU|PLATINUM|GOLD|CLASSIC|BUSINESS|WORLD|BONUS|AXESS|MAXIMUM|PARAF|CARDFINANS|WINGS|TÜRKİYE|CUMHURİYETİ|REPUBLIC|TURKEY|KİMLİK|IDENTITY)\b/.test(s);

// ---- v1.2.24: machine-readable zone (back of the Turkish ID card = TD1, 3×30; passport = TD3, 2×44) ----
export type Mrz = { docNo?: string; idNumber?: string; birthDate?: string; expiry?: string; sex?: string; lastName?: string; firstName?: string; passport?: boolean };
const mrzDigit = (s: string) => {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const v = c === "<" ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55;
    sum += v * w[i % 3];
  }
  return String(sum % 10);
};
/** YYMMDD → YYYY-MM-DD; a birth date in the future belongs to the 1900s, an expiry is always 20xx. */
const mrzDate = (s: string, birth: boolean) => {
  if (!/^\d{6}$/.test(s)) return "";
  const yy = Number(s.slice(0, 2)), mm = s.slice(2, 4), dd = s.slice(4, 6);
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return "";
  const nowYY = new Date().getFullYear() % 100;
  const year = birth ? (yy > nowYY ? 1900 + yy : 2000 + yy) : 2000 + yy;
  return `${year}-${mm}-${dd}`;
};
export function parseMrz(text: string): Mrz | null {
  // OCR shows «<» as «<», ««», «‹», «K<» or a space; MRZ lines are long runs of A–Z, 0–9 and «<».
  const lines = text.split("\n")
    .map((l) => l.toUpperCase().replace(/[«‹]/g, "<<").replace(/[›»]/g, "<").replace(/\s+/g, "").replace(/[^A-Z0-9<]/g, ""))
    .filter((l) => l.length >= 25 && (l.match(/</g) || []).length >= 2);
  if (!lines.length) return null;
  const out: Mrz = {};
  const fixNum = (s: string) => s.replace(/O/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
  // line with dates: YYMMDD c SEX YYMMDD c NAT
  for (const l of lines) {
    const m = l.match(/([0-9OISBZL]{6})([0-9OISBZL<])([MF<])([0-9OISBZL]{6})([0-9OISBZL<])([A-Z<]{3})/);
    if (!m) continue;
    const b = fixNum(m[1]), e = fixNum(m[4]);
    const birthOk = mrzDigit(b) === fixNum(m[2]) || m[2] === "<";
    const expOk = mrzDigit(e) === fixNum(m[5]) || m[5] === "<";
    if (birthOk) out.birthDate = mrzDate(b, true);
    if (expOk) out.expiry = mrzDate(e, false);
    if (m[3] !== "<") out.sex = m[3];
    if (out.birthDate || out.expiry) break;
  }
  // TD1 line 1: I<TUR + document no (9) + check + optional data (T.C. no). TD3 line 2 holds the doc no and T.C. no too.
  for (const l of lines) {
    const td1 = l.match(/^[IAC][A-Z<]{1,2}TUR([A-Z0-9<]{9})([0-9<])([0-9OISBZL<]{11,15})/);
    if (td1) {
      out.docNo = td1[1].replace(/<+$/, "");
      const id = fixNum(td1[3]).match(/[1-9]\d{10}/)?.[0];
      if (id && tcknOk(id)) out.idNumber = id;
    }
    if (/^P[A-Z<]TUR/.test(l)) out.passport = true;
  }
  if (!out.idNumber) for (const l of lines) { const id = fixNum(l).match(/[1-9]\d{10}/g)?.find(tcknOk); if (id) { out.idNumber = id; break; } }
  // name line: SURNAME<<GIVEN<NAMES<<<  (TD1 line 3, or TD3 line 1 after P<TUR)
  for (const l of lines) {
    const src = /^P[A-Z<]TUR/.test(l) ? l.slice(5) : l;
    const m = src.match(/^([A-Z]+(?:<[A-Z]+)*)<<([A-Z]+(?:<[A-Z]+)*)/);
    if (!m || /\d/.test(src.slice(0, m[0].length)) || /^[IAC]<?TUR/.test(l)) continue;
    // MRZ letters are plain Latin: SIMSEK is Simsek (not «Sımsek»); the front side, if read, gives the Turkish spelling
    const latin = (x: string) => x.replace(/</g, " ").trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    out.lastName = latin(m[1]);
    out.firstName = latin(m[2]);
    break;
  }
  return out.idNumber || out.birthDate || out.lastName ? out : null;
}

/** `force`: the user picked the type in the preview (or the record being edited already has one). */
export function parseScreenshotText(raw: string, force?: ShotKind): ShotResult {
  const text = raw.replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const all = lines.join("\n");
  const fields: Record<string, string> = {};
  let user = "", pass = "", url = "", name = "";

  // ---- what kind of picture is this? strongest evidence first ----
  const wifiQr = all.match(/WIFI:([^\n]*?;;)/i);
  const numericLines = lines.map((l) => l.split(/\s+/).map(fixDigits).join(" "));
  let card = "";
  for (const l of lines) {
    // a run of 13–19 digit-like characters with at least 10 real digits; O/l/I inside it are read as 0/1
    for (const m of l.matchAll(/(?<![\w])(?:[\dOolI|][ -]?){13,19}(?![\w])/g)) {
      if ((m[0].match(/\d/g) || []).length < 10) continue;
      const d = m[0].replace(/[Oo]/g, "0").replace(/[lI|]/g, "1").replace(/\D/g, "");
      // the run may swallow the expiry («4444 12/27»): try the usual card lengths from the start
      const len = [16, 15, 19, 18, 17, 14, 13].find((n) => n <= d.length && luhnOk(d.slice(0, n)));
      if (len) { card = d.slice(0, len); break; }
    }
    if (card) break;
  }
  let iban = "";
  for (const m of all.toUpperCase().replace(/O(?=\d)/g, "0").matchAll(/\bTR\s?\d{2}(?:\s?[0-9]{4}){5}\s?[0-9]{2}\b/g)) { const s = m[0].replace(/\s/g, ""); if (ibanOk(s)) { iban = s; break; } }
  if (!iban) for (const m of all.toUpperCase().matchAll(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b/g)) { const s = m[0].replace(/\s/g, ""); if (ibanOk(s)) { iban = s; break; } }
  let tckn = "";
  for (const m of numericLines.join(" ").matchAll(/\b[1-9]\d{10}\b/g)) if (tcknOk(m[0])) { tckn = m[0]; break; }
  const mrz = parseMrz(text);
  if (!tckn && mrz?.idNumber) tckn = mrz.idNumber;
  const idHints = /(t\.?\s*c\.?\s*kimlik|kimlik\s*kart|nüfus|nufus|identity\s*card|republic\s*of\s*turkey|türkiye\s*cumhuriyeti|pasaport|passport|ehliyet|sürücü\s*belgesi|driving\s*licen[cs]e)/i.test(all);
  const wifiHints = Boolean(wifiQr) || /(\bssid\b|wi-?fi|wlan|kablosuz|wpa2?|wpa3|network\s*key|ağ\s*ad[ıi])/i.test(all);
  const subHints = LBL.sub.test(all) && (Boolean(all.match(MONEY)) || datesIn(all).length > 0 || LBL.renew.test(all));

  let kind: ShotKind = "web";
  if (card) kind = "card";
  else if (iban) kind = "bank";
  else if (tckn || idHints || mrz) kind = "identity";
  else if (wifiHints) kind = "wifi";
  else if (subHints) kind = "membership";
  if (force) kind = force;

  const email = all.match(EMAIL)?.[0] || "";
  const urlMatch = all.replace(EMAIL, " ").match(URL_RE)?.[1] || "";

  if (kind === "card") {
    fields.cardNumber = card.replace(/(\d{4})(?=\d)/g, "$1 ");
    const exp = lines.map((l) => l.match(/\b(0[1-9]|1[0-2])\s?[/.-]\s?(\d{2}|20\d{2})\b/)).find(Boolean);
    if (exp) fields.cardExpiry = `${exp[1]}/${exp[2].slice(-2)}`;
    const cvvLine = valueAfter(lines, LBL.cvv) || (lines.find((l) => LBL.cvv.test(l)) || "");
    const cvv = cvvLine.match(/\b\d{3,4}\b/)?.[0];
    if (cvv) fields.cvv = cvv;
    const holder = valueAfter(lines, LBL.holder) || lines.find(isNameLine) || "";
    if (holder && !/\d/.test(holder)) fields.cardHolder = holder.toLocaleUpperCase("tr");
    const bank = findBank(all);
    if (bank) fields.issuingBank = bank;
    const net = /^4/.test(card) ? "Visa" : /^(5[1-5]|2[2-7])/.test(card) ? "Mastercard" : /^3[47]/.test(card) ? "Amex" : /^9792/.test(card) ? "Troy" : "";
    if (net) fields.cardType = net;
    name = [bank, net].filter(Boolean).join(" ") || "Kart";
  } else if (kind === "bank") {
    fields.iban = iban.replace(/(.{4})(?=.)/g, "$1 ");
    const bank = findBank(all);
    if (bank) fields.bankName = bank;
    const holder = valueAfter(lines, LBL.holder);
    if (holder && !/\d{4}/.test(holder)) fields.holder = holder;
    const acc = valueAfter(lines, LBL.accountNo).match(/[\d-]{5,}/)?.[0];
    if (acc) fields.accountNo = acc;
    const swift = all.match(/\b[A-Z]{4}TR[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b/)?.[0] || valueAfter(lines, LBL.swift).match(/\b[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b/)?.[0];
    if (swift) fields.swift = swift;
    const branch = valueAfter(lines, LBL.branch);
    if (branch) fields.branch = branch;
    const cur = /\b(USD|EUR|GBP|CHF)\b/i.exec(all)?.[1]?.toUpperCase() || (/\b(altın|xau)\b/i.test(all) ? "XAU" : "");
    if (cur) fields.currency = cur;
    name = [bank || "Banka", fields.holder].filter(Boolean).join(" — ");
  } else if (kind === "identity") {
    if (tckn) fields.idNumber = tckn;
    const last = valueAfter(lines, LBL.surname);
    const first = valueAfter(lines, LBL.given);
    if (first && !/\d/.test(first)) fields.firstName = titleCase(first);
    if (last && !/\d/.test(last)) fields.lastName = titleCase(last);
    // v1.2.24: in a photo the «Soyadı / Surname» label is often mid-line with background noise around it; the name is
    // the capitalised word(s) on the next line («ği ŞİMŞEK hy,» → ŞİMŞEK). This wins over a same-line guess.
    const capsBelow = (re: RegExp) => {
      const i = lines.findIndex((l) => re.test(l));
      if (i < 0) return "";
      for (let j = i + 1; j < Math.min(lines.length, i + 3); j++) {
        if (/\d{2}[./]\d{2}/.test(lines[j]) || /(do[ğg]um|birth|surname|given|soyad|(?<![a-zçğıöşü])ad[ıi]\s*[:/]|anne|baba|mother|father)/i.test(lines[j])) break;
        const words = lines[j].match(/(?<![A-Za-zÇĞİÖŞÜçğıöşü])[A-ZÇĞİÖŞÜ]{2,}(?![A-Za-zÇĞİÖŞÜçğıöşü])/g) || [];
        if (words.length) return words.join(" ");
      }
      return "";
    };
    const lastBelow = capsBelow(/(soyad[ıi]|surname)/i), firstBelow = capsBelow(/(given\s*name|(?<!(anne|baba)\s*)(?<![a-zçğıöşü])ad[ıi]\s*\/)/i);
    if (lastBelow) fields.lastName = titleCase(lastBelow);
    if (firstBelow) fields.firstName = titleCase(firstBelow);
    if (!fields.firstName && !fields.lastName && tckn) {
      // v1.2.24: the small «Soyadı / Adı» labels are often unreadable in a phone photo. On a Turkish ID card the
      // surname and then the given name follow the T.C. number, before the birth date: take the capitalised words there.
      const start = lines.findIndex((l) => l.replace(/\s/g, "").includes(tckn));
      const caps: string[] = [];
      for (let i = start + 1; i > 0 && i < lines.length && caps.length < 2; i++) {
        if (datesIn(lines[i]).length || /\d{2}[./]\d{2}/.test(lines[i])) break;
        const words = (lines[i].match(/[A-ZÇĞİÖŞÜ]{3,}/g) || []).filter((w) => !/^(REPUBLIC|TURKEY|IDENTITY|CARD|KİMLİK|KARTI|TÜRKİYE|CUMHURİYETİ|SURNAME|GIVEN|NAME|DATE|BIRTH|SOYADI|ADI)$/.test(w));
        const word = words.sort((a, b) => b.length - a.length)[0];
        if (word) caps.push(word);
      }
      if (caps[0]) fields.lastName = titleCase(caps[0]);
      if (caps[1]) fields.firstName = titleCase(caps[1]);
    }
    // v1.2.24: the back of the card (or a passport) — the machine-readable lines are checksum-verified.
    // They have no Turkish letters (ŞİMŞEK → SIMSEK), so a name already read from the front wins when it is the same name.
    if (mrz) {
      const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").toLowerCase();
      if (mrz.lastName && (!fields.lastName || fold(fields.lastName) !== fold(mrz.lastName))) fields.lastName = mrz.lastName;
      if (mrz.firstName && (!fields.firstName || fold(fields.firstName) !== fold(mrz.firstName))) fields.firstName = mrz.firstName;
      if (mrz.idNumber) fields.idNumber = mrz.idNumber;
      if (mrz.docNo) fields.docNo = mrz.docNo;
      if (mrz.sex) fields.gender = mrz.sex === "F" ? "K / F" : "E / M";
    }
    if (!fields.firstName && !fields.lastName) {
      const nl = lines.find(isNameLine);
      if (nl) { const parts = nl.trim().split(/\s+/); fields.lastName = titleCase(parts.pop() || ""); fields.firstName = titleCase(parts.join(" ")); }
    }
    const birth = datesIn(valueAfter(lines, LBL.birth))[0] || mrz?.birthDate;
    if (birth) fields.birthDate = birth;
    const nameOnly = (s: string) => (/\d/.test(s) || s.length > 40 ? "" : titleCase(s.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü\s]/g, "").trim()));
    const mother = nameOnly(capsBelow(LBL.mother) || valueAfter(lines, LBL.mother)), father = nameOnly(capsBelow(LBL.father) || valueAfter(lines, LBL.father));
    if (mother) fields.motherName = mother;
    if (father) fields.fatherName = father;
    // Turkish ID card serial: letter, 2 digits, letter, 5 digits (X10Y20304); gender «E / M» or «K / F» under its label
    if (!fields.docNo) { const ser = all.toUpperCase().match(/(?<![A-Z0-9])[A-Z][0-9O]{2}[A-Z][0-9O]{5}(?![A-Z0-9])/)?.[0]; if (ser) fields.docNo = ser[0] + ser.slice(1, 3).replace(/O/g, "0") + ser[3] + ser.slice(4).replace(/O/g, "0"); }
    if (!fields.gender) {
      const gi = lines.findIndex((l) => LBL.gender.test(l));
      const g = gi >= 0 ? [lines[gi], lines[gi + 1] || ""].join(" ").match(/(?<![A-Za-z])([EK])\s*\/\s*([MF])(?![A-Za-z])/) : null;
      if (g) fields.gender = g[1] === "K" ? "K / F" : "E / M";
    }
    if (!fields.docNo) { const doc = valueAfter(lines, LBL.docNo).replace(/\s/g, "").match(/^[A-Z0-9]{6,12}/)?.[0]; if (doc && /\d/.test(doc)) fields.docNo = doc; }
    if (!fields.gender) { const g = valueAfter(lines, LBL.gender); if (/^[EK]\s*\/\s*[MF]\b/.test(g)) fields.gender = g.startsWith("K") ? "K / F" : "E / M"; }
    const validLine = lines.find((l) => LBL.valid.test(l) && !LBL.birth.test(l));
    const valid = validLine ? (datesIn(validLine)[0] || datesIn(valueAfter([validLine, ...lines.slice(lines.indexOf(validLine) + 1)], LBL.valid))[0]) : "";
    const allDates = datesIn(all).sort();
    if (valid) fields.membership = valid;
    else if (mrz?.expiry) fields.membership = mrz.expiry;
    else if (allDates.length > 1 && allDates[allDates.length - 1] > new Date().toISOString().slice(0, 10)) fields.membership = allDates[allDates.length - 1];
    if (!fields.birthDate && allDates.length && allDates[0] < "2015-01-01") fields.birthDate = allDates[0];
    const passport = valueAfter(lines, LBL.passport).match(/\b[A-Z]{1,2}\d{6,8}\b/)?.[0] || (/(pasaport|passport)/i.test(all) ? all.match(/\b[A-Z]\d{8}\b|\bU\d{8}\b/)?.[0] : "");
    if (passport) fields.passportNo = passport;
    if (email) fields.email = email;
    const phone = all.match(/(?:\+?90[\s-]?)?\(?0?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/)?.[0];
    if (phone) { const d = phone.replace(/\D/g, "").replace(/^90/, "").replace(/^0/, ""); if (d.length === 10) fields.phoneMobile = `+90 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}`; }
    const addr = valueAfter(lines, LBL.address);
    if (addr) fields.address1 = addr;
    // v1.2.25: Turkish letters back for names read without them (back side «CAGLA» → Çağla, OCR «Elıf» → Elif)
    for (const k of ["firstName", "lastName", "motherName", "fatherName"]) if (fields[k]) fields[k] = restoreTurkish(fields[k]);
    if (mrz?.passport && fields.docNo && !fields.passportNo) { fields.passportNo = fields.docNo; delete fields.docNo; }
    name = [fields.firstName, fields.lastName].filter(Boolean).join(" ") || (/(pasaport|passport)/i.test(all) || mrz?.passport ? "Pasaport" : "Kimlik");
  } else if (kind === "wifi") {
    if (wifiQr) {
      const q = wifiQr[1];
      const get = (k: string) => (q.match(new RegExp(`(?:^|;)${k}:((?:\\\\.|[^;])*)`)) || [])[1]?.replace(/\\(.)/g, "$1") || "";
      fields.ssid = get("S"); fields.password = get("P"); fields.security = get("T");
    }
    fields.ssid ||= valueAfter(lines, LBL.ssid).replace(/^[:\s]+/, "");
    fields.password ||= valueAfter(lines, LBL.pass);
    const sec = fields.security || valueAfter(lines, LBL.security) || all.match(/\bWPA3|WPA2(?:-Personal|-PSK)?|WPA|WEP\b/i)?.[0] || "";
    if (sec) fields.security = sec.toUpperCase().startsWith("WPA") || sec.toUpperCase() === "WEP" ? sec.toUpperCase() : sec;
    for (const k of Object.keys(fields)) if (!fields[k]) delete fields[k];
    name = fields.ssid || "Wi-Fi";
  } else {
    // web login, possibly with a subscription / membership (fee, renewal, end date)
    user = valueAfter(lines, LBL.user) || email;
    if (user && EMAIL.test(user)) user = user.match(EMAIL)![0];
    pass = valueAfter(lines, LBL.pass);
    if (/^[•*●·.]+$/.test(pass)) pass = ""; // masked on screen — nothing to read
    url = urlMatch;
    if (kind === "membership") {
      let money: RegExpMatchArray | null = all.match(MONEY);
      if (!money) {
        // OCR rarely knows «₺»: it comes back as «H», «t», «#»… Take a price-looking number on a line about the fee or period.
        const feeLine = lines.find((l) => /(\/\s*(ay|yıl|mo|yr|month|year)|aylık|yıllık|monthly|yearly|ücret|fiyat|tutar|price|fee)/i.test(l) && /\d+[.,]\d{2}\b/.test(l));
        const amt = feeLine?.match(/(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+[.,]\d{2})\b/);
        if (amt) money = Object.assign([amt[0], "₺", amt[1], undefined, undefined], { index: 0, input: feeLine }) as unknown as RegExpMatchArray;
      }
      if (money) {
        const amount = (money[2] || money[3] || "").replace(/\s/g, "");
        const sym = (money[1] || money[4] || "").toLowerCase();
        fields.subPrice = amount.replace(/\.(?=\d{3}\b)/g, "").replace(/,(?=\d{3}\b)/g, "");
        fields.subCurrency = CUR[sym] || "TRY";
      }
      fields.subCycle = /(yıllık|yillik|yearly|annual|per\s*year|\/\s*yıl|\/yr|yılda)/i.test(all) ? "year" : "month";
      const renewLine = lines.find((l) => LBL.renew.test(l));
      const renew = renewLine ? datesIn(renewLine)[0] || datesIn(valueAfter(lines, LBL.renew))[0] : "";
      if (renew) fields.subRenew = renew;
      const endLine = lines.find((l) => LBL.valid.test(l) && !LBL.renew.test(l));
      const end = endLine ? datesIn(endLine)[0] || datesIn(valueAfter(lines, LBL.valid))[0] : "";
      const dates = datesIn(all).sort();
      fields.membership = end || renew || dates[dates.length - 1] || "";
      if (!fields.membership) delete fields.membership;
      if (!money) { delete fields.subCycle; }
    }
    const brand = lines.find((l) => /^[A-Za-zÇĞİÖŞÜçğıöşü0-9+ .&'-]{2,30}$/.test(l) && !LBL.user.test(l) && !LBL.pass.test(l) && !LBL.sub.test(l) && !LBL.renew.test(l) && !/\d{2}/.test(l) && !/^(giriş|log ?in|sign ?in|oturum aç|hesabım|my account|ayarlar|settings)$/i.test(l));
    name = url ? prettyName(url) : brand || (kind === "membership" ? "Üyelik" : "Giriş");
    // v1.2.24: nothing usable read (no site, user, password or fee) → no made-up title from noise
    if (!url && !user && !pass && !Object.keys(fields).length) name = "";
  }

  const found: ShotField[] = [];
  const push = (key: string, value: string) => { if (value) found.push({ key, label: LABELS[key] || key, value, secret: SECRET.has(key) }); };
  push("name", name);
  if (kind === "web" || kind === "membership") { push("url", url); push("user", user); push("pass", pass); }
  for (const [k, val] of Object.entries(fields)) push(k, val);
  return { kind, name, url, user, pass, fields, found };
}

/** Applies a (possibly user-edited) result to a record: fills only empty fields of an existing draft, everything on a new one. */
/** v1.2.24: values in the record that the picture reads differently (front vs back of an ID, or an older entry).
 *  Letters without Turkish accents count as the same (ŞİMŞEK on the front = SIMSEK on the back). */
export function shotConflicts(base: EntryData | null, shot: ShotResult): Record<string, string> {
  if (!base) return {};
  const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[\s.\-/]/g, "").toLowerCase();
  const out: Record<string, string> = {};
  for (const f of shot.found) {
    const cur = (f.key === "name" ? base.name : f.key === "url" ? base.url : f.key === "user" ? base.logins[0]?.user : f.key === "pass" ? base.logins[0]?.pass : base.fields[f.key]) || "";
    if (!cur.trim() || (f.key === "name" && /^(kimlik|pasaport)$/i.test(cur.trim()))) continue;
    if (fold(cur) !== fold(f.value) && !checkedFix(f.key, cur, f.value)) out[f.key] = cur;
  }
  return out;
}
/** v1.2.25: a number with its own check digit — when the saved one fails the check and the new one passes, the new one is right. */
const checkedFix = (key: string, cur: string, next: string) => {
  const ok = key === "idNumber" ? tcknOk : key === "cardNumber" ? (s: string) => luhnOk(s.replace(/\D/g, "")) : key === "iban" ? (s: string) => ibanOk(s.replace(/\s/g, "").toUpperCase()) : null;
  return Boolean(ok && !ok(cur) && ok(next));
};
export function shotFixes(base: EntryData | null, shot: ShotResult): Set<string> {
  if (!base) return new Set();
  return new Set(shot.found.filter((f) => base.fields[f.key] && checkedFix(f.key, base.fields[f.key], f.value)).map((f) => f.key));
}
/** Values already in the record that are the same as what the picture shows (nothing to do for them). */
export function shotSame(base: EntryData | null, shot: ShotResult): Set<string> {
  if (!base) return new Set();
  const conflicts = shotConflicts(base, shot);
  const fixes = shotFixes(base, shot);
  return new Set(shot.found.filter((f) => !(f.key in conflicts) && !fixes.has(f.key) && ((f.key === "name" ? (/^(kimlik|pasaport)$/i.test(base.name.trim()) ? "" : base.name) : f.key === "url" ? base.url : f.key === "user" ? base.logins[0]?.user : f.key === "pass" ? base.logins[0]?.pass : base.fields[f.key]) || "").trim()).map((f) => f.key));
}

/** `replace`: keys whose existing value the user chose to overwrite with the one read from the picture. */
export function applyShot(base: EntryData | null, shot: ShotResult, picked: Set<string>, values: Record<string, string>, replace: Set<string> = new Set()): EntryData {
  const kindOf: Record<ShotKind, Kind> = { web: "web", membership: "web", card: "card", bank: "bank", identity: "identity", wifi: "memo" };
  const data: EntryData = base ? { ...base, fields: { ...base.fields }, logins: base.logins.map((l) => ({ ...l })) } : emptyEntry(kindOf[shot.kind]);
  if (!base && shot.kind === "wifi") data.template = "wifi";
  const val = (k: string) => (picked.has(k) ? (values[k] ?? "").trim() : "");
  let key = "";
  const keep = (cur: string | undefined, next: string) => (base && (cur || "").trim() && !replace.has(key) ? cur || "" : next || cur || "");
  key = "name";
  if (val("name")) data.name = base && /^(kimlik|pasaport)$/i.test((data.name || "").trim()) ? val("name") : keep(data.name, val("name"));
  key = "url";
  if (val("url")) data.url = keep(data.url, /^https?:\/\//.test(val("url")) ? val("url") : `https://${val("url")}`);
  if ((val("user") || val("pass")) && (data.kind === "web" || data.kind === "app" || data.kind === "passkey")) {
    if (!data.logins.length) data.logins = emptyEntry("web").logins;
    const l = data.logins[0];
    key = "user";
    if (val("user")) l.user = keep(l.user, val("user"));
    key = "pass";
    if (val("pass")) l.pass = keep(l.pass, val("pass"));
  }
  for (const k of Object.keys(shot.fields)) { key = k; if (val(k)) data.fields[k] = keep(data.fields[k], val(k)); }
  return data;
}

// Dates are stored as YYYY-MM-DD but shown to the user as GG.AA.YYYY in the preview.
export const SHOT_DATE_KEYS = new Set(["birthDate", "membership", "subRenew"]);
export const toTrDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);
export const fromTrDate = (s: string) => datesIn(s.trim())[0] || s.trim();
/** v1.2.24: how useful a reading is — used to pick the best orientation of a sideways / upside-down photo. */
export function shotScore(text: string): number {
  const r = parseScreenshotText(text);
  const useful = r.found.filter((f) => f.key !== "name").length;
  const strong = r.fields.cardNumber || r.fields.iban || r.fields.idNumber ? 3 : 0;
  // real words read (not noise) break ties between two poor readings
  const words = (text.match(/[A-Za-zÇĞİÖŞÜçğıöşü]{4,}/g) || []).length;
  return useful + strong + (r.kind !== "web" ? 1 : 0) + Math.min(words, 40) / 100;
}