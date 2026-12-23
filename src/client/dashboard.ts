import { entryPassword, type OpenItem } from "@/client/types";
import { entropyOf } from "@/client/passwords";

/** v1.2.22: a row is one password — a record with several logins gives one row per login (loginId / user say which). */
export type DashRow = { item: OpenItem; reason: string; severity: "critical" | "high" | "medium"; detail?: string; key?: string; loginId?: string; user?: string; extra?: number };

/** One password to check: the record's first login keeps the record id as key (older scan results stay valid). */
export type PassUnit = { item: OpenItem; key: string; loginId: string; user: string; pass: string; index: number; total: number };

export function passUnits(item: OpenItem): PassUnit[] {
  const all = item.data.logins || [];
  const logins = all.filter((login) => login && login.pass);
  if (!logins.length) {
    const pass = entryPassword(item.data);
    return pass ? [{ item, key: item.id, loginId: all[0]?.id || "", user: all[0]?.user || item.data.fields.email || "", pass, index: 0, total: 1 }] : [];
  }
  return logins.map((login, index) => ({
    item,
    key: login === all[0] ? item.id : `${item.id}~${login.id || index}`,
    loginId: login.id || "",
    user: login.user || "",
    pass: login.pass,
    index,
    total: logins.length,
  }));
}

/** Breach results keyed by item id -> number of times seen in breaches (0 = checked and clean). */
export type BreachResults = Record<string, number>;

export type Dashboard = {
  score: number;
  total: number;
  good: number;
  bad: number;
  weak: DashRow[];
  reused: DashRow[];
  expired: DashRow[];
  breached: DashRow[];
  safe: DashRow[];
  critical: DashRow[];
  high: DashRow[];
  medium: DashRow[];
  missing2fa: DashRow[];
  old: DashRow[];
  expiring: DashRow[];
  shared: number;
};

function daysSince(iso: string | null | undefined, now: number) {
  const time = Date.parse(iso || "");
  if (!Number.isFinite(time)) return 0;
  return (now - time) / 86400000;
}

export const WEAK_BITS = 60;
export const VERY_WEAK_BITS = 40;
export const EXPIRED_DAYS = 365;

export function buildDashboard(items: OpenItem[], breaches: BreachResults | null = null, now = Date.now()): Dashboard {
  const live = items.filter((item) => !item.deletedAt);
  const withPass = live.filter((item) => passUnits(item).length > 0);
  const units = withPass.flatMap((item) => passUnits(item));
  const counts = new Map<string, number>();
  for (const unit of units) counts.set(unit.pass, (counts.get(unit.pass) || 0) + 1);
  const weak: DashRow[] = [];
  const reused: DashRow[] = [];
  const expired: DashRow[] = [];
  const breached: DashRow[] = [];
  const safe: DashRow[] = [];
  const critical: DashRow[] = [];
  const high: DashRow[] = [];
  const medium: DashRow[] = [];
  const missing2fa: DashRow[] = [];
  const old: DashRow[] = [];
  const expiring: DashRow[] = [];
  const badIds = new Set<string>();
  const today = new Date(now).toISOString().slice(0, 10);
  let shared = 0;
  for (const item of live) {
    if (Array.isArray(item.acl) && item.acl.some((row) => row && row.email && row.email !== item.ownerEmail)) shared++;
  }
  for (const unit of units) {
    const { item, pass } = unit;
    const login = item.data.logins.find((row) => row.id && row.id === unit.loginId) || (unit.index === 0 ? item.data.logins[0] : undefined);
    const bits = entropyOf(pass);
    const tag = { key: unit.key, loginId: unit.loginId, user: unit.user, extra: unit.total - 1 };
    if (item.data.safe) {
      safe.push({ item, reason: "safe", severity: "medium", ...tag });
      continue;
    }
    const isWeak = bits < WEAK_BITS;
    const veryWeak = bits < VERY_WEAK_BITS;
    const isReused = (counts.get(pass) || 0) > 1;
    const changed = login?.passwordChangedAt || item.data.modifiedAt;
    const ageDays = daysSince(changed, now);
    const dateExpired = Boolean(login && !login.neverExpires && login.expiresOn && login.expiresOn < today);
    const isExpired = ageDays > EXPIRED_DAYS || dateExpired;
    const breachCount = breaches ? breaches[unit.key] || 0 : 0;
    const isBreached = breachCount > 0;
    if (isWeak) weak.push({ item, reason: "weak", severity: veryWeak ? "high" : "medium", detail: String(Math.round(bits)), ...tag });
    if (isReused) reused.push({ item, reason: "reused", severity: "high", detail: String(counts.get(pass) || 0), ...tag });
    if (isExpired) expired.push({ item, reason: "expired", severity: "medium", detail: dateExpired ? "date" : String(Math.floor(ageDays)), ...tag });
    if (isBreached) breached.push({ item, reason: "breached", severity: "critical", detail: String(breachCount), ...tag });
    if (isBreached || isWeak || isReused || isExpired) badIds.add(unit.key);
    if (isBreached) critical.push({ item, reason: "breached", severity: "critical", ...tag });
    if (isReused || veryWeak) high.push({ item, reason: isReused ? "reused" : "weak", severity: "high", ...tag });
    if ((isWeak && !veryWeak) || isExpired) medium.push({ item, reason: isWeak && !veryWeak ? "weak" : "expired", severity: "medium", ...tag });
    if (unit.index > 0) continue;
    if ((item.data.kind === "web" || item.data.kind === "app") && !item.data.logins.some((row) => row.totp)) {
      missing2fa.push({ item, reason: "missing2fa", severity: "medium" });
    }
    if (daysSince(changed, now) > 90) old.push({ item, reason: "old", severity: "medium" });
    if (item.expiresOn) {
      const left = (Date.parse(item.expiresOn) - now) / 86400000;
      if (left < 30) expiring.push({ item, reason: left < 0 ? "expired" : "expiring", severity: left < 0 ? "critical" : "high" });
    }
  }
  const total = units.length;
  const safelisted = units.filter((unit) => unit.item.data.safe).length;
  const bad = badIds.size;
  const good = Math.max(0, total - safelisted - bad);
  const score = total ? Math.round(((good + safelisted) / total) * 100) : 100;
  return { score, total, good, bad, weak, reused, expired, breached, safe, critical, high, medium, missing2fa, old, expiring, shared };
}

/* ---------------- Breach monitoring persistence (localStorage, per account) ---------------- */

export type BreachAccountState = {
  lastBreachScanAt: string;
  results: Record<string, { count: number; stamp: string }>;
  newBreaches: string[];
};

export type BreachStore = {
  enabled: boolean;
  accounts: Record<string, BreachAccountState>;
};

export const BREACH_KEY = "pm169-breach-monitor";
export const BREACH_EVENT = "pm169-breach-changed";
export const RESCAN_MS = 24 * 60 * 60 * 1000;

export function emptyAccountState(): BreachAccountState {
  return { lastBreachScanAt: "", results: {}, newBreaches: [] };
}

export function loadBreachStore(): BreachStore {
  try {
    const raw = localStorage.getItem(BREACH_KEY);
    if (!raw) return { enabled: false, accounts: {} };
    const parsed = JSON.parse(raw) as Partial<BreachStore>;
    return { enabled: parsed.enabled === true, accounts: parsed.accounts && typeof parsed.accounts === "object" ? parsed.accounts : {} };
  } catch {
    return { enabled: false, accounts: {} };
  }
}

export function saveBreachStore(store: BreachStore) {
  try {
    localStorage.setItem(BREACH_KEY, JSON.stringify(store));
    window.dispatchEvent(new Event(BREACH_EVENT));
  } catch {
    /* storage unavailable */
  }
}

/** A stamp that changes whenever the item (and thus possibly its password) is edited. */
export function itemStamp(item: OpenItem) {
  return `${item.revision || 0}|${item.data.modifiedAt || ""}|${item.updatedAt || ""}`;
}

export function breachDue(state: BreachAccountState | undefined, now = Date.now()) {
  if (!state || !state.lastBreachScanAt) return true;
  const last = Date.parse(state.lastBreachScanAt);
  return !Number.isFinite(last) || now - last >= RESCAN_MS;
}

/** Items that are new or edited since their last check. */
export function changedItems(items: OpenItem[], state: BreachAccountState | undefined) {
  if (!state) return items;
  return items.filter((item) => state.results[item.id]?.stamp !== itemStamp(item) || passUnits(item).some((unit) => !state.results[unit.key]));
}

/** v1.2.22: every password of these records (all logins, not only the first). */
export function scanTargets(items: OpenItem[]) {
  const units = items.flatMap((item) => passUnits(item));
  return { units, passwords: units.map((unit) => unit.pass) };
}

export function scannedRows(units: PassUnit[], counts: Map<string, number>) {
  return units.filter((unit) => counts.has(unit.pass)).map((unit) => ({ item: unit.item, key: unit.key, count: counts.get(unit.pass) || 0 }));
}

export function liveKeys(items: OpenItem[]) {
  return new Set(items.flatMap((item) => passUnits(item).map((unit) => unit.key)));
}

/**
 * Merges fresh scan counts into stored state. full=true marks a complete scan (updates lastBreachScanAt).
 * Returns the item ids that became newly breached compared with the previous result.
 */
export function mergeScan(
  prev: BreachAccountState | undefined,
  scanned: { item: OpenItem; count: number; key?: string }[],
  liveIds: Set<string>,
  full: boolean,
  now = Date.now(),
): { state: BreachAccountState; newlyBreached: string[] } {
  const base = prev ? { ...prev, results: { ...prev.results }, newBreaches: [...(prev.newBreaches || [])] } : emptyAccountState();
  const hadPrevious = Boolean(prev && prev.lastBreachScanAt);
  const newlyBreached: string[] = [];
  for (const row of scanned) {
    const id = row.key || row.item.id;
    const before = base.results[id];
    if (row.count > 0 && hadPrevious && (!before || before.count === 0)) newlyBreached.push(id);
    base.results[id] = { count: row.count, stamp: itemStamp(row.item) };
  }
  for (const id of Object.keys(base.results)) if (!liveIds.has(id)) delete base.results[id];
  base.newBreaches = [...new Set([...base.newBreaches, ...newlyBreached])].filter((id) => liveIds.has(id) && (base.results[id]?.count || 0) > 0);
  if (full) base.lastBreachScanAt = new Date(now).toISOString();
  return { state: base, newlyBreached };
}

export function resultsFor(state: BreachAccountState | undefined): BreachResults {
  const out: BreachResults = {};
  if (!state) return out;
  for (const [id, row] of Object.entries(state.results)) out[id] = row.count;
  return out;
}
