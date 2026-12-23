import { readableNote } from "@/client/rtfText";
import { emptyEntry, emptyLogin, type EntryData, type Kind } from "@/client/types";

function decode(value: string) {
  return value
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function tag(block: string, names: string[]) {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
    if (match) return decode(match[1]);
  }
  return "";
}

function blocks(text: string, name: string) {
  const re = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "gi");
  return [...text.matchAll(re)].map((match) => match[1]);
}

function base(kind: Kind, name: string): EntryData {
  const data = emptyEntry(kind);
  data.name = name;
  return data;
}

function hostName(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function addLogin(data: EntryData, user: string, pass: string, description = "", totp = "") {
  if (!user && !pass && !totp) return;
  const login = data.logins.length === 1 && !data.logins[0].user && !data.logins[0].pass ? data.logins[0] : emptyLogin();
  login.user = user;
  login.pass = pass;
  login.description = description;
  login.totp = totp;
  if (!data.logins.includes(login)) data.logins.push(login);
  if (data.logins[0] !== login && !data.logins[0].user && !data.logins[0].pass) data.logins.shift();
}

type XmlNode = {
  name: string;
  attrs: Record<string, string>;
  inner: string;
  start: number;
  end: number;
};

function parseAttrs(raw: string) {
  const attrs: Record<string, string> = {};
  const re = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) attrs[match[1].toLowerCase()] = decode(match[3] ?? match[4] ?? "");
  return attrs;
}

function scanXml(xml: string): XmlNode[] {
  const nodes: XmlNode[] = [];
  const re = /<(\/)?([A-Za-z_][\w:.-]*)\b([^>]*?)(\/)?>/g;
  const stack: { name: string; attrs: Record<string, string>; innerStart: number; start: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const closing = Boolean(match[1]);
    const name = match[2];
    const rawAttrs = match[3] || "";
    const selfClosing = Boolean(match[4]) || /\/\s*$/.test(rawAttrs);
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name.toLowerCase() !== name.toLowerCase()) continue;
        const open = stack[i];
        stack.length = i;
        nodes.push({
          name: open.name,
          attrs: open.attrs,
          inner: xml.slice(open.innerStart, match.index),
          start: open.start,
          end: re.lastIndex,
        });
        break;
      }
      continue;
    }
    const attrs = parseAttrs(rawAttrs);
    if (selfClosing) {
      nodes.push({ name, attrs, inner: "", start: match.index, end: re.lastIndex });
      continue;
    }
    stack.push({ name, attrs, innerStart: re.lastIndex, start: match.index });
  }
  return nodes;
}

function named(nodes: XmlNode[], ...names: string[]) {
  const want = new Set(names.map((name) => name.toLowerCase()));
  return nodes.filter((node) => want.has(node.name.toLowerCase()));
}

function field(node: XmlNode, names: string[]) {
  for (const name of names) {
    const attr = node.attrs[name.toLowerCase()];
    if (attr) return attr;
  }
  return tag(node.inner, names);
}

function childText(node: XmlNode, names: string[]) {
  const kids = scanXml(node.inner);
  for (const name of names) {
    const child = kids.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (!child) continue;
    const text = decode(child.inner.replace(/<[^>]+>/g, ""));
    if (text) return text;
  }
  return "";
}

function loginUser(node: XmlNode) {
  return field(node, ["Username", "UserName", "LoginName", "User", "Login"]) || childText(node, ["Username", "UserName", "Login"]) || field(node, ["Name"]);
}

function loginPass(node: XmlNode) {
  return field(node, ["Password", "Pass", "Pwd"]);
}

function accountFromXml(block: string, kind: Kind, folder: string) {
  return accountFromNode({ name: "Account", attrs: {}, inner: block, start: 0, end: block.length }, kind, folder, new Map());
}

function accountFromNode(node: XmlNode, kind: Kind, folder: string, loginsById: Map<string, XmlNode>) {
  const data = base(kind, field(node, ["Name", "Title", "AccountName", "Caption", "name"]));
  data.url = field(node, ["Link", "URL", "Url", "WebSite", "Website", "url"]);
  if (!data.url) {
    const explorer = named(scanXml(node.inner), "WndExplorer", "Url")[0];
    if (explorer) data.url = field(explorer, ["Url", "URL", "Link"]) || decode(explorer.inner.replace(/<[^>]+>/g, ""));
  }
  data.note = field(node, ["Comment", "Comments", "Notes", "Note", "Description"]);
  data.fields.importedFolder = folder || field(node, ["Group", "Folder", "GroupName"]);
  const kids = scanXml(node.inner);
  addLogin(
    data,
    field(node, ["Username", "UserName", "User", "LoginName"]) || childText(node, ["Login"]),
    field(node, ["Password", "Pass", "Pwd"]),
    field(node, ["LoginDescription", "Description"]),
    field(node, ["Totp", "TOTP", "Otp", "OneTimePassword"]),
  );
  for (const login of named(kids, "Login", "LoginItem", "AccountLogin")) {
    const sourceId = login.attrs.sourceLoginID || login.attrs.sourceloginid || field(login, ["SourceLoginID"]);
    const resolved = sourceId ? loginsById.get(sourceId) : null;
    const source = resolved || login;
    const user = loginUser(source) || childText(login, ["Login", "Username", "UserName"]);
    const pass = loginPass(source) || loginPass(login);
    const description = field(source, ["Description", "Comment", "Name"]) || field(login, ["Description", "Comment"]);
    addLogin(data, user, pass, description === user ? "" : description, field(source, ["Totp", "TOTP", "Otp", "UDC"]));
  }
  if (kind === "app") {
    data.appBindings.winExe = field(node, ["App", "Application", "Exe", "Process", "ModuleFileName"]);
    data.appBindings.winTitle = field(node, ["Window", "Caption", "Title", "WndClassName"]);
    const explorer = named(kids, "WndExplorer")[0];
    if (explorer) {
      data.appBindings.winExe = data.appBindings.winExe || field(explorer, ["ModuleFileName", "App"]);
      data.appBindings.winTitle = data.appBindings.winTitle || field(explorer, ["WndClassName", "Title"]);
    }
  }
  if (kind === "bookmark") data.logins = [];
  if (!data.name) data.name = hostName(data.url) || data.url;
  return data;
}

function identityFromNode(node: XmlNode) {
  const data = base("identity", field(node, ["Name", "Title"]) || [field(node, ["FirstName"]), field(node, ["LastName"])].filter(Boolean).join(" "));
  data.note = field(node, ["Comment", "Comments", "Notes"]);
  const mapped: [string, string[]][] = [
    ["firstName", ["FirstName", "First"]],
    ["lastName", ["LastName", "Last"]],
    ["email", ["Email"]],
    ["phoneMobile", ["Mobile", "PhoneMobile", "Cell"]],
    ["phoneHome", ["Phone", "PhoneHome", "HomePhone"]],
    ["address1", ["Address", "Address1", "Street"]],
    ["city", ["City"]],
    ["state", ["State", "Province"]],
    ["zip", ["Zip", "PostalCode"]],
    ["country", ["Country"]],
    ["company", ["Company"]],
    ["jobTitle", ["JobTitle", "Title"]],
  ];
  for (const [key, names] of mapped) {
    const value = field(node, names);
    if (value) data.fields[key] = value;
  }
  data.logins = [];
  return data;
}

function cardFromNode(node: XmlNode) {
  const data = base("card", field(node, ["Name", "CardName", "Title"]) || "Kart");
  data.fields.cardNumber = field(node, ["Number", "CardNumber", "AccountNumber"]);
  data.fields.cardHolder = field(node, ["Holder", "CardHolder", "NameOnCard"]);
  data.fields.cardExpiry = field(node, ["Expiration", "Expiry", "ValidThru", "Expires"]);
  data.fields.cvv = field(node, ["CVV", "CVC", "SecurityCode"]);
  data.fields.cardPin = field(node, ["PIN", "Pin"]);
  data.fields.cardType = field(node, ["Type", "CardType"]);
  data.fields.issuingBank = field(node, ["Bank", "IssuingBank"]);
  data.note = field(node, ["Comment", "Comments", "Notes"]);
  data.logins = [];
  return data;
}

function bankFromNode(node: XmlNode) {
  const data = base("bank", field(node, ["Name", "Title", "BankName"]) || "Banka");
  data.fields.bankName = field(node, ["Bank", "BankName", "Name"]);
  data.fields.iban = field(node, ["IBAN", "Iban", "AccountNumber", "Number"]);
  data.fields.accountHolder = field(node, ["Holder", "AccountHolder", "NameOnAccount"]);
  data.note = field(node, ["Comment", "Comments", "Notes", "Description"]);
  data.logins = [];
  return data;
}

function memoFromNode(node: XmlNode) {
  const data = base("memo", field(node, ["Name", "Title"]) || "Not");
  data.body = readableNote(field(node, ["Text", "Body", "Content", "Memo", "Note"]) || decode(node.inner.replace(/<[^>]+>/g, "")));
  data.note = field(node, ["Comment", "Comments"]);
  data.fields.importedFolder = field(node, ["Group", "Folder"]);
  data.logins = [];
  return data;
}

function folderLabel(id: string, groupsById: Map<string, { name: string; parent: string }>) {
  if (!id || Number(id) < 0) return "";
  const seen = new Set<string>();
  const parts: string[] = [];
  let current = id;
  while (current && !seen.has(current) && Number(current) >= 0) {
    seen.add(current);
    const group = groupsById.get(current);
    if (!group) break;
    if (group.name) parts.unshift(group.name);
    current = group.parent;
  }
  return parts.join(" / ");
}

export function parseStickyXml(text: string): EntryData[] {
  const nodes = scanXml(text);
  const groupsById = new Map<string, { name: string; parent: string }>();
  for (const group of named(nodes, "Group", "Folder")) {
    const id = group.attrs.id || "";
    if (!id) continue;
    groupsById.set(id, { name: field(group, ["Name", "Title", "GroupName"]), parent: group.attrs.parentid || "" });
  }
  const loginsById = new Map<string, XmlNode>();
  for (const login of named(nodes, "Login")) {
    const id = login.attrs.id || "";
    if (!id) continue;
    if (loginUser(login) || loginPass(login)) loginsById.set(id, login);
  }
  const entries: EntryData[] = [];
  const groupNodes = named(nodes, "Group", "Folder");
  const enclosingFolder = (node: XmlNode) => {
    const parentId = node.attrs.parentid || "";
    const mapped = folderLabel(parentId, groupsById);
    if (mapped) return mapped;
    const host = groupNodes.find((group) => group.start < node.start && group.end > node.end);
    return host ? field(host, ["Name", "Title", "GroupName"]) : "";
  };
  for (const account of named(nodes, "Account", "WebAccount")) {
    entries.push(accountFromNode(account, "web", enclosingFolder(account), loginsById));
  }
  for (const account of named(nodes, "AppAccount", "Application")) {
    entries.push(accountFromNode(account, "app", enclosingFolder(account), loginsById));
  }
  for (const item of named(nodes, "Identity")) entries.push(identityFromNode(item));
  for (const item of named(nodes, "CreditCard", "PaymentCard", "Card")) entries.push(cardFromNode(item));
  for (const item of named(nodes, "BankAccount", "Bank")) entries.push(bankFromNode(item));
  for (const item of named(nodes, "SecureMemo", "Memo", "Note")) {
    if (named(nodes, "SecureMemo", "Memo").some((parent) => parent !== item && parent.start < item.start && parent.end > item.end)) continue;
    entries.push(memoFromNode(item));
  }
  for (const item of named(nodes, "Bookmark")) {
    const data = accountFromNode(item, "bookmark", enclosingFolder(item), loginsById);
    data.logins = [];
    entries.push(data);
  }
  return entries.filter((item) => item.name || item.url || item.body || item.logins.some((login) => login.user || login.pass) || Object.values(item.fields).some(Boolean));
}

export function importFingerprint(entry: { kind: string; name: string; url: string; logins: { user: string; pass: string }[] }) {
  const logins = entry.logins.map((login) => `${login.user}\u0000${login.pass}`).join("\u0001");
  return `${entry.kind}\u0000${entry.name}\u0000${entry.url}\u0000${logins}`;
}

export function exactFingerprint(entry: { kind: string; name: string; url: string; note: string; body: string; fields: Record<string, string>; logins: { description: string; user: string; pass: string; totp: string }[] }) {
  const fields = Object.keys(entry.fields).sort().map((key) => `${key}=${entry.fields[key]}`).join("&");
  const logins = entry.logins.map((login) => `${login.description}\u0000${login.user}\u0000${login.pass}\u0000${login.totp}`).join("\u0001");
  return `${entry.kind}\u0000${entry.name}\u0000${entry.url}\u0000${entry.note}\u0000${entry.body}\u0000${fields}\u0000${logins}`;
}

function splitRow(line: string, sep: string) {
  if (sep === "\t") return line.split("\t").map((cell) => cell.trim());
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      cells.push(cell.trim());
      cell = "";
    } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

export function parseStickyTable(text: string): EntryData[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const headers = splitRow(lines[0], sep).map((header) => header.toLowerCase());
  const index = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const nameI = index("name", "account", "account name", "title", "hesap");
  const urlI = index("link", "url", "website", "web site", "login url");
  const userI = index("login", "username", "user", "user name", "kullanıcı");
  const passI = index("password", "pass", "şifre", "sifre");
  const noteI = index("comment", "comments", "note", "notes", "yorum");
  const groupI = index("group", "folder", "grup");
  const typeI = index("type", "kind", "account type");
  const totpI = index("totp", "otp", "2fa");
  if (nameI < 0 && urlI < 0 && userI < 0) return [];
  return lines.slice(1).map((line) => {
    const row = splitRow(line, sep);
    const kindRaw = (row[typeI] || "web").toLowerCase();
    const kind: Kind = kindRaw.includes("app") ? "app" : kindRaw.includes("book") ? "bookmark" : kindRaw.includes("memo") || kindRaw.includes("note") ? "memo" : kindRaw.includes("card") ? "card" : kindRaw.includes("ident") ? "identity" : "web";
    const data = base(kind, row[nameI] || row[urlI] || "Sticky Password");
    data.url = row[urlI] || "";
    data.note = row[noteI] || "";
    data.fields.importedFolder = row[groupI] || "";
    if (kind === "memo") {
      data.body = data.note;
      data.logins = [];
    } else if (kind === "bookmark" || kind === "card" || kind === "identity") {
      data.logins = [];
    } else {
      addLogin(data, row[userI] || "", row[passI] || "", "", row[totpI] || "");
    }
    return data;
  });
}

export function parseStickyText(text: string): EntryData[] {
  const chunks = text.replace(/^\uFEFF/, "").split(/\n\s*\n/);
  const entries: EntryData[] = [];
  for (const chunk of chunks) {
    const fields = new Map<string, string>();
    for (const line of chunk.split(/\r?\n/)) {
      const match = line.match(/^\s*([^:]+)\s*:\s*(.*)$/);
      if (match) fields.set(match[1].trim().toLowerCase(), match[2].trim());
    }
    if (!fields.size) continue;
    const kindRaw = (fields.get("type") || fields.get("account type") || "web").toLowerCase();
    const kind: Kind = kindRaw.includes("app") ? "app" : kindRaw.includes("book") ? "bookmark" : kindRaw.includes("memo") ? "memo" : "web";
    const data = base(kind, fields.get("account") || fields.get("name") || fields.get("title") || "Sticky Password");
    data.url = fields.get("link") || fields.get("url") || "";
    data.note = fields.get("comment") || fields.get("comments") || fields.get("note") || "";
    data.fields.importedFolder = fields.get("group") || fields.get("folder") || "";
    if (kind === "memo") {
      data.body = fields.get("text") || data.note;
      data.logins = [];
    } else if (kind !== "bookmark") {
      addLogin(data, fields.get("login") || fields.get("username") || "", fields.get("password") || "", fields.get("description") || "", fields.get("totp") || "");
    } else data.logins = [];
    entries.push(data);
  }
  return entries;
}

export function parseStickyJson(text: string): EntryData[] {
  const parsed = JSON.parse(text) as unknown;
  const rows = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? ((parsed as Record<string, unknown>).accounts || (parsed as Record<string, unknown>).items || (parsed as Record<string, unknown>).Accounts || [])
      : [];
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    const kindRaw = String(item.type || item.kind || item.Type || "web").toLowerCase();
    const kind: Kind = kindRaw.includes("app") ? "app" : kindRaw.includes("book") ? "bookmark" : kindRaw.includes("memo") || kindRaw.includes("note") ? "memo" : kindRaw.includes("card") ? "card" : kindRaw.includes("ident") ? "identity" : "web";
    const data = base(kind, String(item.name || item.title || item.Name || item.Account || ""));
    data.url = String(item.url || item.link || item.Link || item.URL || "");
    data.note = String(item.comment || item.comments || item.note || item.Comment || "");
    data.fields.importedFolder = String(item.group || item.folder || item.Group || "");
    const logins = Array.isArray(item.logins) ? item.logins : Array.isArray(item.Logins) ? item.Logins : null;
    if (kind === "memo") {
      data.body = String(item.text || item.body || data.note);
      data.logins = [];
    } else if (kind === "bookmark" || kind === "card" || kind === "identity") {
      data.logins = [];
      if (kind === "card") {
        data.fields.cardNumber = String(item.number || item.cardNumber || "");
        data.fields.cardHolder = String(item.holder || item.cardHolder || "");
        data.fields.cardExpiry = String(item.expiry || item.expiration || item.cardExpiry || "");
        data.fields.cvv = String(item.cvv || item.cvc || "");
      }
    } else if (logins) {
      data.logins = [];
      for (const login of logins) {
        if (!login || typeof login !== "object") continue;
        const row = login as Record<string, unknown>;
        addLogin(data, String(row.login || row.username || row.Login || ""), String(row.password || row.Password || ""), String(row.description || ""), String(row.totp || ""));
      }
    } else {
      addLogin(data, String(item.login || item.username || item.Login || ""), String(item.password || item.Password || ""), "", String(item.totp || ""));
    }
    return [data];
  });
}

export function parseStickyExport(text: string, filename = "") {
  const name = filename.toLowerCase();
  const trimmed = text.trim();
  if (name.endsWith(".xml") || trimmed.startsWith("<")) return parseStickyXml(text);
  if (name.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return parseStickyJson(text);
    } catch {
      return [];
    }
  }
  if (name.endsWith(".txt") || /^account\s*:/im.test(text) || /^name\s*:/im.test(text)) {
    const txt = parseStickyText(text);
    if (txt.length) return txt;
  }
  return parseStickyTable(text);
}
