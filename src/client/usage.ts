// v1.2.15: «Sık kullandıkların» — which records you use most, kept only on this device (never synced, never
// sent anywhere; only record ids and counters, no names or secrets). Recent use weighs more than old use.
const KEY = "pm169.usage";
const MAX = 600;
type Row = [count: number, last: number];

function load(): Record<string, Row> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function noteUse(id: string, now = Date.now()) {
  if (!id || typeof window === "undefined") return;
  const map = load();
  const prev = map[id];
  // Several clicks on the same record within a minute count once (copy user + copy password = one use).
  if (prev && now - prev[1] < 60_000) { map[id] = [prev[0], now]; }
  else map[id] = [(prev?.[0] || 0) + 1, now];
  const ids = Object.keys(map);
  if (ids.length > MAX) {
    ids.sort((a, b) => map[a][1] - map[b][1]).slice(0, ids.length - MAX).forEach((old) => delete map[old]);
  }
  try { window.localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* storage full or blocked */ }
}

export function useScore(row: Row | undefined, now = Date.now()) {
  if (!row) return 0;
  const days = Math.max(0, (now - row[1]) / 86_400_000);
  return row[0] * Math.pow(0.5, days / 30); // half the weight every 30 days
}

/** Most used records (at least `min` uses), best first. */
export function topUsed<T extends { id: string }>(items: T[], n = 8, min = 3, now = Date.now()): T[] {
  if (typeof window === "undefined") return [];
  const map = load();
  return items
    .filter((it) => (map[it.id]?.[0] || 0) >= min)
    .map((it) => [useScore(map[it.id], now), it] as const)
    .sort((a, b) => b[0] - a[0])
    .slice(0, n)
    .map(([, it]) => it);
}
