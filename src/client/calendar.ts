import type { OpenItem } from "@/client/types";

export type RecurrenceKind = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";
export type RecurrenceEndType = "never" | "until" | "count";
export type LeadTime = "0" | "15m" | "1h" | "1d" | "3d" | "7d";
export type EventColor = "emerald" | "amber" | "sky" | "rose";

export type CalendarEvent = {
  id: string;
  date: string;
  baseDate?: string;
  title: string;
  kind: "password" | "card" | "document" | "custom" | "google";
  itemId?: string;
  accountId?: string;
  allDay?: boolean;
  startTime?: string;
  endTime?: string;
  location?: string;
  notes?: string;
  color?: EventColor;
  recurrence?: RecurrenceKind;
  interval?: number;
  recurrenceEndType?: RecurrenceEndType;
  recurrenceUntil?: string;
  recurrenceCount?: number;
  leadTime?: LeadTime;
};

const SECRET_KEYS = /pass|password|totp|cvv|pin|cardnumber|iban|secret|note|body/i;

export function safeReminderTitle(raw: string) {
  const title = raw.replace(/\s+/g, " ").trim().slice(0, 80);
  return title || "169 hatırlatma";
}

export function cardExpiryDate(value: string) {
  const match = value.trim().match(/^(\d{1,2})\s*[\/.-]\s*(\d{2}|\d{4})$/);
  if (!match) return null;
  const month = Number(match[1]);
  let year = Number(match[2]);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0));
  return last.toISOString().slice(0, 10);
}

function parseIsoDateUtc(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatIsoDateUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addMonthsClamped(base: Date, monthsToAdd: number): Date {
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth() + monthsToAdd;
  const day = base.getUTCDate();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, lastDay)));
}

export function expandRecurringEvent(event: CalendarEvent, rangeStart: string, rangeEnd: string): CalendarEvent[] {
  const start = parseIsoDateUtc(event.date);
  const rStart = parseIsoDateUtc(rangeStart);
  const rEnd = parseIsoDateUtc(rangeEnd);
  if (!start || !rStart || !rEnd) return [];
  const rec = event.recurrence || "none";
  if (rec === "none") {
    return event.date >= rangeStart && event.date <= rangeEnd ? [{ ...event, baseDate: event.date }] : [];
  }
  const interval = Math.max(1, Math.min(99, Math.floor(Number(event.interval || 1))));
  const endType: RecurrenceEndType = event.recurrenceEndType || "never";
  const untilDate = endType === "until" && event.recurrenceUntil ? parseIsoDateUtc(event.recurrenceUntil) : null;
  const maxCount = endType === "count" ? Math.max(1, Math.min(500, Math.floor(Number(event.recurrenceCount || 1)))) : 2000;
  const hardEnd = untilDate && untilDate < rEnd ? untilDate : rEnd;

  const out: CalendarEvent[] = [];
  let count = 0;
  let step = 0;
  const MAX_STEPS = 2500;

  while (step < MAX_STEPS && count < maxCount) {
    let cur: Date;
    if (rec === "daily") {
      cur = new Date(start.getTime() + step * interval * 86_400_000);
    } else if (rec === "weekdays") {
      cur = new Date(start.getTime() + step * 86_400_000);
      const dow = cur.getUTCDay();
      step++;
      if (dow === 0 || dow === 6) continue;
      if (cur > hardEnd) break;
      count++;
      const iso = formatIsoDateUtc(cur);
      if (iso >= rangeStart && iso <= rangeEnd) {
        out.push({ ...event, id: `${event.id}@${iso}`, date: iso, baseDate: event.date });
      }
      continue;
    } else if (rec === "weekly") {
      cur = new Date(start.getTime() + step * interval * 7 * 86_400_000);
    } else if (rec === "monthly") {
      cur = addMonthsClamped(start, step * interval);
    } else {
      cur = addMonthsClamped(start, step * interval * 12);
    }
    step++;
    if (cur > hardEnd) break;
    count++;
    const iso = formatIsoDateUtc(cur);
    if (iso >= rangeStart && iso <= rangeEnd) {
      out.push({ ...event, id: `${event.id}@${iso}`, date: iso, baseDate: event.date });
    }
  }
  return out;
}

export function expandCalendarEventsForRange(events: readonly CalendarEvent[], rangeStart: string, rangeEnd: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const event of events) {
    out.push(...expandRecurringEvent(event, rangeStart, rangeEnd));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || "").localeCompare(b.startTime || "") || a.title.localeCompare(b.title));
}

export function vaultCalendarEvents(items: { item: OpenItem; accountId: string }[], lang: "tr" | "en"): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const { item, accountId } of items) {
    if (item.deletedAt) continue;
    if (item.data.template === "calendar" && item.data.fields.eventDate) {
      const f = item.data.fields;
      const rec = (["none", "daily", "weekdays", "weekly", "monthly", "yearly"].includes(f.recurrence || "") ? f.recurrence : "none") as RecurrenceKind;
      const endType = (["never", "until", "count"].includes(f.recurrenceEndType || "") ? f.recurrenceEndType : "never") as RecurrenceEndType;
      const color = (["emerald", "amber", "sky", "rose"].includes(f.color || "") ? f.color : "emerald") as EventColor;
      const leadTime = (["0", "15m", "1h", "1d", "3d", "7d"].includes(f.leadTime || "") ? f.leadTime : "0") as LeadTime;
      events.push({
        id: `custom:${item.id}`,
        date: f.eventDate,
        baseDate: f.eventDate,
        title: safeReminderTitle(item.data.name),
        kind: "custom",
        itemId: item.id,
        accountId,
        allDay: f.allDay !== "false",
        startTime: f.startTime || "",
        endTime: f.endTime || "",
        location: f.location || "",
        notes: item.data.body || item.data.note || "",
        color,
        recurrence: rec,
        interval: Math.max(1, Number(f.interval || 1) || 1),
        recurrenceEndType: endType,
        recurrenceUntil: f.recurrenceUntil || "",
        recurrenceCount: Number(f.recurrenceCount || 0) || undefined,
        leadTime,
      });
      continue;
    }
    const expiry = item.expiresOn || item.data.logins[0]?.expiresOn || item.data.fields.membership || null;
    if (expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
      events.push({
        id: `pass:${item.id}`,
        date: expiry,
        title: safeReminderTitle(lang === "tr" ? `Şifre süresi: ${item.data.name}` : `Password expiry: ${item.data.name}`),
        kind: "password",
        itemId: item.id,
        accountId,
        color: "amber",
      });
    }
    const cardDate = item.data.kind === "card" ? cardExpiryDate(item.data.fields.cardExpiry || "") : null;
    if (cardDate) {
      events.push({
        id: `card:${item.id}`,
        date: cardDate,
        title: safeReminderTitle(lang === "tr" ? `Kart süresi: ${item.data.name}` : `Card expiry: ${item.data.name}`),
        kind: "card",
        itemId: item.id,
        accountId,
        color: "sky",
      });
    }
    const docExpiry = item.data.kind === "document" ? item.data.fields.expiresOn || "" : "";
    if (docExpiry && /^\d{4}-\d{2}-\d{2}$/.test(docExpiry)) {
      events.push({
        id: `doc:${item.id}`,
        date: docExpiry,
        title: safeReminderTitle(lang === "tr" ? `Belge süresi: ${item.data.name}` : `Document expiry: ${item.data.name}`),
        kind: "document",
        itemId: item.id,
        accountId,
        color: "rose",
      });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export function googleEventUrl(event: CalendarEvent) {
  const day = event.date.replaceAll("-", "");
  const next = new Date(`${event.date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10).replaceAll("-", "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: safeReminderTitle(event.title),
    dates: `${day}/${end}`,
    details: "169 Password Manager reminder. No secrets are included.",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function icsEscape(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll("\n", "\\n");
}

export function exportIcs(events: CalendarEvent[]) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//169 Password Manager//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    if (SECRET_KEYS.test(event.title)) continue;
    const day = (event.baseDate || event.date).replaceAll("-", "");
    // v1.2.17: own events keep their time, place and repeat in the exported file.
    const timed = event.allDay === false && /^\d{2}:\d{2}$/.test(event.startTime || "");
    const rrule = event.recurrence && event.recurrence !== "none"
      ? `RRULE:FREQ=${({ daily: "DAILY", weekdays: "WEEKLY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" } as Record<string, string>)[event.recurrence]}${event.recurrence === "weekdays" ? ";BYDAY=MO,TU,WE,TH,FR" : ""}${(event.interval || 1) > 1 ? `;INTERVAL=${event.interval}` : ""}`
      : "";
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.id.replaceAll(":", "-")}@169.password`,
      timed ? `DTSTART:${day}T${event.startTime!.replace(":", "")}00` : `DTSTART;VALUE=DATE:${day}`,
      ...(timed && /^\d{2}:\d{2}$/.test(event.endTime || "") ? [`DTEND:${day}T${event.endTime!.replace(":", "")}00`] : []),
      ...(rrule ? [rrule] : []),
      ...(event.location ? [`LOCATION:${icsEscape(event.location)}`] : []),
      `SUMMARY:${icsEscape(safeReminderTitle(event.title))}`,
      "DESCRIPTION:169 Password Manager reminder. No secrets are included.",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function importIcs(text: string): { title: string; date: string }[] {
  const blocks = text.split(/BEGIN:VEVENT/i).slice(1);
  const events: { title: string; date: string }[] = [];
  for (const block of blocks) {
    const summary = block.match(/SUMMARY[^:]*:(.+)/i)?.[1]?.trim() || "";
    const stamp = block.match(/DTSTART[^:]*:(\d{8})/i)?.[1] || "";
    if (!summary || stamp.length !== 8) continue;
    if (SECRET_KEYS.test(summary)) continue;
    events.push({
      title: safeReminderTitle(summary.replaceAll("\\,", ",").replaceAll("\\n", " ")),
      date: `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`,
    });
  }
  return events;
}

// v1.2.17: full .ics import (Google / Outlook / Apple): folded lines, time, place, notes and simple repeats.
export type IcsEvent = { title: string; date: string; allDay: boolean; startTime: string; endTime: string; location: string; notes: string; recurrence: RecurrenceKind; interval: number };

function icsUnescape(s: string) {
  return s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

/** «20270105T143000Z» (UTC) → this device's local day / time; floating and all-day values stay as they are. */
function icsStamp(raw: string): [string, string, string?, string?] | null {
  const m = raw.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!m) return null;
  if (m[4] && m[7]) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
    const p = (n: number) => String(n).padStart(2, "0");
    return [raw, `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`, p(d.getHours()), p(d.getMinutes())];
  }
  return [raw, `${m[1]}${m[2]}${m[3]}`, m[4], m[5]];
}

export function importIcsFull(text: string): IcsEvent[] {
  const unfolded = String(text || "").replace(/\r?\n[ \t]/g, "");
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1).map((b) => b.split(/END:VEVENT/i)[0]);
  const out: IcsEvent[] = [];
  for (const block of blocks) {
    const prop = (name: string) => block.match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, "im"))?.[1]?.trim() || "";
    const summary = icsUnescape(prop("SUMMARY"));
    const start = icsStamp(prop("DTSTART"));
    if (!summary || !start) continue;
    if (SECRET_KEYS.test(summary)) continue;
    const end = icsStamp(prop("DTEND"));
    const allDay = !start[2];
    const rrule = prop("RRULE").toUpperCase();
    const freq = rrule.match(/FREQ=(\w+)/)?.[1] || "";
    const byWeekdays = /BYDAY=MO,TU,WE,TH,FR(?![,A-Z])/.test(rrule);
    const recurrence: RecurrenceKind = freq === "DAILY" ? "daily" : freq === "WEEKLY" ? (byWeekdays ? "weekdays" : "weekly") : freq === "MONTHLY" ? "monthly" : freq === "YEARLY" ? "yearly" : "none";
    out.push({
      title: safeReminderTitle(summary).slice(0, 80),
      date: `${start[1].slice(0, 4)}-${start[1].slice(4, 6)}-${start[1].slice(6, 8)}`,
      allDay,
      startTime: allDay ? "" : `${start[2]}:${start[3]}`,
      endTime: allDay || !end?.[2] ? "" : `${end[2]}:${end[3]}`,
      location: icsUnescape(prop("LOCATION")).slice(0, 120),
      notes: icsUnescape(prop("DESCRIPTION")).slice(0, 500),
      recurrence,
      interval: Math.max(1, Number(rrule.match(/INTERVAL=(\d+)/)?.[1] || 1)),
    });
  }
  return out;
}

export function monthMatrix(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const start = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: { date: string | null; day: number | null }[] = [];
  for (let i = 0; i < start; i++) cells.push({ date: null, day: null });
  for (let day = 1; day <= days; day++) {
    const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ date, day });
  }
  while (cells.length % 7) cells.push({ date: null, day: null });
  return cells;
}

export type DocumentExpiryStatus = {
  status: "none" | "expired" | "soon" | "ok";
  daysLeft: number | null;
};

export function documentExpiryStatus(expiresOn: string | null | undefined, now: Date = new Date()): DocumentExpiryStatus {
  const raw = String(expiresOn || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { status: "none", daysLeft: null };
  const targetUtc = Date.UTC(Number(raw.slice(0, 4)), Number(raw.slice(5, 7)) - 1, Number(raw.slice(8, 10)));
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysLeft = Math.round((targetUtc - todayUtc) / 86_400_000);
  if (daysLeft < 0) return { status: "expired", daysLeft };
  if (daysLeft <= 30) return { status: "soon", daysLeft };
  return { status: "ok", daysLeft };
}
