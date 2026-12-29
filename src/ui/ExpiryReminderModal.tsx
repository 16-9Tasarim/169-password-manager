"use client";

import { useRef, useState } from "react";
import { Check, Clock3, Trash2 } from "lucide-react";
import { emptyEntry, EXPIRY_CATEGORIES, type OpenItem } from "@/client/types";
import { useVault } from "@/ui/state";
import { SaveHead, useTopEscape } from "@/ui/SaveHead";

const REMIND_OPTIONS = [
  { days: "30", tr: "30 gün önce", en: "30 days before" },
  { days: "14", tr: "14 gün önce", en: "14 days before" },
  { days: "7", tr: "7 gün önce", en: "7 days before" },
  { days: "3", tr: "3 gün önce", en: "3 days before" },
  { days: "1", tr: "1 gün önce", en: "1 day before" },
  { days: "0", tr: "Aynı gün", en: "Same day" },
] as const;

const RECURRENCE_OPTIONS = [
  { id: "none", tr: "Tek seferlik", en: "One-time" },
  { id: "monthly", tr: "Aylık", en: "Monthly" },
  { id: "yearly", tr: "Yıllık", en: "Yearly" },
] as const;

export function ExpiryReminderModal() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const editor = v.expiryEditor;
  const existing: OpenItem | null = editor?.item || null;

  const [title, setTitle] = useState(existing?.data.name || "");
  const [category, setCategory] = useState(existing?.data.fields.expiryCategory || "subscription");
  const [expiresOn, setExpiresOn] = useState(
    existing?.data.fields.membership || existing?.expiresOn || "",
  );
  const [remindDays, setRemindDays] = useState(existing?.data.fields.remindDaysBefore || "30");
  const [recurrence, setRecurrence] = useState(existing?.data.fields.recurrence || "none");
  const [url, setUrl] = useState(existing?.data.url || "");
  const [note, setNote] = useState(existing?.data.note || "");
  const [saving, setSaving] = useState(false);

  const canSave = title.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(expiresOn);
  // v1.2.64: back, ×, Esc and a click outside save first; only «Vazgeç» throws the changes away.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [missing, setMissing] = useState(false);
  const now = JSON.stringify([title.trim(), category, expiresOn, remindDays, recurrence, url.trim(), note.trim()]);
  const [start] = useState(now);
  const dirty = existing ? now !== start : Boolean(title.trim() || expiresOn || url.trim() || note.trim());
  const closeSaving = () => {
    if (saving) return;
    if (!dirty) { v.setExpiryEditor(null); return; }
    if (!canSave) { setMissing(true); return; }
    void handleSave();
  };
  useTopEscape(boxRef, closeSaving);

  if (!editor) return null;

  async function handleSave() {
    if (!editor || !canSave || saving) return;
    setSaving(true);
    try {
      const base = existing ? { ...existing.data } : emptyEntry("memo");
      base.kind = "memo";
      base.template = "expiry";
      base.name = title.trim();
      base.url = url.trim();
      base.note = note.trim();
      base.fields = {
        ...base.fields,
        membership: expiresOn,
        expiryCategory: category,
        remindDaysBefore: remindDays,
        recurrence,
      };
      if (!(await v.saveItem(editor.email, base, existing))) return;
      v.setExpiryEditor(null);
      v.setToast({ text: en ? "Expiry reminder saved" : "Süre hatırlatması kaydedildi" });
    } catch {
      v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!existing || saving) return;
    setSaving(true);
    try {
      await v.trashItem(existing);
      v.setExpiryEditor(null);
      v.setToast({ text: en ? "Reminder moved to trash" : "Hatırlatma çöp kutusuna taşındı" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-back edit-back" ref={boxRef} onClick={(e) => { if (e.target === e.currentTarget) closeSaving(); }}>
      <div className="modal modal-flex edit-window expiry-modal" data-testid="expiry-reminder-modal">
        <SaveHead en={en} dirty={dirty} saving={saving} onClose={closeSaving} closeTestId="expiry-modal-close-btn" icon={<Clock3 size={17} />}
          title={existing ? (en ? "Edit Expiry Reminder" : "Süre Hatırlatmasını Düzenle") : (en ? "New Expiry Reminder" : "Yeni Süre Hatırlatması")}
          note={missing && !canSave ? (!title.trim() ? (en ? "Write a title to save it" : "Kaydetmek için başlık yaz") : (en ? "Pick the expiry date to save it" : "Kaydetmek için bitiş tarihini seç")) : undefined} />

        <div className="modal-body-scroll">
          <div className="form-grid">
            <label className="field form-full">
              {en ? "Reminder Title" : "Hatırlatma Başlığı"}
              <input
                data-testid="expiry-title-input"
                autoFocus
                value={title}
                placeholder={en ? "e.g. Domain Renewal, Passport, Car Insurance, Netflix" : "Örn. Domain Yenileme, Pasaport, Araç Sigortası, Netflix"}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>

            <div className="field form-full">
              <span>{en ? "Category / Type" : "Kategori / Tür"}</span>
              <div className="chip-row" data-testid="expiry-category-chips">
                {EXPIRY_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={category === cat.id ? "chip-btn active" : "chip-btn"}
                    onClick={() => setCategory(cat.id)}
                  >
                    {en ? cat.en : cat.tr}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              {en ? "Expiry Date" : "Bitiş Tarihi"}
              <input
                data-testid="expiry-date-input"
                type="date"
                required
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
              />
            </label>

            <label className="field">
              {en ? "Notify before" : "Kaç gün önce hatırlatılsın?"}
              <select
                data-testid="expiry-remind-select"
                value={remindDays}
                onChange={(e) => setRemindDays(e.target.value)}
              >
                {REMIND_OPTIONS.map((opt) => (
                  <option key={opt.days} value={opt.days}>{en ? opt.en : opt.tr}</option>
                ))}
              </select>
            </label>

            <label className="field">
              {en ? "Renewal / Recurrence" : "Tekrarlama / Otomatik yenileme"}
              <select
                data-testid="expiry-recurrence-select"
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value)}
              >
                {RECURRENCE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{en ? opt.en : opt.tr}</option>
                ))}
              </select>
            </label>

            <label className="field">
              {en ? "Related Web Address (Optional)" : "İlgili Web Adresi (İsteğe bağlı)"}
              <input
                value={url}
                placeholder="https://..."
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>

            <label className="field form-full">
              {en ? "Notes" : "Notlar"}
              <textarea
                rows={3}
                value={note}
                placeholder={en ? "Optional renewal notes or reference number..." : "İsteğe bağlı yenileme notu veya poliçe / referans numarası..."}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="modal-foot-sticky">
          {existing && (
            <button type="button" className="danger" style={{ marginRight: "auto" }} disabled={saving} onClick={() => void handleDelete()}>
              <Trash2 size={14} />{v.t("action.delete")}
            </button>
          )}
          <button type="button" className="ghost" onClick={() => v.setExpiryEditor(null)}>{v.t("action.cancel")}</button>
          <button
            type="button"
            className="primary"
            data-testid="expiry-save-btn"
            disabled={!canSave || saving}
            onClick={() => void handleSave()}
          >
            <Check size={15} />{v.t("action.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
