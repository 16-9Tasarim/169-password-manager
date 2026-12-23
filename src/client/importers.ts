import { emptyEntry, emptyLogin, normalizeEntry, type EntryData, type Kind } from "@/client/types";
import { parseStickyExport } from "@/client/stickyImport";

export const IMPORT_FORMATS = [
  "chrome",
  "edge",
  "opera",
  "safari",
  "firefox",
  "google",
  "samsung",
  "sticky",
  "1password",
  "bitwarden",
  "keepass",
  "lastpass",
  "dashlane",
  "roboform",
  "generic",
  "ekip",
] as const;

export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export const IMPORT_FORMAT_LABELS: Record<ImportFormat, { tr: string; en: string }> = {
  chrome: { tr: "Google Chrome (CSV / Şifreler)", en: "Google Chrome (CSV / Passwords)" },
  edge: { tr: "Microsoft Edge (CSV)", en: "Microsoft Edge (CSV)" },
  opera: { tr: "Opera (CSV)", en: "Opera (CSV)" },
  safari: { tr: "Apple Safari / iCloud Anahtar Zinciri (CSV)", en: "Apple Safari / iCloud Keychain (CSV)" },
  firefox: { tr: "Mozilla Firefox (CSV)", en: "Mozilla Firefox (CSV)" },
  google: { tr: "Google Şifre Yöneticisi (CSV)", en: "Google Password Manager (CSV)" },
  samsung: { tr: "Samsung Pass (CSV / SPASS)", en: "Samsung Pass (CSV / SPASS)" },
  sticky: { tr: "Sticky Password (XML / TXT)", en: "Sticky Password (XML / TXT)" },
  "1password": { tr: "1Password (1PUX / CSV)", en: "1Password (1PUX / CSV)" },
  bitwarden: { tr: "Bitwarden (JSON / CSV)", en: "Bitwarden (JSON / CSV)" },
  keepass: { tr: "KeePass / KeePassXC (XML / CSV)", en: "KeePass / KeePassXC (XML / CSV)" },
  lastpass: { tr: "LastPass (CSV)", en: "LastPass (CSV)" },
  dashlane: { tr: "Dashlane (CSV / JSON)", en: "Dashlane (CSV / JSON)" },
  roboform: { tr: "RoboForm (CSV)", en: "RoboForm (CSV)" },
  ekip: { tr: "Ekip Merkezi (JSON / CSV)", en: "Ekip Merkezi (JSON / CSV)" },
  generic: { tr: "Genel Tablo / Diğer (CSV / JSON)", en: "Generic Spreadsheet / Other (CSV / JSON)" },
};

export type ImportResult = {
  entries: EntryData[];
  sealed: { iv: string; ct: string; wraps: Record<string, string>; expiresOn: string | null }[];
  warnings: string[];
};

export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function headerIndex(headers: string[], aliases: string[]) {
  const lower = headers.map((h) => h.trim().toLowerCase());
  for (const alias of aliases) {
    const idx = lower.indexOf(alias);
    if (idx >= 0) return idx;
  }
  return -1;
}

function cell(row: string[], idx: number) {
  return idx >= 0 ? (row[idx] || "").trim() : "";
}

function entry(kind: Kind, name: string, url: string, user: string, pass: string, note: string, totp = ""): EntryData {
  const data = emptyEntry(kind);
  data.name = name || url || user || "Kayıt";
  data.url = url;
  data.note = note;
  const login = emptyLogin();
  login.user = user;
  login.pass = pass;
  login.totp = totp;
  data.logins = kind === "bookmark" || kind === "memo" || kind === "identity" || kind === "card" || kind === "bank" ? [] : [login];
  if (kind === "memo") data.body = note || pass;
  if (kind === "bookmark") data.url = url;
  return data;
}

function fromTable(text: string, map: { name: string[]; url: string[]; user: string[]; pass: string[]; note: string[]; totp?: string[]; folder?: string[] }) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const headers = rows[0];
  const idx = {
    name: headerIndex(headers, map.name),
    url: headerIndex(headers, map.url),
    user: headerIndex(headers, map.user),
    pass: headerIndex(headers, map.pass),
    note: headerIndex(headers, map.note),
    totp: headerIndex(headers, map.totp || []),
    folder: headerIndex(headers, map.folder || []),
  };
  return rows.slice(1).map((row) => {
    const data = entry("web", cell(row, idx.name), cell(row, idx.url), cell(row, idx.user), cell(row, idx.pass), cell(row, idx.note), cell(row, idx.totp));
    const folder = cell(row, idx.folder);
    if (folder) data.fields.importedFolder = folder;
    return data;
  }).filter((item) => item.name || item.url || item.logins[0]?.user);
}

const CHROME = {
  name: ["name", "title", "account"],
  url: ["url", "login_uri", "website", "uri"],
  user: ["username", "login", "login_username", "user", "userid"],
  pass: ["password", "login_password", "pwd"],
  note: ["note", "notes", "comment", "comments", "extra"],
  totp: ["totp", "otp", "otpauth", "login_totp"],
  folder: ["folder", "grouping", "group", "category"],
};

function xmlBlocks(text: string, tag: string) {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "gi");
  return [...text.matchAll(re)].map((m) => m[1]);
}

function xmlValue(block: string, names: string[]) {
  for (const name of names) {
    const re = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i");
    const match = block.match(re);
    if (match) return match[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim();
  }
  return "";
}

function parseKeepassXml(text: string) {
  return xmlBlocks(text, "Entry").map((block) => {
    const pairs = [...block.matchAll(/<String>[\s\S]*?<Key>([\s\S]*?)<\/Key>[\s\S]*?<Value[^>]*>([\s\S]*?)<\/Value>[\s\S]*?<\/String>/gi)];
    const map = new Map(pairs.map((p) => [p[1].trim().toLowerCase(), p[2].replace(/<!\[CDATA\[|\]\]>/g, "").trim()]));
    return entry("web", map.get("title") || "", map.get("url") || "", map.get("username") || "", map.get("password") || "", map.get("notes") || "");
  });
}

function parseStickyXml(text: string) {
  const tags = ["Account", "account", "WebAccount", "Item"];
  const blocks = tags.flatMap((tag) => xmlBlocks(text, tag));
  const source = blocks.length ? blocks : [text];
  return source.map((block) =>
    entry(
      "web",
      xmlValue(block, ["Name", "Title", "AccountName", "name"]),
      xmlValue(block, ["URL", "Url", "Link", "url"]),
      xmlValue(block, ["Login", "Username", "User", "login"]),
      xmlValue(block, ["Password", "password"]),
      xmlValue(block, ["Comments", "Comment", "Notes", "Note", "notes"]),
      xmlValue(block, ["Totp", "TOTP", "Otp"]),
    ),
  ).filter((item) => item.name || item.url || item.logins[0]?.pass);
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of ["items", "accounts", "vault", "logins", "entries"]) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
  }
  return [];
}

function fromJson(text: string): ImportResult {
  const parsed = JSON.parse(text) as unknown;
  const rows = asArray(parsed);
  const sealed: ImportResult["sealed"] = [];
  const entries: EntryData[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.iv === "string" && typeof item.ct === "string" && item.wraps && typeof item.wraps === "object") {
      sealed.push({
        iv: item.iv,
        ct: item.ct,
        wraps: item.wraps as Record<string, string>,
        expiresOn: typeof item.expiresOn === "string" ? item.expiresOn : null,
      });
      continue;
    }
    const login = (item.login && typeof item.login === "object" ? item.login : item) as Record<string, unknown>;
    const uris = Array.isArray(login.uris) ? login.uris : [];
    const uri = uris[0] && typeof uris[0] === "object" ? String((uris[0] as { uri?: string }).uri || "") : "";
    const kindRaw = String(item.type || item.kind || "web").toLowerCase();
    const kind: Kind = kindRaw.includes("note") || kindRaw === "memo" ? "memo" : kindRaw.includes("card") ? "card" : kindRaw.includes("identity") ? "identity" : "web";
    entries.push(
      normalizeEntry({
        kind,
        name: String(item.name || item.title || item.Title || ""),
        url: String(item.url || item.uri || uri || ""),
        note: String(item.notes || item.note || item.comment || ""),
        user: String(login.username || login.user || item.username || item.login || ""),
        pass: String(login.password || item.password || item.pass || ""),
        totp: String(login.totp || item.totp || item.otp || ""),
        favorite: Boolean(item.favorite || item.fav),
        fields: { importedFolder: String(item.folder || item.grouping || "") },
      }),
    );
  }
  return { entries, sealed, warnings: [] };
}

export function detectFormat(text: string, filename: string): ImportFormat {
  const name = filename.toLowerCase();
  if (name.includes("ekip") || text.includes("ekip-merkezi")) return "ekip";
  if (name.endsWith(".xml") && /<KeePassFile|<Entry>/i.test(text)) return "keepass";
  if (name.endsWith(".xml")) return "sticky";
  if (text.trim().startsWith("{") || text.trim().startsWith("[")) {
    if (text.includes("\"wraps\"") || text.includes("ekip")) return "ekip";
    if (text.includes("\"encrypted\"") || text.includes("bitwarden") || text.includes("\"login\"")) return "bitwarden";
    return "sticky";
  }
  const header = (parseCsv(text)[0] || []).join(",").toLowerCase();
  if (header.includes("login_username") || header.includes("login_password")) return "bitwarden";
  if (header.includes("httpRealm") || header.includes("formactionorigin")) return "firefox";
  if (header.includes("otpauth") && header.includes("title")) return "safari";
  if (header.includes("grouping") && header.includes("extra")) return "lastpass";
  if (header.includes("pwd")) return "roboform";
  if (header.includes("account") && header.includes("web site")) return "keepass";
  if (header.includes("appname") || header.includes("userid")) return "samsung";
  return "generic";
}

export function parseImport(format: ImportFormat, text: string, filename = ""): ImportResult {
  const warnings: string[] = [];
  if (format === "sticky") {
    const entries = parseStickyExport(text, filename);
    if (entries.length) return { entries, sealed: [], warnings };
    warnings.push("empty");
    return { entries: [], sealed: [], warnings };
  }
  if (format === "ekip" || text.trim().startsWith("{") || text.trim().startsWith("[")) {
    try {
      const json = fromJson(text);
      if (json.entries.length || json.sealed.length) return json;
    } catch {
      if (format === "ekip" || format === "bitwarden") warnings.push("json");
    }
  }
  if (format === "keepass" && /<Entry>/i.test(text)) return { entries: parseKeepassXml(text), sealed: [], warnings };
  const maps: Record<string, typeof CHROME> = {
    chrome: CHROME,
    edge: CHROME,
    opera: CHROME,
    google: CHROME,
    safari: { ...CHROME, name: ["title", "name"], totp: ["otpauth", "totp"] },
    firefox: { ...CHROME, url: ["url", "formactionorigin"], user: ["username"], pass: ["password"] },
    samsung: { ...CHROME, name: ["appname", "name", "title", "domain"], user: ["userid", "username", "login"], url: ["url", "domain"] },
    "1password": { ...CHROME, name: ["title", "name"], url: ["url", "website"], user: ["username"], pass: ["password"], note: ["notes", "note"], totp: ["otpauth", "totp"] },
    bitwarden: { ...CHROME, name: ["name"], url: ["login_uri", "url"], user: ["login_username", "username"], pass: ["login_password", "password"], note: ["notes"], totp: ["login_totp", "totp"], folder: ["folder"] },
    keepass: { ...CHROME, name: ["account", "title", "name"], url: ["web site", "url"], user: ["login name", "username"], pass: ["password"], note: ["comments", "notes"] },
    lastpass: { ...CHROME, name: ["name", "title"], url: ["url"], user: ["username"], pass: ["password"], note: ["extra", "notes"], totp: ["totp"], folder: ["grouping"] },
    dashlane: { ...CHROME, name: ["title", "name"], url: ["url"], user: ["username", "login"], pass: ["password"], note: ["note", "notes"], totp: ["otp", "totp"], folder: ["category"] },
    roboform: { ...CHROME, name: ["name", "title"], url: ["url", "matchurl"], user: ["login", "username"], pass: ["pwd", "password"], note: ["note", "notes"] },
    sticky: CHROME,
    generic: CHROME,
    ekip: CHROME,
  };
  const entries = fromTable(text, maps[format] || CHROME);
  if (!entries.length) warnings.push("empty");
  return { entries, sealed: [], warnings };
}

export function rowsToEntries(rows: string[][], mapping: Record<string, number>) {
  return rows.slice(1).map((row) =>
    entry(
      "web",
      cell(row, mapping.name ?? -1),
      cell(row, mapping.url ?? -1),
      cell(row, mapping.user ?? -1),
      cell(row, mapping.pass ?? -1),
      cell(row, mapping.note ?? -1),
      cell(row, mapping.totp ?? -1),
    ),
  );
}
