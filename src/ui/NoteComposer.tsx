"use client";

// v1.2.18: the «Yeni Kayıt Ekle» window gets the same note editor as the Notes screen — bold / italic / size …
// and screenshots (button, Ctrl+V or drag) — so a note is written properly the first time.
import { useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import type { EntryData as Entry } from "@/client/types";
import { compressNoteImage, imageFilesFrom, NOTE_IMAGES_MAX_TOTAL, noteImagesSize, parseNoteImages, serializeNoteImages } from "@/client/noteImages";
import { textToHtml } from "@/client/noteHtml";
import { RichNote } from "@/ui/RichNote";

type Props = { draft: Entry; setDraft: (next: Entry) => void; en: boolean; docKey: string; onError: (text: string) => void };

export function NoteComposer({ draft, setDraft, en, docKey, onError }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const images = parseNoteImages(draft.fields.noteImages);
  const html = draft.fields.noteHtml || textToHtml(draft.body || "");
  const latest = useRef(draft);
  latest.current = draft;

  async function addImages(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      let next = parseNoteImages(latest.current.fields.noteImages);
      for (const file of files) {
        const left = NOTE_IMAGES_MAX_TOTAL - noteImagesSize(next);
        if (left < 40_000) throw new Error("full");
        next = [...next, await compressNoteImage(file, Math.min(450_000, left))];
      }
      const cur = latest.current;
      setDraft({ ...cur, fields: { ...cur.fields, noteImages: serializeNoteImages(next) } });
    } catch (error) {
      const full = error instanceof Error && (error.message === "full" || error.message === "image_too_large");
      onError(full ? (en ? "This note is full. Start a new note for more images." : "Bu notun görsel alanı doldu.") : (en ? "Image could not be added." : "Görsel eklenemedi."));
    } finally {
      setBusy(false);
    }
  }
  function removeImage(index: number) {
    const next = images.filter((_, i) => i !== index);
    setDraft({ ...draft, fields: { ...draft.fields, noteImages: serializeNoteImages(next) } });
  }

  return (
    <div
      className={`field form-full note-composer ${drag ? "drag" : ""}`}
      data-testid="note-composer"
      onPaste={(e) => { const files = imageFilesFrom(e.clipboardData); if (files.length) { e.preventDefault(); void addImages(files); } }}
      onDragOver={(e) => { if (Array.from(e.dataTransfer.items || []).some((i) => i.type.startsWith("image/"))) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { const files = imageFilesFrom(e.dataTransfer); setDrag(false); if (files.length) { e.preventDefault(); void addImages(files); } }}
    >
      <span className="note-composer-label">{en ? "Note content" : "Not içeriği"}</span>
      <RichNote
        docKey={docKey}
        html={html}
        en={en}
        placeholder={en ? "Write here — paste or drop pictures right into the text" : "Buraya yaz — görselleri metnin içine yapıştır ya da sürükle bırak"}
        onChange={(nextHtml, text) => { const cur = latest.current; setDraft({ ...cur, body: text, fields: { ...cur.fields, noteHtml: nextHtml } }); }}
      />
      <div className="note-composer-imgs">
        {images.map((src, index) => (
          <figure key={index} className="note-img">
            <img src={src} alt="" />
            <button type="button" className="note-img-del" onClick={() => removeImage(index)} aria-label={en ? "Remove image" : "Görseli kaldır"}><X size={12} /></button>
          </figure>
        ))}
        <button type="button" className="ghost small" data-testid="note-composer-img" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? <Loader2 className="spin" size={14} /> : <ImagePlus size={14} />}{en ? "Add image" : "Görsel ekle"}
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ""; void addImages(files); }} />
      </div>
    </div>
  );
}
