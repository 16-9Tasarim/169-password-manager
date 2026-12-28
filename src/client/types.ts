export type Lang = "tr" | "en";
export type Kind = "web" | "app" | "identity" | "card" | "bank" | "memo" | "bookmark" | "passkey" | "document";
export type TieWeb = "exact" | "path" | "domain" | "site";
export type TieApp = "window" | "title" | "app" | "app-title";

export type LoginRecord = {
  id: string;
  description: string;
  user: string;
  pass: string;
  totp: string;
  autoLogin: boolean;
  neverExpires: boolean;
  expiresOn: string | null;
  passwordChangedAt: string;
  history: { pass: string; at: string }[];
  linkedGroupId: string | null;
};

export type EntryData = {
  name: string;
  kind: Kind;
  url: string;
  note: string;
  favorite: boolean;
  quickAccess: boolean;
  safe: boolean;
  includeEmergency: boolean;
  autoLogin: boolean;
  bioConfirm: boolean;
  folderId: string | null;
  categoryId: string | null;
  createdAt: string;
  modifiedAt: string;
  logins: LoginRecord[];
  tieWeb: TieWeb;
  defaultBrowser: string;
  formMap: { login: string; password: string; value: string; signIn: string; button: string };
  // v1.2.59: privateKey (PKCS#8 base64) only for passkeys 169 created itself (Windows passkey manager); it stays
  // inside the encrypted record. Older passkey records are notes and keep only the first four fields.
  passkey: { credentialId: string; rpId: string; userHandle: string; createdAt: string; userName?: string; displayName?: string; rpName?: string; privateKey?: string; signCount?: number };
  tieApp: TieApp;
  appBindings: {
    winExe: string;
    winTitle: string;
    macBundle: string;
    linuxBin: string;
    androidPackage: string;
    iosBundle: string;
    windowId: string;
  };
  linkedWebId: string | null;
  fields: Record<string, string>;
  template: string;
  body: string;
  expiresOnSafe: () => string | null;
};

export type Folder = { id: string; name: string; parentId: string | null; icon: string; imported: boolean };
export type Category = { id: string; name: string; color: string; icon?: string };

export const CATEGORY_COLORS = [
  { id: "emerald", hex: "#10b981", tr: "Zümrüt", en: "Emerald" },
  { id: "sky", hex: "#0ea5e9", tr: "Gök Mavi", en: "Sky" },
  { id: "amber", hex: "#f59e0b", tr: "Kehribar", en: "Amber" },
  { id: "rose", hex: "#f43f5e", tr: "Gül", en: "Rose" },
  { id: "teal", hex: "#14b8a6", tr: "Turkuaz", en: "Teal" },
  { id: "orange", hex: "#f97316", tr: "Turuncu", en: "Orange" },
  { id: "slate", hex: "#64748b", tr: "Arduvaz", en: "Slate" },
] as const;

export const BANK_CURRENCIES = [
  { code: "TRY", symbol: "₺", tr: "TRY (₺)", en: "TRY (₺)", badge: "TRY ₺" },
  { code: "USD", symbol: "$", tr: "USD ($)", en: "USD ($)", badge: "USD $" },
  { code: "EUR", symbol: "€", tr: "EUR (€)", en: "EUR (€)", badge: "EUR €" },
  { code: "GBP", symbol: "£", tr: "GBP (£)", en: "GBP (£)", badge: "GBP £" },
  { code: "CHF", symbol: "CHF", tr: "CHF", en: "CHF", badge: "CHF" },
  { code: "XAU", symbol: "Au", tr: "Altın (XAU)", en: "Gold (XAU)", badge: "Altın" },
  { code: "OTHER", symbol: "", tr: "Diğer", en: "Other", badge: "Diğer" },
] as const;

export const BANK_ACCOUNT_TYPES = [
  { id: "vadesiz", tr: "Vadesiz", en: "Checking" },
  { id: "vadeli", tr: "Vadeli", en: "Savings / Time Deposit" },
  { id: "doviz", tr: "Döviz", en: "Foreign Currency" },
  { id: "altin", tr: "Altın", en: "Gold Account" },
  { id: "ticari", tr: "Ticari / Şirket", en: "Business / Corporate" },
  { id: "yatirim", tr: "Yatırım", en: "Investment" },
] as const;

export const EXPIRY_CATEGORIES = [
  { id: "subscription", tr: "Abonelik", en: "Subscription" },
  { id: "document", tr: "Belge / Kimlik", en: "Document / ID" },
  { id: "domain", tr: "Alan Adı / Sunucu", en: "Domain / Server" },
  { id: "insurance", tr: "Sigorta / Garanti", en: "Insurance / Warranty" },
  { id: "license", tr: "Lisans / Yazılım", en: "License / Software" },
  { id: "card", tr: "Kart / Üyelik", en: "Card / Membership" },
  { id: "other", tr: "Diğer", en: "Other" },
] as const;

export function isExpiryReminderEntry(data: Pick<EntryData, "kind" | "template">): boolean {
  return data.kind === "memo" && data.template === "expiry";
}
export type MemoTemplate = { id: string; name: string; fields: string[]; builtIn: boolean };

export type Box = { iv: string; ct: string };

export type Acl = { email: string; permission: "view" | "edit"; source: string };

export type RemoteItem = {
  id: string;
  teamId: string | null;
  iv: string;
  ct: string;
  wraps: Record<string, string>;
  expiresOn: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
  deletedAt: string | null;
  revision: number;
  v?: number;
  acl: Acl[];
};

export type OpenItem = RemoteItem & {
  data: EntryData;
  aesKey: CryptoKey;
  ownerEmail: string;
  via: string[];
};

export type PublicUser = {
  id: string;
  email: string;
  plan: "free" | "pro";
  isDemo: boolean;
  displayLabel: string;
  avatarColor: string;
  alternateEmail: string;
  publicKey: string;
  encPriv: Box;
  recPriv: Box;
  kdfSalt: string;
  role?: "admin" | "member";
  accountKind?: "personal" | "office";
  disabled?: boolean;
  source?: "local" | "ekip";
  secretKeyVersion?: number;
  devUnlock: boolean;
};

export type Team = {
  id: string;
  name: string;
  members: { email: string; role: "admin" | "member"; publicKey: string; displayLabel: string; avatarColor: string }[];
};

export function uid() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}

export function emptyLogin(): LoginRecord {
  return {
    id: uid(),
    description: "",
    user: "",
    pass: "",
    totp: "",
    autoLogin: true,
    neverExpires: true,
    expiresOn: null,
    passwordChangedAt: nowIso(),
    history: [],
    linkedGroupId: null,
  };
}

export function emptyEntry(kind: Kind): EntryData {
  const stamp = nowIso();
  const data: EntryData = {
    name: "",
    kind,
    url: "",
    note: "",
    favorite: false,
    quickAccess: false,
    safe: false,
    includeEmergency: true,
    autoLogin: true,
    bioConfirm: false,
    folderId: null,
    categoryId: null,
    createdAt: stamp,
    modifiedAt: stamp,
    logins: kind === "web" || kind === "app" || kind === "passkey" ? [emptyLogin()] : [],
    tieWeb: "domain",
    defaultBrowser: "",
    formMap: { login: "", password: "", value: "", signIn: "", button: "" },
    passkey: { credentialId: "", rpId: "", userHandle: "", createdAt: "" },
    tieApp: "app",
    appBindings: { winExe: "", winTitle: "", macBundle: "", linuxBin: "", androidPackage: "", iosBundle: "", windowId: "" },
    linkedWebId: null,
    fields: {},
    template: kind === "memo" ? "freeform" : "",
    body: "",
    expiresOnSafe: () => null,
  };
  data.expiresOnSafe = () => data.fields.membership || null;
  return data;
}

export function normalizeEntry(raw: Partial<EntryData> & { user?: string; pass?: string; totp?: string }): EntryData {
  const base = emptyEntry(raw.kind || "web");
  const merged: EntryData = {
    ...base,
    ...raw,
    fields: { ...(raw.fields || {}) },
    formMap: { ...base.formMap, ...(raw.formMap || {}) },
    passkey: { ...base.passkey, ...(raw.passkey || {}) },
    appBindings: { ...base.appBindings, ...(raw.appBindings || {}) },
    logins: Array.isArray(raw.logins) ? raw.logins.filter((login) => login && typeof login === "object").map((login) => ({ ...emptyLogin(), ...login, history: login.history || [] })) : base.logins,
    expiresOnSafe: () => null,
  };
  if (!merged.logins.length && (raw.user || raw.pass || raw.totp || merged.kind === "web" || merged.kind === "app")) {
    const login = emptyLogin();
    login.user = raw.user || "";
    login.pass = raw.pass || "";
    login.totp = raw.totp || "";
    merged.logins = [login];
  }
  merged.expiresOnSafe = () => merged.fields.membership || null;
  return merged;
}

export function primaryLogin(data: EntryData) {
  return data.logins[0] || null;
}

export function entryPassword(data: EntryData) {
  return primaryLogin(data)?.pass || data.fields.pass || "";
}

function safeText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/** Makes an opened item safe to render even if older/imported data misses fields. */
export function sanitizeOpenItem(item: OpenItem): OpenItem {
  const source = (item && typeof item === "object" ? item : {}) as Partial<OpenItem>;
  const rawData = source.data && typeof source.data === "object" ? source.data : ({} as Partial<EntryData>);
  let data: EntryData;
  try {
    data = normalizeEntry(rawData);
  } catch {
    data = emptyEntry("web");
  }
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(data.fields && typeof data.fields === "object" ? data.fields : {})) {
    if (value == null) continue;
    fields[key] = safeText(value) || (typeof value === "object" ? "" : String(value));
  }
  data = {
    ...data,
    name: safeText(data.name),
    url: safeText(data.url),
    note: safeText(data.note),
    body: safeText(data.body),
    kind: data.kind || "web",
    fields,
    logins: (Array.isArray(data.logins) ? data.logins : [])
      .filter((login) => login && typeof login === "object")
      .map((login) => ({ ...login, user: safeText(login.user), pass: safeText(login.pass), totp: safeText(login.totp), description: safeText(login.description) })),
  };
  return {
    ...(source as OpenItem),
    id: typeof source.id === "string" ? source.id : String(source.id ?? ""),
    data,
    acl: Array.isArray(source.acl) ? source.acl.filter((row) => row && typeof row === "object") : [],
    via: Array.isArray(source.via) ? source.via.filter((row) => typeof row === "string") : [],
  };
}
