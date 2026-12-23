// v1.2.15: short weekly summary (Monday morning from the tray): leaked passwords, what expires this month,
// which subscriptions renew this week. Sent once per week, only when there is something to tell; can be turned off.
import { collectSubs, daysUntil } from "@/client/subscriptions";

const SENT = "pm169.digestWeek";
export const DIGEST_OFF = "pm169.digestOff";

/** «2026-W52»-style key of the ISO week of `d`. */
export function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Due when this week's summary has not been sent and it is Monday 09:00 or later (or a later day of the week). */
export function digestDue(now: Date, lastWeek: string | null) {
  if (lastWeek === isoWeek(now)) return false;
  const day = now.getDay() || 7; // Mon=1 … Sun=7
  return day > 1 || now.getHours() >= 9;
}

type DigestItem = { id: string; deletedAt?: string | null; expiresOn?: string | null; data: { name: string; kind: string; fields: Record<string, string>; logins: { expiresOn?: string | null }[] } };

export function buildDigest(items: DigestItem[], breached: number, en: boolean, now = new Date()) {
  const live = items.filter((it) => !it.deletedAt);
  const expiring = live.filter((it) => {
    const d = it.expiresOn || it.data.fields.membership || it.data.logins[0]?.expiresOn || "";
    const left = /^\d{4}-\d{2}-\d{2}/.test(d) ? daysUntil(d.slice(0, 10), now) : null;
    return left !== null && left >= 0 && left <= 30;
  }).length;
  const renewing = collectSubs(live, now).filter((s) => { const left = daysUntil(s.renew, now); return left !== null && left >= 0 && left <= 7; });
  const parts: string[] = [];
  if (breached) parts.push(en ? `${breached} password(s) appeared in a leak` : `${breached} şifren bir sızıntıda görüldü`);
  if (expiring) parts.push(en ? `${expiring} record(s) expire within 30 days` : `${expiring} kaydın 30 gün içinde bitiyor`);
  if (renewing.length) parts.push(en ? `${renewing.length} subscription(s) renew this week (${renewing.slice(0, 3).map((s) => s.name).join(", ")})` : `${renewing.length} aboneliğin bu hafta yenileniyor (${renewing.slice(0, 3).map((s) => s.name).join(", ")})`);
  if (!parts.length) return null;
  return { title: en ? "169 · Your week" : "169 · Haftalık özet", body: parts.join(" · ") };
}

export function digestState() {
  try {
    return { off: window.localStorage.getItem(DIGEST_OFF) === "1", lastWeek: window.localStorage.getItem(SENT) };
  } catch {
    return { off: true, lastWeek: null };
  }
}

export function markDigestSent(now = new Date()) {
  try { window.localStorage.setItem(SENT, isoWeek(now)); } catch { /* storage blocked */ }
}
