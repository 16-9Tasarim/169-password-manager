"use client";

import { useEffect, useState } from "react";
import { Check, Clock3, Trash2, X } from "lucide-react";
import { emptyEntry, EXPIRY_CATEGORIES, type OpenItem } from "@/client/types";
import { useVault } from "@/ui/state";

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") v.setExpiryEditor(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v]);

  if (!editor) return null;

  const canSave = title.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(expiresOn);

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
      await v.saveItem(editor.email, base, existing);
      v.setExpiryEditor(null);
      v.setToast({ text: en ? "Expiry reminder saved" : "Süre hatırlatması kaydedildi" });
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
    <div className="modal-back" onClick={() => v.setExpiryEditor(null)}>
      <div className="modal modal-flex expiry-modal" data-testid="expiry-reminder-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head-sticky">
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Clock3 size={17} />
            {existing
              ? (en ? "Edit Expiry Reminder" : "Süre Hatırlatmasını Düzenle")
              : (en ? "New Expiry Reminder" : "Yeni Süre Hatırlatması")}
          </strong>
          <button
            type="button"
            className="iconbtn modal-close-btn"
            data-testid="expiry-modal-close-btn"
            aria-label={en ? "Close" : "Kapat"}
            onClick={() => v.setExpiryEditor(null)}
          >
            <X size={17} />
          </button>
        </div>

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
