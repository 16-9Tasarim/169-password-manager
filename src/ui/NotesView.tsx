"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, Copy, ImagePlus, Loader2, Pencil, Plus, Search, Star, StickyNote, Trash2, X } from "lucide-react";
import { emptyEntry, type OpenItem } from "@/client/types";
import { compressNoteImage, imageFilesFrom, NOTE_IMAGES_MAX_TOTAL, noteImagesSize, parseNoteImages, serializeNoteImages } from "@/client/noteImages";
import { readableNote } from "@/client/rtfText";
import { textToHtml } from "@/client/noteHtml";
import { RichNote } from "@/ui/RichNote";
import { BooksPane } from "@/ui/BooksView";
import { FavStar, isFav, noteRows } from "@/ui/noteShared";
import { useVault } from "@/ui/state";
import { AccountTag, scopeAccounts } from "@/ui/accountScope";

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

function shortDate(iso: string | undefined, en: boolean) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t).toLocaleDateString(en ? "en-GB" : "tr-TR", { day: "numeric", month: "short" }) : "";
}

/** A title box that grows with the text, so a long title is never cut. */
function TitleBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea ref={ref} rows={1} className="note-title-box" data-testid="note-title" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
  );
}

type Props = { labelFor: (key: string) => string; hidden: Set<string> };

export function NotesView(props: Props) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [tab, setTab] = useState<"notes" | "books">(() => {
    try { return window.localStorage.getItem("pm169.notesTab") === "books" ? "books" : "notes"; } catch { return "notes"; }
  });
  const scoped = scopeAccounts(v.accounts, v.active);
  const noteCount = noteRows(scoped, false).length;
  const bookCount = noteRows(scoped, true).length;
  const pick = (t: "notes" | "books") => {
    setTab(t);
    try { window.localStorage.setItem("pm169.notesTab", t); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent("pm169:notes-tab", { detail: t })); // v1.2.66: the side menu follows the tab
  };
  // v1.2.62: «Kitaplar» has its own menu entry; it opens this view on the Books tab.
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent<string>).detail; if (t === "books" || t === "notes") setTab(t); };
    window.addEventListener("pm169:notes-tab", on);
    return () => window.removeEventListener("pm169:notes-tab", on);
  }, []);
  return (
    <div className="notes-shell">
      <div className="notes-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "notes"} className={tab === "notes" ? "on" : ""} data-testid="notes-tab-notes" onClick={() => pick("notes")}>
          <StickyNote size={17} />{en ? "Notes" : "Notlar"}<span className="notes-tab-n">{noteCount}</span>
        </button>
        <button role="tab" aria-selected={tab === "books"} className={tab === "books" ? "on" : ""} data-testid="notes-tab-books" onClick={() => pick("books")}>
          <BookOpen size={17} />{en ? "Books" : "Kitaplar"}<span className="notes-tab-n">{bookCount}</span>
        </button>
      </div>
      {tab === "notes" ? <NotesPane {...props} /> : <BooksPane />}
    </div>
  );
}

function NotesPane({ labelFor, hidden }: Props) {
  const v = useVault();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftHtml, setDraftHtml] = useState("");
  const [draftTag, setDraftTag] = useState("");
  const [dirty, setDirty] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [imgBusy, setImgBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const en = v.settings.lang === "en";
  const all = useMemo(() => noteRows(scopeAccounts(v.accounts, v.active), false), [v.accounts, v.active]);
  const tags = useMemo(() => {
    const map = new Map<string, number>();
    for (const { item } of all) for (const t of String(item.data.fields.tags || "").split(",").map((x) => x.trim()).filter(Boolean)) map.set(t, (map.get(t) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr")).slice(0, 10);
  }, [all]);
  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return all
      .filter(({ item }) => {
        if (filter === "fav" && !isFav(item)) return false;
        if (filter.startsWith("tag:") && !String(item.data.fields.tags || "").split(",").map((x) => x.trim()).includes(filter.slice(4))) return false;
        if (!q) return true;
        const hay = `${item.data.name} ${readableNote(item.data.body)} ${item.data.note} ${item.data.fields.tags || ""}`.toLocaleLowerCase("tr");
        return hay.includes(q);
      })
      .sort((a, b) => Number(isFav(b.item)) - Number(isFav(a.item)) || String(b.item.updatedAt || b.item.data.modifiedAt || "").localeCompare(String(a.item.updatedAt || a.item.data.modifiedAt || "")));
  }, [all, query, filter]);
  const selected = all.find((row) => row.item.id === selectedId) || null;
  const active = v.accounts.find((account) => account.accountId === v.active && !account.locked) || v.accounts.find((account) => !account.locked);
  const favCount = all.filter((r) => isFav(r.item)).length;

  function openNew() {
    if (!active) return;
    const draft = emptyEntry("memo");
    draft.template = "freeform";
    draft.name = v.t("notes.untitled");
    v.setEditor({ email: active.accountId, item: null, draft });
  }

  // v1.2.64: leaving a note (another note, back, another section, the app going to the background) saves it first.
  const live = useRef({ selected, draftTitle, draftBody, draftHtml, draftTag, images, dirty });
  live.current = { selected, draftTitle, draftBody, draftHtml, draftTag, images, dirty };
  const line = useRef<Promise<boolean>>(Promise.resolve(true));
  const leaving = useRef(false);
  function flush(): Promise<boolean> { return live.current.dirty && live.current.selected ? saveSelected() : line.current; }
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const onHide = () => { if (document.hidden) void flushRef.current(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); void flushRef.current(); };
  }, []);
  async function closeNote() {
    if (leaving.current) return;
    leaving.current = true;
    try { if (await flush()) setSelectedId(null); } finally { leaving.current = false; }
  }
  async function select(item: OpenItem) {
    if (leaving.current || item.id === selectedId) return;
    leaving.current = true;
    try { if (!(await flush())) return; } finally { leaving.current = false; }
    setSelectedId(item.id);
    setDraftTitle(item.data.name);
    const plain = readableNote(item.data.body || item.data.note);
    setDraftBody(plain);
    setDraftHtml(item.data.fields.noteHtml || textToHtml(plain));
    setDraftTag(item.data.fields.tags || "");
    setImages(parseNoteImages(item.data.fields.noteImages));
    setDirty(false);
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

  // One save at a time: the next one waits until the vault has the previous version, or it would be refused as outdated.
  function saveSelected(nextImages?: string[]): Promise<boolean> {
    const id = live.current.selected?.item.id;
    const run = line.current.then(async () => {
      const now = live.current;
      if (!now.selected || now.selected.item.id !== id) return true;
      const old = now.selected.item;
      try {
        const ok = await v.saveItem(now.selected.accountId, {
          ...old.data,
          name: now.draftTitle.trim() || v.t("notes.untitled"),
          body: now.draftBody,
          note: "",
          fields: { ...old.data.fields, tags: now.draftTag, noteImages: serializeNoteImages(nextImages || now.images), noteHtml: now.draftHtml },
          modifiedAt: new Date().toISOString(),
        }, old);
        if (!ok) return false;
      } catch {
        v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
        return false;
      }
      const cur = live.current;
      // typed on while it was being saved → still unsaved
      if (cur.draftTitle === now.draftTitle && cur.draftHtml === now.draftHtml && cur.draftTag === now.draftTag) setDirty(false);
      for (let i = 0; i < 40 && live.current.selected?.item === old; i += 1) await new Promise((done) => window.setTimeout(done, 25));
      return true;
    });
    line.current = run.then(() => true);
    return run;
  }

  // Ready-made notes (passport, licence …) keep their information in fields: show them here too.
  const templateFields = selected && selected.item.data.template !== "freeform"
    ? Object.entries(selected.item.data.fields).filter(([k, val]) => val && !hidden.has(k) && !k.startsWith("book"))
    : [];

  return (
    <div className="notes-layout">
      <section className="notes-list">
        <div className="notes-list-head">
          <label className="search"><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={v.t("notes.search")} /></label>
          <button className="primary" data-testid="note-new" onClick={openNew}><Plus />{en ? "New" : "Yeni"}</button>
        </div>
        <div className="notes-chips">
          <button className={`cat-chip ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>{en ? "All" : "Tümü"}<span className="cat-chip-n">{all.length}</span></button>
          <button className={`cat-chip ${filter === "fav" ? "on" : ""}`} data-testid="notes-chip-fav" onClick={() => setFilter("fav")}><Star size={13} />{en ? "Favourites" : "Favoriler"}<span className="cat-chip-n">{favCount}</span></button>
          {tags.map(([t, n]) => (
            <button key={t} className={`cat-chip ${filter === `tag:${t}` ? "on" : ""}`} onClick={() => setFilter(filter === `tag:${t}` ? "all" : `tag:${t}`)}>#{t}<span className="cat-chip-n">{n}</span></button>
          ))}
        </div>
        <div className="notes-rows">
          {!rows.length && <p className="muted">{all.length ? (en ? "No note matches." : "Eşleşen not yok.") : v.t("notes.empty")}</p>}
          {rows.map(({ item, accountId }) => (
            <div key={item.id} role="button" tabIndex={0} className={`note-row ${selectedId === item.id ? "on" : ""}`} data-testid="note-row"
              onClick={() => void select(item)} onKeyDown={(e) => { if (e.key === "Enter") void select(item); }}>
              <div className="note-row-top">
                <strong className={`note-row-title ${item.data.name.trim() ? "" : "untitled"}`}>{item.data.name.trim() || (en ? "Untitled note" : "Başlıksız not")}</strong>
                <FavStar item={item} accountId={accountId} size={15} />
              </div>
              <span className="muted note-row-preview">{readableNote(item.data.body || "").replace(/\s+/g, " ").slice(0, 140) || Object.entries(item.data.fields).filter(([k, val]) => val && !hidden.has(k)).slice(0, 3).map(([k, val]) => `${labelFor(k)}: ${val}`).join(" · ").slice(0, 140) || (en ? "Empty note" : "Boş not")}</span>
              <span className="note-row-meta">
                <span>{shortDate(item.updatedAt || item.data.modifiedAt, en)}</span>
                {String(item.data.fields.tags || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 3).map((t) => <span key={t} className="note-tag">#{t}</span>)}
                {!v.active && <AccountTag account={v.accounts.find((a) => a.accountId === accountId)} compact />}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className={`notes-editor ${selected ? "open" : ""}`}>
        {selected && (
          <div className="note-page-bar">
            <button type="button" className="ghost" data-back="" data-testid="note-back" onClick={() => void closeNote()}><ArrowLeft size={18} />{en ? "Notes" : "Notlar"}</button>
            <span className="muted">{dirty ? (en ? "Saved when you go back" : "Geri dönünce kaydedilir") : (en ? "Saved" : "Kaydedildi")}</span>
          </div>
        )}
        {!selected && (
          <div className="notes-empty-pane">
            <StickyNote size={34} />
            <p>{v.t("notes.pick")}</p>
            <button className="primary" onClick={openNew}><Plus />{en ? "New note" : "Yeni not"}</button>
          </div>
        )}
        {selected && (
          <div
            className={`stack note-drop ${dragOver ? "drag" : ""}`}
            data-testid="note-editor"
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void saveSelected(); } }}
            onPaste={(e) => { const files = imageFilesFrom(e.clipboardData); if (files.length) { e.preventDefault(); void addImages(files); } }}
            onDragOver={(e) => { if (Array.from(e.dataTransfer.items || []).some((i) => i.type.startsWith("image/"))) { e.preventDefault(); setDragOver(true); } }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { const files = imageFilesFrom(e.dataTransfer); setDragOver(false); if (files.length) { e.preventDefault(); void addImages(files); } }}
          >
            <div className="note-head">
              <TitleBox value={draftTitle} onChange={(val) => { setDraftTitle(val); setDirty(true); }} placeholder={v.t("notes.untitled")} />
              <div className="note-head-actions">
                <FavStar item={selected.item} accountId={selected.accountId} label />
                <button className="iconbtn" title={v.t("action.copy")} onClick={() => void v.copySecret(draftBody)}><Copy size={17} /></button>
                <button className="iconbtn danger" title={v.t("action.delete")} onClick={() => { setDirty(false); void v.trashItem(selected.item); setSelectedId(null); }}><Trash2 size={17} /></button>
              </div>
            </div>
            <input className="note-tags-input" value={draftTag} onChange={(e) => { setDraftTag(e.target.value); setDirty(true); }} placeholder={en ? "Tags, comma separated (work, home …)" : "Etiketler, virgülle ayır (iş, ev …)"} />
            {templateFields.length > 0 && (
              <div className="note-fields" data-testid="note-template-fields">
                {templateFields.map(([k, val]) => (
                  <div key={k} className="note-field">
                    <span className="muted small">{labelFor(k)}</span>
                    <strong>{val}</strong>
                    <button className="iconbtn" title={v.t("action.copy")} onClick={() => void v.copySecret(val)}><Copy size={14} /></button>
                  </div>
                ))}
                <button className="ghost small" onClick={() => void flush().then((ok) => { const row = live.current.selected; if (ok && row) v.setEditor({ email: row.accountId, item: row.item, draft: { ...row.item.data } }); })}><Pencil size={14} />{en ? "Edit details" : "Bilgileri düzenle"}</button>
              </div>
            )}
            <RichNote docKey={selected.item.id} html={draftHtml} en={en} placeholder={en ? "Write here — paste or drop pictures right into the text" : "Buraya yaz — görselleri metnin içine yapıştır ya da sürükle bırak"} onError={(text) => v.setToast({ text, tone: "error" })} onChange={(html, text) => { setDraftHtml(html); setDraftBody(text); setDirty(true); }} />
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
            <div className="note-foot">
              <NoteDates created={selected.item.createdAt || selected.item.data.createdAt} updated={selected.item.updatedAt || (selected.item.data as { modifiedAt?: string }).modifiedAt} en={en} />
              <span className={`note-dirty ${dirty ? "on" : ""}`}>{dirty ? (en ? "Unsaved changes" : "Kaydedilmemiş değişiklik var") : (en ? "Saved" : "Kaydedildi")}</span>
              <button className="primary" data-testid="note-save" onClick={() => void saveSelected()}>{v.t("action.save")}</button>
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
