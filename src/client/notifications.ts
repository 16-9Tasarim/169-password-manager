import type { OpenItem } from "@/client/types";
import { expandCalendarEventsForRange, vaultCalendarEvents, type CalendarEvent, type LeadTime } from "@/client/calendar";

export type DueNotification = {
  key: string;
  title: string;
  body: string;
  at: string;
};

const EXPIRY_MILESTONES = [30, 14, 7, 3, 1, 0];

export function leadTimeMs(lead: LeadTime | undefined): number {
  switch (lead) {
    case "15m": return 15 * 60_000;
    case "1h": return 60 * 60_000;
    case "1d": return 86_400_000;
    case "3d": return 3 * 86_400_000;
    case "7d": return 7 * 86_400_000;
    default: return 0;
  }
}

function localIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function eventTriggerTime(event: CalendarEvent): Date {
  const [y, m, d] = event.date.split("-").map(Number);
  if (!event.allDay && event.startTime && /^\d{2}:\d{2}$/.test(event.startTime)) {
    const [hh, mm] = event.startTime.split(":").map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }
  return new Date(y, m - 1, d, 9, 0, 0, 0);
}

export function collectDueNotifications(
  items: { item: OpenItem; accountId: string }[],
  extraCalendarEvents: readonly CalendarEvent[] = [],
  now: Date = new Date(),
  lang: "tr" | "en" = "tr",
): DueNotification[] {
  const todayIso = localIsoDate(now);
  const rangeStart = addDaysIso(todayIso, -1);
  const rangeEnd = addDaysIso(todayIso, 31);
  const baseEvents = [...vaultCalendarEvents(items, lang), ...extraCalendarEvents];
  const expanded = expandCalendarEventsForRange(baseEvents, rangeStart, rangeEnd);
  const due: DueNotification[] = [];
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  for (const event of expanded) {
    if (event.kind === "custom" || event.kind === "google") {
      const target = eventTriggerTime(event);
      const fireAt = new Date(target.getTime() - leadTimeMs(event.leadTime));
      const windowEnd = new Date(target.getTime() + 60 * 60_000);
      if (now.getTime() >= fireAt.getTime() && now.getTime() <= windowEnd.getTime()) {
        const key = `cal:${event.id}:${event.leadTime || "0"}`;
        const timePart = !event.allDay && event.startTime ? ` (${event.startTime})` : "";
        due.push({
          key,
          title: lang === "en" ? `Reminder: ${event.title}` : `Hatırlatma: ${event.title}`,
          body: `${event.date}${timePart}${event.location ? ` · ${event.location}` : ""}`,
          at: fireAt.toISOString(),
        });
      }
      continue;
    }

    // Expiry-derived events (password, card, document) at 30, 7, 1, 0 days remaining
    const parts = event.date.split("-").map(Number);
    if (parts.length !== 3) continue;
    const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const daysLeft = Math.round((targetUtc - todayUtc) / 86_400_000);
    const sourceItem = event.itemId ? items.find((row) => row.item.id === event.itemId)?.item : undefined;
    const customDays = sourceItem?.data.fields.remindDaysBefore !== undefined && sourceItem.data.fields.remindDaysBefore !== ""
      ? Number(sourceItem.data.fields.remindDaysBefore)
      : null;
    const milestones = customDays !== null && Number.isFinite(customDays)
      ? Array.from(new Set([customDays, 1, 0]))
      : EXPIRY_MILESTONES;
    if (milestones.includes(daysLeft)) {
      const key = `exp:${event.id}:d${daysLeft}`;
      const body =
        daysLeft === 0
          ? (lang === "en" ? `Expires today (${event.date})` : `Bugün süresi doluyor (${event.date})`)
          : (lang === "en" ? `${daysLeft} day(s) remaining (${event.date})` : `${daysLeft} gün kaldı (${event.date})`);
      due.push({
        key,
        title: event.title,
        body,
        at: now.toISOString(),
      });
    }
  }
  return due;
}

export async function sendNativeNotification(title: string, body: string, tag?: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (window.desktopBridge?.notify) {
    try {
      return await window.desktopBridge.notify({ title, body, tag });
    } catch {
      return false;
    }
  }
  if (typeof Notification !== "undefined") {
    try {
      if (Notification.permission === "granted") {
        new Notification(title, { body, tag });
        return true;
      }
      if (Notification.permission === "default") {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          new Notification(title, { body, tag });
          return true;
        }
      }
    } catch {
      return false;
    }
  }
  return false;
}

export async function dispatchDueNotifications(
  items: { item: OpenItem; accountId: string }[],
  lang: "tr" | "en",
  now: Date = new Date(),
): Promise<number> {
  if (typeof window === "undefined") return 0;
  const due = collectDueNotifications(items, [], now, lang);
  let sent = 0;
  for (const n of due) {
    const storageKey = `pm169.notified.${n.key}`;
    try {
      if (localStorage.getItem(storageKey)) continue;
      const ok = await sendNativeNotification(n.title, n.body, n.key);
      if (ok) {
        localStorage.setItem(storageKey, now.toISOString());
        sent++;
      }
    } catch {
      /* ignore storage/notification errors */
    }
  }
  return sent;
}
