// v1.2.40 — sidebar order (the owner's choice):
//   • Default «akıllı sıra»: record types with records by record count (most first); types without records by name (A→Z).
//     Tools by how often they are opened on this device. The smart order is refreshed at most once a week so the
//     menu does not jump around while you use it.
//   • Own order: unlock the menu (lock icon / long press on touch), drag, hide with the eye, «Bitti» locks it again.
//     Once saved, the own order wins until «Varsayılana dön».
// Only a display preference: ids of menu entries, no record data. Kept on this device (localStorage).

export type NavPrefs = { custom: boolean; order: string[]; hidden: string[] };
export type NavSplit = { main: string[]; more: string[] };

const WEEK = 7 * 24 * 60 * 60 * 1000;

function store(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

function readJson<T>(key: string): T | null {
  try { const raw = store()?.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}

function writeJson(key: string, value: unknown) {
  try { store()?.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

const prefsKey = (group: string) => `pm169.navOrder.${group}`;
const smartKey = (group: string) => `pm169.navSmart.${group}`;
const useKey = "pm169.navUse";

export function readNavPrefs(group: string): NavPrefs | null {
  const p = readJson<NavPrefs>(prefsKey(group));
  if (!p || p.custom !== true || !Array.isArray(p.order) || !Array.isArray(p.hidden)) return null;
  return { custom: true, order: p.order.filter((x) => typeof x === "string"), hidden: p.hidden.filter((x) => typeof x === "string") };
}

const atKey = "pm169.navOrderAt";
export const NAV_GROUPS = ["types", "tools"] as const;
export const NAV_BLOB = "navOrder";

export function saveNavPrefs(group: string, order: string[], hidden: string[], now = Date.now()) {
  writeJson(prefsKey(group), { custom: true, order, hidden } satisfies NavPrefs);
  writeJson(atKey, now);
}

export function resetNavPrefs(group: string, now = Date.now()) {
  try { store()?.removeItem(prefsKey(group)); store()?.removeItem(smartKey(group)); } catch { /* storage unavailable */ }
  writeJson(atKey, now);
}

// v1.2.40 — same menu on every device: the own order travels in the account as an encrypted blob (blobs/navOrder,
// AES-GCM with the vault key like folders / categories). Only menu ids, no record data. Newest change wins.
export type NavState = { v: 1; at: number; groups: Record<string, NavPrefs | null> };

export function exportNavState(): NavState {
  const groups: Record<string, NavPrefs | null> = {};
  for (const g of NAV_GROUPS) groups[g] = readNavPrefs(g);
  return { v: 1, at: readJson<number>(atKey) || 0, groups };
}

/** Apply a state from the account when it is newer than this device's. Returns true when the menu changed. */
export function importNavState(state: unknown): boolean {
  const s = state as NavState | null;
  if (!s || s.v !== 1 || typeof s.at !== "number" || !s.groups || typeof s.groups !== "object") return false;
  const localAt = readJson<number>(atKey) || 0;
  if (s.at <= localAt) return false;
  for (const g of NAV_GROUPS) {
    const p = s.groups[g];
    if (p && p.custom === true && Array.isArray(p.order) && Array.isArray(p.hidden)) {
      writeJson(prefsKey(g), { custom: true, order: p.order.filter((x) => typeof x === "string").slice(0, 64), hidden: p.hidden.filter((x) => typeof x === "string").slice(0, 64) });
    } else {
      try { store()?.removeItem(prefsKey(g)); } catch { /* storage unavailable */ }
    }
  }
  writeJson(atKey, s.at);
  return true;
}

/** Opening a tool counts one use (device only). */
export function noteNavUse(id: string) {
  const uses = readJson<Record<string, number>>(useKey) || {};
  uses[id] = Math.min(1_000_000, (uses[id] || 0) + 1);
  writeJson(useKey, uses);
}

export function navUses(): Record<string, number> {
  return readJson<Record<string, number>>(useKey) || {};
}

/**
 * Pure smart order. `count(id)` = records (types) or uses (tools); null/0 = none.
 * With records: count desc, ties keep the default order. Without: by name A→Z (Turkish collation).
 */
export function smartOrder(ids: string[], count: (id: string) => number | null, name: (id: string) => string, byNameWhenEmpty = true): string[] {
  const idx = new Map(ids.map((id, i) => [id, i]));
  const withCount = ids.filter((id) => (count(id) || 0) > 0).sort((a, b) => (count(b) || 0) - (count(a) || 0) || idx.get(a)! - idx.get(b)!);
  const empty = ids.filter((id) => !((count(id) || 0) > 0));
  if (byNameWhenEmpty) empty.sort((a, b) => name(a).localeCompare(name(b), "tr", { sensitivity: "base" }));
  return [...withCount, ...empty];
}

/** Smart order frozen for a week (recomputed sooner when the set of entries or which ones are empty changes). */
export function weeklySmartOrder(group: string, ids: string[], count: (id: string) => number | null, name: (id: string) => string, byNameWhenEmpty = true, now = Date.now()): string[] {
  const fresh = smartOrder(ids, count, name, byNameWhenEmpty);
  const sig = ids.slice().sort().join(",") + "|" + ids.filter((id) => !((count(id) || 0) > 0)).sort().join(",");
  const saved = readJson<{ at: number; sig: string; order: string[] }>(smartKey(group));
  if (saved && saved.sig === sig && now - saved.at < WEEK && saved.order.length === ids.length) {
    // the empty ones are always kept A→Z (they have no count to rank)
    const empty = new Set(fresh.filter((id) => !((count(id) || 0) > 0)));
    const ranked = saved.order.filter((id) => !empty.has(id) && ids.includes(id));
    return [...ranked, ...fresh.filter((id) => empty.has(id))];
  }
  writeJson(smartKey(group), { at: now, sig, order: fresh });
  return fresh;
}

/** Apply the user's own order: saved ids first (in their order), new entries appended in smart order. */
export function applyCustom(smart: string[], prefs: NavPrefs): NavSplit {
  const known = prefs.order.filter((id) => smart.includes(id));
  const ordered = [...known, ...smart.filter((id) => !known.includes(id))];
  const hidden = new Set(prefs.hidden);
  return { main: ordered.filter((id) => !hidden.has(id)), more: ordered.filter((id) => hidden.has(id)) };
}

/** Move one entry in a list (drag result). */
export function moveId(list: string[], id: string, to: number): string[] {
  const from = list.indexOf(id);
  if (from < 0) return list;
  const next = list.slice();
  next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
  return next;
}
