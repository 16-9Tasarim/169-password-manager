"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, CalendarDays, CalendarPlus, Clock3, Download, ExternalLink, MapPin, Pencil, Plus, Repeat, Trash2, Upload, X } from "lucide-react";
import { emptyEntry } from "@/client/types";
import {
  expandCalendarEventsForRange,
  exportIcs,
  googleEventUrl,
  importIcs, importIcsFull,
  monthMatrix,
  vaultCalendarEvents,
  type CalendarEvent,
  type EventColor,
  type LeadTime,
  type RecurrenceEndType,
  type RecurrenceKind,
} from "@/client/calendar";
import { connectGoogleCalendar, googleClientId, listGoogleEvents, pushGoogleEvent, readGoogleToken } from "@/client/googleCalendar";
import { sendNativeNotification } from "@/client/notifications";
import { useVault } from "@/ui/state";
import { SaveHead, useTopEscape } from "@/ui/SaveHead";
import { scopeAccounts } from "@/ui/accountScope";

type EventDraft = {
  itemId: string | null;
  accountId: string | null;
  title: string;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  location: string;
  notes: string;
  color: EventColor;
  recurrence: RecurrenceKind;
  interval: number;
  recurrenceEndType: RecurrenceEndType;
  recurrenceUntil: string;
  recurrenceCount: number;
  leadTime: LeadTime;
};

function makeEmptyEventDraft(date: string): EventDraft {
  return {
    itemId: null,
    accountId: null,
    title: "",
    date,
    allDay: true,
    startTime: "09:00",
    endTime: "10:00",
    location: "",
    notes: "",
    color: "emerald",
    recurrence: "none",
    interval: 1,
    recurrenceEndType: "never",
    recurrenceUntil: "",
    recurrenceCount: 10,
    leadTime: "0",
  };
}

const WEEKDAYS_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const COLOR_OPTIONS: { id: EventColor; tr: string; en: string; hex: string }[] = [
  { id: "emerald", tr: "Zümrüt", en: "Emerald", hex: "#10b981" },
  { id: "amber", tr: "Kehribar", en: "Amber", hex: "#f59e0b" },
  { id: "sky", tr: "Gök Mavi", en: "Sky", hex: "#38bdf8" },
  { id: "rose", tr: "Kırmızı", en: "Rose", hex: "#f43f5e" },
];

// v1.2.17: right-click menu on a day or an event — add / edit / delete / Google.
type CalMenuState = { x: number; y: number; date: string; event: CalendarEvent | null; confirm: boolean };

function CalMenu({ menu, en, dayEvents, onClose, onAdd, onEdit, onGoogle, onAskDelete, onDelete }: {
  menu: CalMenuState; en: boolean; dayEvents: CalendarEvent[];
  onClose: () => void; onAdd: () => void; onEdit: (e: CalendarEvent) => void; onGoogle: (e: CalendarEvent) => void;
  onAskDelete: (e: CalendarEvent) => void; onDelete: (e: CalendarEvent) => void;
}) {
  useEffect(() => {
    const close = () => onClose();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); window.removeEventListener("keydown", key); };
  }, [onClose]);
  const left = Math.min(menu.x, (typeof window !== "undefined" ? window.innerWidth : 1200) - 270);
  const top = Math.min(menu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 60 - dayEvents.length * 90);
  const target = menu.confirm ? menu.event : null;
  return (
    <>
      <div className="row-menu-back" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className="row-menu cal-menu" data-testid="cal-menu" style={{ left: Math.max(8, left), top: Math.max(8, top) }} role="menu">
        {target ? (
          <>
            <div className="row-menu-title">{en ? `Delete «${target.title}»?` : `«${target.title}» silinsin mi?`}</div>
            <button type="button" role="menuitem" className="danger strong" data-testid="cal-menu-delete-confirm" onClick={() => onDelete(target)}><Trash2 size={14} />{en ? "Yes, move to trash" : "Evet, çöpe at"}</button>
            <button type="button" role="menuitem" onClick={onClose}><X size={14} />{en ? "Cancel" : "Vazgeç"}</button>
          </>
        ) : (
          <>
            <div className="row-menu-title">{menu.date}</div>
            {!menu.event && <button type="button" role="menuitem" data-testid="cal-menu-add" onClick={onAdd}><Plus size={14} />{en ? "New event on this day" : "Bu güne yeni kayıt"}</button>}
            {dayEvents.map((ev) => (
              <div key={ev.id} className="cal-menu-group">
                {dayEvents.length > 1 || !menu.event ? <div className="row-menu-sub"><span className={`cal-dot color-${ev.color || "emerald"}`} />{ev.title}</div> : null}
                {ev.kind === "custom" ? (
                  <>
                    <button type="button" role="menuitem" data-testid="cal-menu-edit" onClick={() => onEdit(ev)}><Pencil size={14} />{en ? "Edit" : "Düzenle"}</button>
                    <button type="button" role="menuitem" className="danger" data-testid="cal-menu-delete" onClick={() => onAskDelete(ev)}><Trash2 size={14} />{en ? "Delete…" : "Sil…"}</button>
                  </>
                ) : ev.itemId ? (
                  <button type="button" role="menuitem" onClick={() => onEdit(ev)}><ExternalLink size={14} />{en ? "Open in vault" : "Kasada aç"}</button>
                ) : null}
                <button type="button" role="menuitem" onClick={() => onGoogle(ev)}><CalendarPlus size={14} />{en ? "Add to Google Calendar" : "Google Takvim'e ekle"}</button>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

export function CalendarView() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [calMenu, setCalMenu] = useState<CalMenuState | null>(null);
  const [googleEvents, setGoogleEvents] = useState<CalendarEvent[]>([]);
  const [modalDraft, setModalDraft] = useState<EventDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const items = useMemo(
    // v1.2.22: only the selected account's events («Tüm hesaplar» shows every account).
    () => scopeAccounts(v.accounts, v.active).flatMap((account) => account.items.map((item) => ({ item, accountId: account.accountId }))),
    [v.accounts, v.active],
  );
  const baseEvents = useMemo(
    () => [...vaultCalendarEvents(items, v.settings.lang), ...googleEvents],
    [items, googleEvents, v.settings.lang],
  );

  const cells = useMemo(() => monthMatrix(year, month), [year, month]);
  const monthStart = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthEnd = `${year}-${String(month + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  const monthEvents = useMemo(
    () => expandCalendarEventsForRange(baseEvents, monthStart, monthEnd),
    [baseEvents, monthStart, monthEnd],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of monthEvents) {
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [monthEvents]);

  const selectedDayEvents = useMemo(() => {
    if (selectedDate >= monthStart && selectedDate <= monthEnd) {
      return eventsByDate.get(selectedDate) || [];
    }
    return expandCalendarEventsForRange(baseEvents, selectedDate, selectedDate);
  }, [selectedDate, monthStart, monthEnd, eventsByDate, baseEvents]);

  const upcomingEnd = useMemo(() => {
    const d = new Date(`${todayIso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 90);
    return d.toISOString().slice(0, 10);
  }, [todayIso]);

  const upcoming = useMemo(
    () => expandCalendarEventsForRange(baseEvents, todayIso, upcomingEnd).slice(0, 20),
    [baseEvents, todayIso, upcomingEnd],
  );

  const active = v.accounts.find((account) => account.accountId === v.active && !account.locked) || v.accounts.find((account) => !account.locked);

  // v1.2.64: back, ×, Esc and a click outside save first; only «Vazgeç» throws the changes away.
  const eventBox = useRef<HTMLDivElement | null>(null);
  const eventStart = useRef<EventDraft | null>(null);
  const [eventSaving, setEventSaving] = useState(false);
  const eventDirty = Boolean(modalDraft && eventStart.current && (modalDraft.itemId
    ? JSON.stringify(modalDraft) !== JSON.stringify(eventStart.current)
    : modalDraft.title.trim() || modalDraft.notes.trim() || modalDraft.location.trim()));
  const discardEvent = () => { setModalDraft(null); setConfirmDelete(false); };
  const closeEvent = () => { if (!modalDraft || eventSaving) return; if (eventDirty) void saveModalEvent(); else discardEvent(); };
  useTopEscape(eventBox, closeEvent);
  function openEvent(draft: EventDraft) { eventStart.current = draft; setModalDraft(draft); }

  useEffect(() => {
    const token = readGoogleToken();
    if (!token) return;
    void listGoogleEvents(token).then((rows) => setGoogleEvents(rows.map((row) => ({ ...row, kind: "google" as const })))).catch(() => undefined);
  }, []);

  function openNewForDate(dateStr: string) {
    setConfirmDelete(false);
    openEvent(makeEmptyEventDraft(dateStr));
  }

  function openEditEvent(event: CalendarEvent) {
    setConfirmDelete(false);
    if (event.kind === "custom" && event.itemId) {
      const found = items.find((row) => row.item.id === event.itemId);
      const baseDate = event.baseDate || found?.item.data.fields.eventDate || event.date;
      openEvent({
        itemId: event.itemId,
        accountId: event.accountId || active?.accountId || null,
        title: event.title,
        date: baseDate,
        allDay: event.allDay !== false,
        startTime: event.startTime || "09:00",
        endTime: event.endTime || "10:00",
        location: event.location || "",
        notes: event.notes || found?.item.data.body || "",
        color: event.color || "emerald",
        recurrence: event.recurrence || "none",
        interval: event.interval || 1,
        recurrenceEndType: event.recurrenceEndType || "never",
        recurrenceUntil: event.recurrenceUntil || "",
        recurrenceCount: event.recurrenceCount || 10,
        leadTime: event.leadTime || "0",
      });
      return;
    }
    // For expiry-derived items, jump directly to that item in the vault editor
    if (event.itemId) {
      const found = items.find((row) => row.item.id === event.itemId);
      if (found) {
        v.setActive(found.accountId);
        v.setEditor({ email: found.accountId, item: found.item, draft: found.item.data });
      }
    }
  }

  async function saveModalEvent() {
    if (!modalDraft || eventSaving) return;
    // a cleared date falls back to the day the window was opened for, an empty title gets a plain one: nothing typed is lost
    const date = modalDraft.date || eventStart.current?.date || selectedDate;
    const title = modalDraft.title.trim() || modalDraft.notes.trim().split("\n")[0] || (en ? "Untitled event" : "Başlıksız kayıt");
    const targetAccountId = modalDraft.accountId || active?.accountId;
    if (!targetAccountId) return;
    const existingRow = modalDraft.itemId ? items.find((row) => row.item.id === modalDraft.itemId) : null;
    const draft = existingRow ? { ...existingRow.item.data } : emptyEntry("memo");
    draft.template = "calendar";
    draft.name = title.slice(0, 80);
    draft.body = modalDraft.notes.trim();
    draft.note = modalDraft.notes.trim();
    draft.fields = {
      ...(existingRow?.item.data.fields || {}),
      eventDate: date,
      tags: "takvim",
      allDay: modalDraft.allDay ? "true" : "false",
      startTime: modalDraft.allDay ? "" : modalDraft.startTime,
      endTime: modalDraft.allDay ? "" : modalDraft.endTime,
      location: modalDraft.location.trim(),
      color: modalDraft.color,
      recurrence: modalDraft.recurrence,
      interval: String(Math.max(1, Math.floor(Number(modalDraft.interval || 1)))),
      recurrenceEndType: modalDraft.recurrence === "none" ? "never" : modalDraft.recurrenceEndType,
      recurrenceUntil: modalDraft.recurrence !== "none" && modalDraft.recurrenceEndType === "until" ? modalDraft.recurrenceUntil : "",
      recurrenceCount: modalDraft.recurrence !== "none" && modalDraft.recurrenceEndType === "count" ? String(Math.max(1, Number(modalDraft.recurrenceCount || 1))) : "",
      leadTime: modalDraft.leadTime,
    };
    setEventSaving(true);
    try {
      if (!(await v.saveItem(targetAccountId, draft, existingRow?.item || null))) return;
    } catch {
      v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
      return;
    } finally {
      setEventSaving(false);
    }
    setSelectedDate(date);
    setModalDraft(null);
    setConfirmDelete(false);
    v.setToast({
      text: existingRow
        ? (en ? "Calendar event updated." : "Takvim kaydı güncellendi.")
        : (en ? "Calendar event added." : "Takvim kaydı eklendi."),
    });
  }

  async function deleteModalEvent() {
    if (!modalDraft?.itemId) return;
    const existingRow = items.find((row) => row.item.id === modalDraft.itemId);
    if (!existingRow) return;
    await v.trashItem(existingRow.item);
    setModalDraft(null);
    setConfirmDelete(false);
    v.setToast({ text: en ? "Calendar event deleted." : "Takvim kaydı silindi." });
  }

  function downloadIcs() {
    const blob = new Blob([exportIcs(baseEvents.filter((event) => event.kind !== "google"))], { type: "text/calendar" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "169-reminders.ics";
    link.click();
    URL.revokeObjectURL(url);
  }

  // v1.2.17: full import (time, place, notes, repeat) and no duplicates when the same file is imported twice.
  const [ioOpen, setIoOpen] = useState(false);
  const [importing, setImporting] = useState("");
  async function onImport(file: File) {
    if (!active) return;
    const parsed = importIcsFull(await file.text());
    if (!parsed.length) {
      v.setToast({ text: en ? "No events found in this file." : "Bu dosyada takvim kaydı bulunamadı.", tone: "error" });
      return;
    }
    const have = new Set(baseEvents.filter((e) => e.kind === "custom").map((e) => `${(e.baseDate || e.date)}|${e.title.trim().toLocaleLowerCase("tr")}`));
    let added = 0;
    let skipped = 0;
    for (const row of parsed) {
      const key = `${row.date}|${row.title.trim().toLocaleLowerCase("tr")}`;
      if (have.has(key)) { skipped++; continue; }
      have.add(key);
      const draft = emptyEntry("memo");
      draft.template = "calendar";
      draft.name = row.title;
      draft.body = row.notes;
      draft.note = row.notes;
      draft.fields = {
        eventDate: row.date, tags: "takvim", allDay: row.allDay ? "true" : "false", startTime: row.startTime, endTime: row.endTime,
        location: row.location, color: "cyan", recurrence: row.recurrence, interval: String(row.interval), recurrenceEndType: "never", recurrenceUntil: "", recurrenceCount: "", leadTime: "0",
      };
      setImporting(`${added + skipped + 1}/${parsed.length}`);
      try { await v.saveItem(active.accountId, draft); added++; } catch { skipped++; }
    }
    setImporting("");
    setIoOpen(false);
    v.setToast({ text: en ? `${added} events imported${skipped ? `, ${skipped} already there` : ""}.` : `${added} takvim kaydı içe aktarıldı${skipped ? `, ${skipped} tanesi zaten vardı` : ""}.` });
  }

  async function connect() {
    try {
      const token = await connectGoogleCalendar();
      const rows = await listGoogleEvents(token);
      setGoogleEvents(rows.map((row) => ({ ...row, kind: "google" as const })));
    } catch {
      v.setToast({ text: v.t("cal.googleNeed") });
    }
  }

  async function push(event: CalendarEvent) {
    const token = readGoogleToken();
    if (token) {
      try {
        await pushGoogleEvent(token, event.title, event.date);
        v.setToast({ text: v.t("cal.pushed") });
        return;
      } catch {
        /* fall through */
      }
    }
    window.open(googleEventUrl(event), "_blank", "noopener,noreferrer");
  }

  async function sendTestNotification() {
    const ok = await sendNativeNotification(
      en ? "169 Password Manager — Test Notification" : "169 Password Manager — Test Bildirimi",
      en ? "Desktop reminders for expiry dates and calendar events are active." : "Süre hatırlatmaları ve takvim etkinlikleri için PC bildirimleri aktif.",
      "pm169-test",
    );
    v.setToast({
      text: ok
        ? (en ? "Test notification sent." : "Test bildirimi gönderildi.")
        : (en ? "System notification permission is disabled or unavailable." : "Sistem bildirim izni kapalı veya tarayıcıda desteklenmiyor."),
      tone: ok ? "ok" : "error",
    });
  }

  const recurrenceLabel = (ev: CalendarEvent) => {
    if (!ev.recurrence || ev.recurrence === "none") return "";
    const map: Record<RecurrenceKind, string> = en
      ? { none: "", daily: "Daily", weekdays: "Weekdays", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }
      : { none: "", daily: "Her gün", weekdays: "Hafta içi", weekly: "Her hafta", monthly: "Her ay", yearly: "Her yıl" };
    return map[ev.recurrence] || "";
  };

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
        <div className="brand">
          <span className="badge-icon personal"><CalendarDays size={18} strokeWidth={1.75} /></span>
          <h2 style={{ margin: 0 }}>{v.t("nav.calendar")}</h2>
        </div>
        <div className="row">
          <button type="button" className="ghost" data-testid="cal-test-notify-btn" onClick={() => void sendTestNotification()}>
            <Bell size={15} />{en ? "Send test notification" : "Test bildirimi gönder"}
          </button>
          <button type="button" className="primary" onClick={() => openNewForDate(selectedDate)}>
            <Plus size={15} />{en ? "New event" : "Yeni kayıt ekle"}
          </button>
        </div>
      </div>

      <p className="muted">{v.t("cal.safe")}</p>

      <div className="row" style={{ flexWrap: "wrap" }}>
        <button type="button" className="ghost" onClick={() => { const next = new Date(year, month - 1, 1); setYear(next.getFullYear()); setMonth(next.getMonth()); }}>{v.t("cal.prev")}</button>
        <strong>{year}-{String(month + 1).padStart(2, "0")}</strong>
        <button type="button" className="ghost" onClick={() => { const next = new Date(year, month + 1, 1); setYear(next.getFullYear()); setMonth(next.getMonth()); }}>{v.t("cal.next")}</button>
        <button type="button" className="ghost" onClick={() => { setYear(now.getFullYear()); setMonth(now.getMonth()); setSelectedDate(todayIso); }}>{en ? "Today" : "Bugün"}</button>
        <button type="button" className="ghost" onClick={() => void connect()}>{v.t("cal.connect")}</button>
        <button type="button" className="ghost" data-testid="cal-io-btn" onClick={() => setIoOpen(true)}><Upload size={14} />{en ? "Import / Export" : "İçe / Dışa aktar"}</button>
        {!googleClientId() && <span className="muted" style={{ fontSize: 12 }}>{v.t("cal.googleOptional")}</span>}
      </div>

      <div className="cal-weekdays">
        {(en ? WEEKDAYS_EN : WEEKDAYS_TR).map((d) => <div key={d}>{d}</div>)}
      </div>

      <div className="cal-grid">
        {cells.map((cell, index) => {
          if (!cell.date) {
            return <div key={`e${index}`} className="cal-cell empty" aria-hidden="true" />;
          }
          const dayEvents = eventsByDate.get(cell.date) || [];
          const isSelected = cell.date === selectedDate;
          const isToday = cell.date === todayIso;
          return (
            <button
              key={cell.date}
              type="button"
              data-testid={`cal-day-${cell.date}`}
              className={`cal-cell clickable ${isSelected ? "selected" : ""} ${isToday ? "today" : ""}`}
              onClick={() => {
                // v1.2.17: empty day → new event right away; a day with events → show them below
                setSelectedDate(cell.date!);
                if (!dayEvents.length) openNewForDate(cell.date!);
              }}
              onDoubleClick={() => openNewForDate(cell.date!)}
              onContextMenu={(e) => { e.preventDefault(); setSelectedDate(cell.date!); setCalMenu({ x: e.clientX, y: e.clientY, date: cell.date!, event: null, confirm: false }); }}
              title={dayEvents.length ? (en ? "Click: show · double-click: add · right-click: menu" : "Tıkla: göster · çift tıkla: ekle · sağ tık: menü") : (en ? "Click to add an event" : "Kayıt eklemek için tıkla")}
            >
              <span className="cal-day-num">{cell.day}</span>
              {dayEvents.slice(0, 3).map((event) => (
                <em
                  key={event.id}
                  className={`cal-chip color-${event.color || "emerald"}`}
                  data-testid="cal-chip"
                  onClick={(e) => { e.stopPropagation(); setSelectedDate(cell.date!); openEditEvent(event); }}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setSelectedDate(cell.date!); setCalMenu({ x: e.clientX, y: e.clientY, date: cell.date!, event, confirm: false }); }}
                >
                  <span className="cal-dot" />
                  {event.title}
                </em>
              ))}
              {dayEvents.length > 3 && <em className="cal-more">+{dayEvents.length - 3}</em>}
            </button>
          );
        })}
      </div>

      {ioOpen && (
        <div className="modal-back" data-testid="cal-io-modal" onClick={(e) => { if (e.target === e.currentTarget && !importing) setIoOpen(false); }}>
          <div className="modal stack cal-io" style={{ maxWidth: 620, position: "relative" }}>
            <button type="button" className="iconbtn modal-close-btn modal-x-float" aria-label={en ? "Close" : "Kapat"} onClick={() => !importing && setIoOpen(false)}><X size={17} /></button>
            <h2 style={{ margin: 0 }}>{en ? "Import / Export calendar" : "Takvimi içe / dışa aktar"}</h2>
            <section className="cal-io-box">
              <h3><Upload size={16} />{en ? "Import from another calendar" : "Başka bir takvimden içe aktar"}</h3>
              <p className="muted">{en ? "Download your calendar as an .ics file, then choose it here. Time, place, notes and repeats come along; events already here are skipped." : "Takvimini .ics dosyası olarak indir, sonra burada seç. Saat, yer, not ve tekrar bilgisi de gelir; zaten olan kayıtlar atlanır."}</p>
              <ul className="cal-io-steps">
                <li><strong>Google Takvim</strong> — {en ? "calendar.google.com → ⚙ Settings → Import & export → Export (zip, open it to get the .ics)." : "calendar.google.com → ⚙ Ayarlar → İçe ve dışa aktar → Dışa aktar (zip iner; içindeki .ics dosyasını seç)."}</li>
                <li><strong>Outlook</strong> — {en ? "outlook.com → Settings → Calendar → Shared calendars → Publish → ICS link (open it to download)." : "outlook.com → Ayarlar → Takvim → Paylaşılan takvimler → Yayımla → ICS bağlantısı (açınca dosya iner)."}</li>
                <li><strong>Apple Takvim</strong> — {en ? "Mac: Calendar → select the calendar → File → Export → Export…" : "Mac: Takvim → takvimi seç → Dosya → Dışa Aktar → Dışa Aktar…"}</li>
              </ul>
              <label className="primary filebtn" data-testid="cal-import-pick">
                {importing ? <><Clock3 size={14} />{importing}</> : <><Upload size={14} />{en ? "Choose .ics file" : ".ics dosyası seç"}</>}
                <input type="file" accept=".ics,text/calendar" hidden disabled={!!importing} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onImport(f); }} />
              </label>
            </section>
            <section className="cal-io-box">
              <h3><Download size={16} />{en ? "Export to another calendar" : "Başka bir takvime dışa aktar"}</h3>
              <p className="muted">{en ? "Downloads 169-reminders.ics with your events and reminder dates — never passwords or card numbers." : "Kayıtlarını ve hatırlatma tarihlerini 169-reminders.ics olarak indirir; şifre ya da kart numarası asla içinde olmaz."}</p>
              <ul className="cal-io-steps">
                <li><strong>Google Takvim</strong> — {en ? "⚙ Settings → Import & export → Import → choose the file." : "⚙ Ayarlar → İçe ve dışa aktar → İçe aktar → dosyayı seç."}</li>
                <li><strong>Outlook</strong> — {en ? "Calendar → Add calendar → Upload from file." : "Takvim → Takvim ekle → Dosyadan yükle."}</li>
                <li><strong>Apple Takvim</strong> — {en ? "File → Import… (or double-click the file)." : "Dosya → İçe Aktar… (ya da dosyaya çift tıkla)."}</li>
              </ul>
              <button type="button" className="ghost" data-testid="cal-export-btn" onClick={downloadIcs}><Download size={14} />{en ? "Download .ics file" : ".ics dosyasını indir"}</button>
            </section>
          </div>
        </div>
      )}

      <p className="muted cal-hint">{en ? "Click an empty day to add · click an event to edit · right-click for more" : "Boş güne tıkla: ekle · kayda tıkla: düzenle · sağ tık: ekle / düzenle / sil"}</p>

      {calMenu && (
        <CalMenu
          menu={calMenu}
          en={en}
          dayEvents={calMenu.event ? [calMenu.event] : (eventsByDate.get(calMenu.date) || expandCalendarEventsForRange(baseEvents, calMenu.date, calMenu.date))}
          onClose={() => setCalMenu(null)}
          onAdd={() => { setCalMenu(null); openNewForDate(calMenu.date); }}
          onEdit={(ev) => { setCalMenu(null); openEditEvent(ev); }}
          onGoogle={(ev) => { setCalMenu(null); void push(ev); }}
          onAskDelete={(ev) => setCalMenu({ ...calMenu, event: ev, confirm: true })}
          onDelete={(ev) => {
            setCalMenu(null);
            const row = items.find((r) => r.item.id === ev.itemId);
            if (row) void v.trashItem(row.item).then(() => v.setToast({ text: en ? "Calendar event deleted." : "Takvim kaydı silindi." }));
          }}
        />
      )}

      <section className="cal-day-panel" data-testid="cal-day-panel">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <strong style={{ fontSize: 16 }}>{selectedDate}</strong>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {selectedDayEvents.length
                ? (en ? `${selectedDayEvents.length} item(s) on this day` : `Bu günde ${selectedDayEvents.length} kayıt var`)
                : (en ? "No reminders on this day yet." : "Bu gün için henüz kayıt yok.")}
            </div>
          </div>
          <button type="button" className="primary" data-testid="cal-day-add-btn" onClick={() => openNewForDate(selectedDate)}>
            <Plus size={15} />{en ? "Add event" : "Yeni kayıt ekle"}
          </button>
        </div>

        <div className="stack" style={{ marginTop: 10 }}>
          {selectedDayEvents.map((event) => (
            <div key={event.id} className="item cal-event-row" data-testid="cal-day-event-row">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row" style={{ gap: 8, alignItems: "center" }}>
                  <span className={`cal-dot color-${event.color || "emerald"}`} />
                  <strong>{event.title}</strong>
                  {recurrenceLabel(event) && (
                    <span className="pill" style={{ fontSize: 11 }}><Repeat size={11} /> {recurrenceLabel(event)}</span>
                  )}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {!event.allDay && event.startTime ? `${event.startTime}${event.endTime ? `–${event.endTime}` : ""} · ` : ""}
                  {event.location ? `${event.location} · ` : ""}
                  {event.notes ? event.notes.slice(0, 90) : event.date}
                </div>
              </div>
              <div className="row">
                {event.kind === "custom" ? (
                  <button type="button" className="ghost" data-testid="cal-event-edit-btn" onClick={() => openEditEvent(event)}>
                    <Pencil size={14} />{en ? "Edit" : "Düzenle"}
                  </button>
                ) : event.itemId ? (
                  <button type="button" className="ghost" onClick={() => openEditEvent(event)}>
                    <ExternalLink size={14} />{en ? "Open in vault" : "Kasada aç"}
                  </button>
                ) : null}
                <button type="button" className="ghost" onClick={() => void push(event)}>{v.t("cal.addGoogle")}</button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <h3>{v.t("cal.agenda")}</h3>
      {upcoming.map((event) => (
        <div key={event.id} className="item">
          <div>
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <span className={`cal-dot color-${event.color || "emerald"}`} />
              <strong>{event.title}</strong>
            </div>
            <div className="muted">{event.date}{!event.allDay && event.startTime ? ` · ${event.startTime}` : ""}</div>
          </div>
          <div className="row">
            {event.kind === "custom" && (
              <button type="button" className="ghost" onClick={() => openEditEvent(event)}><Pencil size={14} /></button>
            )}
            <button type="button" className="ghost" onClick={() => void push(event)}>{v.t("cal.addGoogle")}</button>
          </div>
        </div>
      ))}

      {modalDraft && (
        <div className="modal-back edit-back" ref={eventBox} onClick={(e) => { if (e.target === e.currentTarget) closeEvent(); }}>
          <div className="modal modal-flex edit-window cal-modal" data-testid="cal-event-modal">
            <SaveHead en={en} dirty={eventDirty} saving={eventSaving} onClose={closeEvent}
              title={modalDraft.itemId ? (en ? "Edit Calendar Event" : "Takvim Kaydını Düzenle") : (en ? "New Calendar Event" : "Yeni Takvim Kaydı")} />
            <div className="modal-body-scroll">
            <div className="form-grid">
              <label className="field form-full">
                {en ? "Title" : "Başlık"}
                <input
                  data-testid="cal-modal-title"
                  value={modalDraft.title}
                  onChange={(e) => setModalDraft({ ...modalDraft, title: e.target.value })}
                  placeholder={en ? "e.g. Domain renewal, Insurance payment" : "Örn. Domain yenileme, Kasko ödemesi, Vergi hatırlatması"}
                />
              </label>

              <label className="field">
                {en ? "Date" : "Tarih"}
                <input
                  type="date"
                  data-testid="cal-modal-date"
                  value={modalDraft.date}
                  onChange={(e) => setModalDraft({ ...modalDraft, date: e.target.value })}
                />
              </label>

              <label className="field">
                {en ? "Remind before" : "Önceden Hatırlat"}
                <select
                  data-testid="cal-modal-leadtime"
                  value={modalDraft.leadTime}
                  onChange={(e) => setModalDraft({ ...modalDraft, leadTime: e.target.value as LeadTime })}
                >
                  <option value="0">{en ? "At time of event" : "Tam zamanında"}</option>
                  <option value="15m">{en ? "15 minutes before" : "15 dk önce"}</option>
                  <option value="1h">{en ? "1 hour before" : "1 saat önce"}</option>
                  <option value="1d">{en ? "1 day before" : "1 gün önce"}</option>
                  <option value="3d">{en ? "3 days before" : "3 gün önce"}</option>
                  <option value="7d">{en ? "1 week before" : "1 hafta önce"}</option>
                </select>
              </label>

              <label className="row form-full" style={{ alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={modalDraft.allDay}
                  onChange={(e) => setModalDraft({ ...modalDraft, allDay: e.target.checked })}
                />
                <Clock3 size={14} />
                {en ? "All day" : "Tüm gün"}
              </label>

              {!modalDraft.allDay && (
                <>
                  <label className="field">
                    {en ? "Start time" : "Başlangıç saati"}
                    <input type="time" value={modalDraft.startTime} onChange={(e) => setModalDraft({ ...modalDraft, startTime: e.target.value })} />
                  </label>
                  <label className="field">
                    {en ? "End time" : "Bitiş saati"}
                    <input type="time" value={modalDraft.endTime} onChange={(e) => setModalDraft({ ...modalDraft, endTime: e.target.value })} />
                  </label>
                </>
              )}

              <label className="field">
                {en ? "Repeat" : "Tekrarlama"}
                <select
                  data-testid="cal-modal-recurrence"
                  value={modalDraft.recurrence}
                  onChange={(e) => setModalDraft({ ...modalDraft, recurrence: e.target.value as RecurrenceKind })}
                >
                  <option value="none">{en ? "One-time" : "Tek seferlik"}</option>
                  <option value="daily">{en ? "Daily" : "Her gün"}</option>
                  <option value="weekdays">{en ? "Weekdays (Mon–Fri)" : "Hafta içi (Pzt–Cum)"}</option>
                  <option value="weekly">{en ? "Weekly" : "Her hafta"}</option>
                  <option value="monthly">{en ? "Monthly" : "Her ay"}</option>
                  <option value="yearly">{en ? "Yearly" : "Her yıl"}</option>
                </select>
              </label>

              {modalDraft.recurrence !== "none" && modalDraft.recurrence !== "weekdays" && (
                <label className="field">
                  {en ? "Every (interval)" : "Tekrar aralığı"}
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={modalDraft.interval}
                    onChange={(e) => setModalDraft({ ...modalDraft, interval: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </label>
              )}

              {modalDraft.recurrence !== "none" && (
                <>
                  <label className="field">
                    {en ? "Repeat ends" : "Tekrar bitişi"}
                    <select
                      data-testid="cal-modal-rec-end"
                      value={modalDraft.recurrenceEndType}
                      onChange={(e) => setModalDraft({ ...modalDraft, recurrenceEndType: e.target.value as RecurrenceEndType })}
                    >
                      <option value="never">{en ? "Never (ongoing)" : "Sürekli"}</option>
                      <option value="until">{en ? "On date" : "Belirli tarihe kadar"}</option>
                      <option value="count">{en ? "After N occurrences" : "Belirli tekrar sayısı"}</option>
                    </select>
                  </label>

                  {modalDraft.recurrenceEndType === "until" && (
                    <label className="field">
                      {en ? "End date" : "Bitiş tarihi"}
                      <input
                        type="date"
                        value={modalDraft.recurrenceUntil}
                        onChange={(e) => setModalDraft({ ...modalDraft, recurrenceUntil: e.target.value })}
                      />
                    </label>
                  )}

                  {modalDraft.recurrenceEndType === "count" && (
                    <label className="field">
                      {en ? "Number of times" : "Tekrar sayısı"}
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={modalDraft.recurrenceCount}
                        onChange={(e) => setModalDraft({ ...modalDraft, recurrenceCount: Math.max(1, Number(e.target.value) || 1) })}
                      />
                    </label>
                  )}
                </>
              )}

              <label className="field form-full">
                <span><MapPin size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />{en ? "Location / Link" : "Konum / Bağlantı"}</span>
                <input
                  value={modalDraft.location}
                  onChange={(e) => setModalDraft({ ...modalDraft, location: e.target.value })}
                  placeholder={en ? "Office, address, or meeting URL" : "Ofis, adres veya toplantı bağlantısı"}
                />
              </label>

              <div className="field form-full">
                <span>{en ? "Color" : "Kategori Rengi"}</span>
                <div className="row" style={{ gap: 8 }}>
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`ghost ${modalDraft.color === c.id ? "on" : ""}`}
                      onClick={() => setModalDraft({ ...modalDraft, color: c.id })}
                    >
                      <span className="cal-dot" style={{ background: c.hex }} />
                      {en ? c.en : c.tr}
                    </button>
                  ))}
                </div>
              </div>

              <label className="field form-full">
                {en ? "Notes / Description" : "Detaylı Açıklama / Notlar"}
                <textarea
                  data-testid="cal-modal-notes"
                  rows={3}
                  value={modalDraft.notes}
                  onChange={(e) => setModalDraft({ ...modalDraft, notes: e.target.value })}
                  placeholder={en ? "Additional details..." : "Ek açıklamalar, hatırlatma notları..."}
                />
              </label>
            </div>

            </div>
            <div className="modal-foot-sticky">
              {modalDraft.itemId && (
                confirmDelete ? (
                  <button type="button" className="danger" data-testid="cal-modal-delete-confirm" onClick={() => void deleteModalEvent()}>
                    <Trash2 size={14} />{en ? "Confirm delete" : "Emin misin? Sil"}
                  </button>
                ) : (
                  <button type="button" className="ghost bio-disable-btn" data-testid="cal-modal-delete" onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={14} />{en ? "Delete" : "Sil"}
                  </button>
                )
              )}
              <span style={{ flex: 1 }} />
              <button type="button" className="ghost" onClick={discardEvent}>{v.t("action.cancel")}</button>
              <button type="button" className="primary" data-testid="cal-modal-save" disabled={eventSaving || !modalDraft.title.trim() || !modalDraft.date} onClick={() => void saveModalEvent()}>{v.t("action.save")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
