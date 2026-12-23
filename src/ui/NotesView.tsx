"use client";

import { useMemo, useRef, useState } from "react";
import { Copy, ImagePlus, Loader2, Pin, Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import { emptyEntry, type OpenItem } from "@/client/types";
import { compressNoteImage, imageFilesFrom, NOTE_IMAGES_MAX_TOTAL, noteImagesSize, parseNoteImages, serializeNoteImages } from "@/client/noteImages";
import { readableNote } from "@/client/rtfText";
import { textToHtml } from "@/client/noteHtml";
import { RichNote } from "@/ui/RichNote";
import { useVault } from "@/ui/state";
import { AccountTag, scopeAccounts } from "@/ui/accountScope";

function noteItems(accounts: ReturnType<typeof useVault>["accounts"]) {
  return accounts.flatMap((account) =>
    account.locked
      ? []
      : account.items
          .filter((item) => !item.deletedAt && item.data.kind === "memo" && item.data.template !== "wifi" && item.data.template !== "calendar")
          .map((item) => ({ item, accountId: account.accountId })),
  );
}

// v1.2.16: when the note was first saved and last changed.
function NoteDates({ created, updated, en }: { created?: string | null; updated?: string | null; en: boolean }) {
  const fmt = (iso?: string | null) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? new Date(t).toLocaleString(en ? "en-GB" : "tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };
  const c = fmt(created), u = fmt(updated);
  if (!c && !u) return null;
  return (
    <div className="item-dates" data-testid="note-dates">
      {c && <span>{en ? "First saved" : "İlk kayıt"}: <strong>{c}</strong></span>}
      {u && u !== c && <span>{en ? "Last updated" : "Son güncelleme"}: <strong>{u}</strong></span>}
    </div>
  );
}

export function NotesView() {
  const v = useVault();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftHtml, setDraftHtml] = useState("");
  const [draftTag, setDraftTag] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [imgBusy, setImgBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const en = v.settings.lang === "en";
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    // v1.2.22: only the selected account's notes («Tüm hesaplar» shows all, each with its account label).
    return noteItems(scopeAccounts(v.accounts, v.active))
      .filter(({ item }) => {
        if (!q) return true;
        const hay = `${item.data.name} ${readableNote(item.data.body)} ${item.data.note} ${item.data.fields.tags || ""}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => Number(b.item.data.favorite) - Number(a.item.data.favorite) || a.item.data.name.localeCompare(b.item.data.name));
  }, [v.accounts, v.active, query]);
  const selected = rows.find((row) => row.item.id === selectedId) || null;
  const active = v.accounts.find((account) => account.accountId === v.active && !account.locked) || v.accounts.find((account) => !account.locked);

  function openNew() {
    if (!active) return;
    const draft = emptyEntry("memo");
    draft.template = "freeform";
    draft.name = v.t("notes.untitled");
    v.setEditor({ email: active.accountId, item: null, draft });
  }

  function select(item: OpenItem) {
    setSelectedId(item.id);
    setDraftTitle(item.data.name);
    const plain = readableNote(item.data.body || item.data.note);
    setDraftBody(plain);
    setDraftHtml(item.data.fields.noteHtml || textToHtml(plain));
    setDraftTag(item.data.fields.tags || "");
    setImages(parseNoteImages(item.data.fields.noteImages));
  }

  // v1.2.7: paste (Ctrl+V), drop or pick screenshots; saved immediately so nothing is lost.
  async function addImages(files: File[]) {
    if (!selected || !files.length || imgBusy) return;
    setImgBusy(true);
    try {
      let next = [...images];
      for (const file of files) {
        const left = NOTE_IMAGES_MAX_TOTAL - noteImagesSize(next);
        if (left < 40_000) throw new Error("full");
        next = [...next, await compressNoteImage(file, Math.min(450_000, left))];
      }
      setImages(next);
      await saveSelected(next);
      v.setToast({ text: en ? "Image added to note" : "Görsel nota eklendi" });
    } catch (error) {
      const full = error instanceof Error && (error.message === "full" || error.message === "image_too_large");
      v.setToast({ tone: "error", text: full
        ? (en ? "This note is full. Start a new note for more images." : "Bu notun görsel alanı doldu. Daha fazla görsel için yeni not aç.")
        : (en ? "Image could not be added." : "Görsel eklenemedi.") });
    } finally {
      setImgBusy(false);
    }
  }

  async function removeImage(index: number) {
    const next = images.filter((_, i) => i !== index);
    setImages(next);
    await saveSelected(next);
  }

  async function copyImage(src: string) {
    try {
      const blob = await (await fetch(src)).blob();
      const png = blob.type === "image/png" ? blob : await new Promise<Blob>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          c.getContext("2d")?.drawImage(img, 0, 0);
          c.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png");
        };
        img.onerror = reject;
        img.src = src;
      });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      v.setToast({ text: en ? "Image copied" : "Görsel kopyalandı" });
    } catch {
      v.setToast({ tone: "error", text: en ? "Image could not be copied." : "Görsel kopyalanamadı." });
    }
  }

  async function saveSelected(nextImages: string[] = images) {
    if (!selected) return;
    await v.saveItem(selected.accountId, {
      ...selected.item.data,
      name: draftTitle.trim() || v.t("notes.untitled"),
      body: draftBody,
      note: "",
      fields: { ...selected.item.data.fields, tags: draftTag, noteImages: serializeNoteImages(nextImages), noteHtml: draftHtml },
      modifiedAt: new Date().toISOString(),
    }, selected.item);
  }

  return (
    <div className="notes-layout">
      <section className="notes-list">
        <div className="toolbar">
          <div className="brand"><span className="badge-icon personal"><StickyNote size={18} strokeWidth={1.75} /></span><h2 style={{ margin: 0 }}>{v.t("nav.notes")}</h2></div>
          <button className="primary" onClick={openNew}><Plus />{v.t("notes.new").replace(/^\+\s*/, "")}</button>
        </div>
        <label className="search"><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={v.t("notes.search")} /></label>
        {!rows.length && <p className="muted">{v.t("notes.empty")}</p>}
        {rows.map(({ item, accountId }) => (
          <button key={item.id} className={`note-row ${selectedId === item.id ? "on" : ""}`} onClick={() => select(item)}>
            <strong>{item.data.favorite ? "📌 " : ""}{item.data.name}</strong>
            <span className="muted note-row-preview">{(item.data.fields.tags || readableNote(item.data.body || "")).replace(/\s+/g, " ").slice(0, 90)}</span>
            {!v.active && <AccountTag account={v.accounts.find((a) => a.accountId === accountId)} compact />}
          </button>
        ))}
      </section>
      <section className="notes-editor">
        {!selected && <p className="muted">{v.t("notes.pick")}</p>}
        {selected && (
          <div
            className={`stack note-drop ${dragOver ? "drag" : ""}`}
            data-testid="note-editor"
            onPaste={(e) => { const files = imageFilesFrom(e.clipboardData); if (files.length) { e.preventDefault(); void addImages(files); } }}
            onDragOver={(e) => { if (Array.from(e.dataTransfer.items || []).some((i) => i.type.startsWith("image/"))) { e.preventDefault(); setDragOver(true); } }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { const files = imageFilesFrom(e.dataTransfer); setDragOver(false); if (files.length) { e.preventDefault(); void addImages(files); } }}
          >
            <input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} />
            <input value={draftTag} onChange={(e) => setDraftTag(e.target.value)} placeholder={v.t("notes.tags")} />
            <RichNote docKey={selected.item.id} html={draftHtml} en={en} placeholder={en ? "Write here — paste screenshots with Ctrl+V" : "Buraya yaz — ekran görüntülerini Ctrl+V ile yapıştır"} onChange={(html, text) => { setDraftHtml(html); setDraftBody(text); }} />
            <NoteDates created={selected.item.createdAt || selected.item.data.createdAt} updated={selected.item.updatedAt || (selected.item.data as { modifiedAt?: string }).modifiedAt} en={en} />
            <div className="note-images" data-testid="note-images">
              {images.map((src, index) => (
                <figure key={index} className="note-img">
                  <button type="button" className="note-img-open" onClick={() => setViewer(src)} aria-label={en ? "Open image" : "Görseli aç"}>
                    <img src={src} alt="" />
                  </button>
                  <span className="note-img-actions">
                    <button type="button" className="iconbtn" title={en ? "Copy image" : "Görseli kopyala"} onClick={() => void copyImage(src)}><Copy size={14} /></button>
                    <button type="button" className="iconbtn danger" title={en ? "Remove" : "Kaldır"} onClick={() => void removeImage(index)}><Trash2 size={14} /></button>
                  </span>
                </figure>
              ))}
              <button type="button" className="note-img-add" data-testid="note-add-image" disabled={imgBusy} onClick={() => fileRef.current?.click()}>
                {imgBusy ? <Loader2 className="spin" size={20} /> : <ImagePlus size={20} />}
                <span>{en ? "Add image" : "Görsel ekle"}</span>
                <small className="muted">{en ? "or paste with Ctrl+V / drop" : "veya Ctrl+V / sürükle-bırak"}</small>
              </button>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ""; void addImages(files); }} />
            </div>
            <div className="row">
              <button className="primary" onClick={() => void saveSelected()}>{v.t("action.save")}</button>
              <button className="ghost" onClick={() => void v.copySecret(draftBody)}><Copy />{v.t("action.copy")}</button>
              <button className="ghost" onClick={() => void v.saveItem(selected.accountId, { ...selected.item.data, favorite: !selected.item.data.favorite }, selected.item)}><Pin />{v.t("item.favorite")}</button>
              <button className="danger" onClick={() => void v.trashItem(selected.item)}><Trash2 />{v.t("action.delete")}</button>
            </div>
          </div>
        )}
      </section>
      {viewer && (
        <div className="modal-back note-viewer" onClick={() => setViewer(null)}>
          <button type="button" className="iconbtn modal-close-btn note-viewer-close" aria-label={en ? "Close" : "Kapat"} onClick={() => setViewer(null)}><X size={18} /></button>
          <img src={viewer} alt="" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
