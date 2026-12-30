"use client";

// v1.2.60: «Kitaplar» tab inside Notes. A book = encrypted memo record (template «book»).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { htmlToText, textToHtml } from "@/client/noteHtml";
import { MiniRich, RichView } from "./MiniRich";
import { NoteWriter, useTouchLayout } from "./NoteWriter";
import { ArrowLeft, BookOpen, BookMarked, Check, Globe, ImageOff, ImagePlus, Loader2, Pencil, Plus, RefreshCw, Search, Settings2, Star, Trash2 } from "lucide-react";
import { emptyEntry, type EntryData, type OpenItem } from "@/client/types";
import { compressNoteImage } from "@/client/noteImages";
import {
  BOOK_STATUS, BOOK_TEMPLATE, bookCatCounts, bookHue, bookInitials, bookRating, bookStatus, cleanCat, DEFAULT_BOOK_CATS_EN, DEFAULT_BOOK_CATS_TR,
  cleanPage, downloadCover, guessBookCat, mergeBookCats, parsePageNotes, serializePageNotes, type PageNote, planCatChange, searchCovers, type BookStatus, type CoverHit,
} from "@/client/books";
import { useVault } from "@/ui/state";
import { AccountTag, scopeAccounts } from "@/ui/accountScope";
import { FavStar, isFav, noteRows } from "@/ui/noteShared";
import { SaveHead, useTopEscape } from "@/ui/SaveHead";
import { draftNeedsSave } from "@/client/editorDraft";

const COVER_BUDGET = 110_000;

function catKey(accountId: string) { return `pm169.bookCats.${accountId}`; }
function readOwnCats(accountId: string, en: boolean): string[] {
  try {
    const raw = window.localStorage.getItem(catKey(accountId));
    if (raw === null) return en ? DEFAULT_BOOK_CATS_EN : DEFAULT_BOOK_CATS_TR;
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch { return []; }
}
function writeOwnCats(accountId: string, list: string[]) {
  try { window.localStorage.setItem(catKey(accountId), JSON.stringify(list)); } catch { /* ignore */ }
}

export function BookCover({ data, size = "md" }: { data: Pick<EntryData, "name" | "fields">; size?: "sm" | "md" | "lg" }) {
  const src = data.fields.bookCover || "";
  if (src.startsWith("data:image/")) return <img className={`book-cover ${size}`} src={src} alt="" />;
  const h = bookHue(data.name);
  return (
    <div className={`book-cover ph ${size}`} style={{ background: `linear-gradient(150deg, hsl(${h} 45% 32%), hsl(${(h + 40) % 360} 50% 18%))` }} aria-hidden>
      <span>{bookInitials(data.name)}</span>
    </div>
  );
}

/** v1.2.62: the review with bold / underline. Falls back to the plain text if it was changed somewhere that keeps only plain text. */
function reviewHtml(d: EntryData): string {
  const body = d.body || "";
  const html = d.fields.bookReviewHtml || "";
  if (html && htmlToText(html).trim() === body.trim()) return html;
  return textToHtml(body);
}

function Stars({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  return (
    <span className={`book-stars ${onChange ? "edit" : ""}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        onChange
          ? <button key={n} type="button" aria-label={`${n}`} onClick={() => onChange(n === value ? 0 : n)}><Star size={18} fill={n <= value ? "currentColor" : "none"} className={n <= value ? "on" : ""} /></button>
          : <Star key={n} size={12} fill={n <= value ? "currentColor" : "none"} className={n <= value ? "on" : ""} />
      ))}
    </span>
  );
}

export function BooksPane() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const scoped = scopeAccounts(v.accounts, v.active);
  const all = useMemo(() => noteRows(scoped, true), [scoped]);
  const active = v.accounts.find((a) => a.accountId === v.active && !a.locked) || v.accounts.find((a) => !a.locked);
  const accountId = active?.accountId || "";
  const [ownCats, setOwnCats] = useState<string[]>([]);
  useEffect(() => { if (accountId) setOwnCats(readOwnCats(accountId, en)); }, [accountId, en]);
  const cats = useMemo(() => mergeBookCats(ownCats, all.map((r) => r.item.data)), [ownCats, all]);
  const counts = useMemo(() => bookCatCounts(all.map((r) => r.item.data)), [all]);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState<"all" | BookStatus>("all");
  const [editing, setEditing] = useState<{ item: OpenItem | null; accountId: string; name?: string } | null>(null);
  const [catsOpen, setCatsOpen] = useState(false);
  const [reading, setReading] = useState<{ id: string; accountId: string; write?: boolean } | null>(null);
  const touch = useTouchLayout();
  // v1.2.62: a book tapped in Favourites / search opens here.
  useEffect(() => {
    const open = () => {
      let id = "";
      try { id = window.sessionStorage.getItem("pm169.openBook") || ""; } catch { /* ignore */ }
      if (!id) return;
      const row = all.find((r) => r.item.id === id);
      if (!row) return;
      try { window.sessionStorage.removeItem("pm169.openBook"); } catch { /* ignore */ }
      setReading({ id: row.item.id, accountId: row.accountId });
    };
    open();
    window.addEventListener("pm169:open-book", open);
    return () => window.removeEventListener("pm169:open-book", open);
  }, [all]);
  // v1.2.65: «Kitap» chosen in the general add window opens a new book here.
  useEffect(() => {
    const start = () => {
      let raw = "";
      try { raw = window.sessionStorage.getItem("pm169.newBook") || ""; window.sessionStorage.removeItem("pm169.newBook"); } catch { /* ignore */ }
      if (!raw) return;
      let req: { name?: unknown; account?: unknown } = {};
      try { req = JSON.parse(raw); } catch { /* ignore */ }
      const wanted = typeof req.account === "string" ? v.accounts.find((a) => a.accountId === req.account && !a.locked)?.accountId : "";
      const owner = wanted || accountId;
      if (!owner) return;
      setEditing({ item: null, accountId: owner, name: typeof req.name === "string" ? req.name.slice(0, 200) : "" });
    };
    start();
    window.addEventListener("pm169:new-book", start);
    return () => window.removeEventListener("pm169:new-book", start);
  }, [accountId, v.accounts]);

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return all
      .filter(({ item }) => {
        const d = item.data;
        if (cat === "fav" && !isFav(item)) return false;
        if (cat === "none" && cleanCat(d.fields.bookCat || "")) return false;
        if (cat !== "all" && cat !== "fav" && cat !== "none" && cleanCat(d.fields.bookCat || "").toLocaleLowerCase("tr") !== cat.toLocaleLowerCase("tr")) return false;
        if (status !== "all" && bookStatus(d) !== status) return false;
        if (!q) return true;
        return `${d.name} ${d.fields.bookAuthor || ""} ${d.fields.bookCat || ""} ${d.fields.bookDesc || ""} ${d.body || ""}`.toLocaleLowerCase("tr").includes(q);
      })
      .sort((a, b) => Number(isFav(b.item)) - Number(isFav(a.item)) || a.item.data.name.localeCompare(b.item.data.name, "tr"));
  }, [all, query, cat, status]);
  const none = all.filter((r) => !cleanCat(r.item.data.fields.bookCat || "")).length;

  // v1.2.62: a whole category (or the current filtered list) to Favourites / Quick Access in one tap.
  const [favBusy, setFavBusy] = useState(false);
  const groupLabel = cat === "none" ? (en ? "Uncategorised" : "Kategorisiz") : cat;
  const allFav = rows.length > 0 && rows.every((r) => isFav(r.item));
  async function favGroup() {
    if (favBusy || !rows.length) return;
    const next = !allFav;
    setFavBusy(true);
    let n = 0;
    try {
      for (const { item, accountId: owner } of rows) {
        if (isFav(item) === next) continue;
        await v.saveItem(owner, { ...item.data, favorite: next, quickAccess: next }, item);
        n += 1;
      }
      v.setToast({ text: next
        ? (en ? `${n} books added to Favourites / Quick Access` : `${n} kitap Favoriler / Hızlı Erişim'e eklendi`)
        : (en ? `${n} books removed from Favourites` : `${n} kitap favorilerden çıkarıldı`) });
    } finally { setFavBusy(false); }
  }

  function saveOwnCats(next: string[]) {
    setOwnCats(next);
    if (accountId) writeOwnCats(accountId, next);
  }

  return (
    <div className="books-pane" data-testid="books-pane">
      <div className="books-toolbar">
        <label className="search"><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={en ? "Search books, authors…" : "Kitap, yazar ara…"} /></label>
        <select className="books-status" value={status} onChange={(e) => setStatus(e.target.value as "all" | BookStatus)} aria-label={en ? "Status" : "Durum"}>
          <option value="all">{en ? "All statuses" : "Tüm durumlar"}</option>
          {BOOK_STATUS.map((s) => <option key={s.id} value={s.id}>{en ? s.en : s.tr}</option>)}
        </select>
        <button className="primary" data-testid="book-new" disabled={!accountId} onClick={() => setEditing({ item: null, accountId })}><Plus />{en ? "Add book" : "Kitap ekle"}</button>
      </div>
      <div className="notes-chips">
        <button className={`cat-chip ${cat === "all" ? "on" : ""}`} onClick={() => setCat("all")}>{en ? "All" : "Tümü"}<span className="cat-chip-n">{all.length}</span></button>
        <button className={`cat-chip ${cat === "fav" ? "on" : ""}`} onClick={() => setCat("fav")}><Star size={13} />{en ? "Favourites" : "Favoriler"}<span className="cat-chip-n">{all.filter((r) => isFav(r.item)).length}</span></button>
        {cats.filter((c) => (counts.get(c) || 0) > 0 || cat === c).map((c) => (
          <button key={c} className={`cat-chip ${cat === c ? "on" : ""}`} data-testid="book-cat-chip" onClick={() => setCat(cat === c ? "all" : c)}>{c}<span className="cat-chip-n">{counts.get(c) || 0}</span></button>
        ))}
        {none > 0 && <button className={`cat-chip ${cat === "none" ? "on" : ""}`} onClick={() => setCat("none")}>{en ? "Uncategorised" : "Kategorisiz"}<span className="cat-chip-n">{none}</span></button>}
        <button className="cat-chip add" data-testid="book-cats-edit" onClick={() => setCatsOpen(true)}><Settings2 size={13} />{en ? "Edit categories" : "Kategorileri düzenle"}</button>
      </div>
      {cat !== "all" && cat !== "fav" && rows.length > 0 && (
        <div className="books-group-bar" data-testid="books-group-bar">
          <span><strong>{groupLabel}</strong> · {en ? `${rows.length} books` : `${rows.length} kitap`}</span>
          <button type="button" className={`ghost small ${allFav ? "on" : ""}`} data-testid="books-group-fav" disabled={favBusy} onClick={() => void favGroup()}>
            {favBusy ? <Loader2 className="spin" size={14} /> : <Star size={14} fill={allFav ? "currentColor" : "none"} />}
            {allFav ? (en ? "Remove all from Favourites" : "Hepsini favorilerden çıkar") : (en ? "Add all to Favourites / Quick Access" : "Hepsini Favoriler / Hızlı Erişim'e ekle")}
          </button>
        </div>
      )}
      {!all.length && (
        <div className="notes-empty-pane books-empty">
          <BookOpen size={38} />
          <p><strong>{en ? "Your library is empty" : "Kitaplığın boş"}</strong><br />{en ? "Add a book: the cover is found automatically, or add your own picture." : "Bir kitap ekle: kapağı otomatik bulunur ya da kendi görselini eklersin."}</p>
          <button className="primary" disabled={!accountId} onClick={() => setEditing({ item: null, accountId })}><Plus />{en ? "Add book" : "Kitap ekle"}</button>
        </div>
      )}
      {all.length > 0 && !rows.length && <p className="muted">{en ? "No book matches." : "Eşleşen kitap yok."}</p>}
      <div className="books-grid">
        {rows.map(({ item, accountId: owner }) => {
          const st = BOOK_STATUS.find((s) => s.id === bookStatus(item.data))!;
          return (
            <div key={item.id} role="button" tabIndex={0} className="book-card" data-testid="book-card" onClick={() => setReading({ id: item.id, accountId: owner })} onKeyDown={(e) => { if (e.key === "Enter") setReading({ id: item.id, accountId: owner }); }}>
              <div className="book-card-cover">
                <BookCover data={item.data} />
                <span className="book-card-star"><FavStar item={item} accountId={owner} size={15} /></span>
              </div>
              <strong className="book-card-title">{item.data.name}</strong>
              {item.data.fields.bookAuthor && <span className="muted book-card-author">{item.data.fields.bookAuthor}</span>}
              <span className="book-card-meta">
                <span className={`book-status s-${st.id}`}>{en ? st.en : st.tr}</span>
                {bookRating(item.data) > 0 && <Stars value={bookRating(item.data)} />}
              </span>
              {item.data.fields.bookCat && <span className="book-card-cat">{item.data.fields.bookCat}</span>}
              {!v.active && <AccountTag account={v.accounts.find((a) => a.accountId === owner)} compact />}
              <BookCardNote item={item} accountId={owner} onWrite={touch ? () => setReading({ id: item.id, accountId: owner, write: true }) : undefined} />
              {(() => { const n = parsePageNotes(item.data.fields.bookPages).length; return (
                <span className={`book-card-pages ${n ? "" : "is-empty"}`} data-testid="book-card-pages"><BookMarked size={13} />{n ? (en ? `${n} page notes` : `${n} sayfa notu`) : (en ? "Add a page note" : "Sayfa notu ekle")}</span>
              ); })()}
            </div>
          );
        })}
      </div>
      {reading && (() => { const row = all.find((r) => r.item.id === reading.id); return row ? <BookPage key={row.item.id} item={row.item} accountId={row.accountId} startWriting={reading.write} onEdit={(item) => setEditing({ item, accountId: row.accountId })} onClose={() => setReading(null)} /> : null; })()}
      {editing && <BookEditor item={editing.item} initialName={editing.name} accountId={editing.accountId} cats={cats} onAddCat={(c) => { if (!cats.some((x) => x.toLocaleLowerCase("tr") === c.toLocaleLowerCase("tr"))) saveOwnCats([...ownCats, c]); }} onClose={() => setEditing(null)} />}
      {catsOpen && <BookCatsModal cats={cats} counts={counts} books={all} onSave={saveOwnCats} onClose={() => setCatsOpen(false)} />}
    </div>
  );
}

/** v1.2.62: own notes / review right under the book card — tap to write, saved when you leave the box. */
function BookCardNote({ item, accountId, onWrite }: { item: OpenItem; accountId: string; onWrite?: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [editing, setEditing] = useState(false);
  const [html, setHtml] = useState(() => reviewHtml(item.data));
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!editing) setHtml(reviewHtml(item.data)); }, [item.data, editing]);
  async function save() {
    setEditing(false);
    const text = htmlToText(html);
    if (html === reviewHtml(item.data)) return;
    setSaving(true);
    try {
      await v.saveItem(accountId, { ...item.data, body: text, fields: { ...item.data.fields, bookReviewHtml: html }, modifiedAt: new Date().toISOString() }, item);
      v.setToast({ text: en ? "Note saved" : "Not kaydedildi" });
    } catch {
      v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
      setHtml(reviewHtml(item.data));
    } finally {
      setSaving(false);
    }
  }
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  if (editing) {
    return (
      <div className="book-card-note editing" data-testid="book-card-note-input" onClick={stop}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { setHtml(reviewHtml(item.data)); setEditing(false); } }}>
        <MiniRich docKey={`card-${item.id}`} html={html} en={en} autoFocus minHeight={90} onChange={(h) => setHtml(h)} onBlur={() => void save()}
          placeholder={en ? "Your notes, quotes, review…" : "Notların, sevdiğin cümleler, yorumun…"} />
        <span className="muted tiny">{en ? "Saved when you tap outside." : "Dışarı dokununca kaydedilir."}</span>
      </div>
    );
  }
  const body = (item.data.body || "").trim();
  return (
    <button type="button" className={`book-card-note ${body ? "" : "is-empty"}`} data-testid="book-card-note" disabled={saving}
      onClick={(e) => { e.stopPropagation(); if (onWrite) onWrite(); else setEditing(true); }} onKeyDown={stop}>
      {saving ? <Loader2 className="spin" size={13} /> : <Pencil size={13} />}
      {body ? <RichView className="book-card-note-text" html={html} /> : <span>{en ? "Add a note or review" : "Not / yorum yaz"}</span>}
    </button>
  );
}

type PageNotesProps = { value: string; onChange: (raw: string) => void; book: string; onToReview?: (html: string) => void };

function PageNotesEditor(props: PageNotesProps) {
  return useTouchLayout() ? <PageNotesTouch {...props} /> : <PageNotesWide {...props} />;
}

/** v1.2.68: phone and tablet — notes are read as full-width cards; a tap opens the full-screen writing page. */
function PageNotesTouch({ value, onChange, book, onToReview, bare }: PageNotesProps & { bare?: boolean }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const list = useMemo(() => parsePageNotes(value), [value]);
  const [open, setOpen] = useState<{ id: string; isNew: boolean; page: string; html: string; at: string } | null>(null);
  const [ask, setAsk] = useState(0);
  const start = () => { setAsk((n) => n + 1); setOpen({ id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, isNew: true, page: "", html: "", at: new Date().toISOString() }); };
  const show = (n: PageNote) => setOpen({ id: n.id, isNew: false, page: String(n.page), html: noteHtml(n), at: n.at });
  function live(html: string, text: string, page: number) {
    if (!open) return;
    const old = list.find((x) => x.id === open.id);
    const p = page || old?.page || 0;
    if (!p || (!old && !text.trim())) return;
    onChange(JSON.stringify([...list.filter((x) => x.id !== open.id), { id: open.id, page: p, text, html, at: open.at }]));
  }
  const shut = () => { onChange(serializePageNotes(list)); setOpen(null); }; // an emptied note goes away on close
  return (
    <div className="page-notes touch" data-testid="page-notes">
      {!bare && <span className="page-notes-title"><BookMarked size={14} />{en ? "Page notes" : "Sayfa notları"}{list.length > 0 && <em>{list.length}</em>}</span>}
      {list.length === 0 && <p className="page-notes-empty muted">{en ? "No page notes yet. Keep the lines you like together with their page number." : "Henüz sayfa notu yok. Sevdiğin cümleleri sayfa numarasıyla burada tut."}</p>}
      {list.length > 0 && (
        <ol className="page-note-cards">
          {list.map((n) => (
            <li key={n.id}>
              <button type="button" className="page-note-card" data-testid="page-note" onClick={() => show(n)}>
                <span className="page-note-no">{en ? `Page ${n.page}` : `Sayfa ${n.page}`}<Pencil size={14} /></span>
                <RichView className="page-note-body" html={noteHtml(n)} />
              </button>
            </li>
          ))}
        </ol>
      )}
      <button type="button" className="primary page-note-new" data-testid="page-note-new" onClick={start}><Plus size={18} />{en ? "Write a page note" : "Sayfa notu yaz"}</button>
      {open && (
        <NoteWriter key={`${open.id}-${ask}`} docKey={`writer-${open.id}`} heading={en ? "Page note" : "Sayfa notu"} book={book} en={en} html={open.html} page={open.page}
          placeholder={en ? "What did you note on this page?" : "Bu sayfada ne not aldın?"} onLive={live}
          onDelete={open.isNew ? undefined : () => { onChange(serializePageNotes(list.filter((x) => x.id !== open.id))); setOpen(null); }}
          onNoPage={onToReview ? (html) => { onToReview(html); setOpen(null); } : undefined} onClose={shut} />
      )}
    </div>
  );
}

function noteHtml(n: PageNote): string {
  return n.html && htmlToText(n.html).trim() === n.text.trim() ? n.html : textToHtml(n.text);
}

/** v1.2.62: notes tied to a page number, always listed in page order. */
function PageNotesWide({ value, onChange }: PageNotesProps) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const list = useMemo(() => parsePageNotes(value), [value]);
  const [page, setPage] = useState("");
  const [draft, setDraft] = useState({ html: "", text: "" });
  const [draftKey, setDraftKey] = useState(0);
  const text = draft.text;
  const pageRef = useRef<HTMLInputElement>(null);
  const write = (next: PageNote[]) => onChange(serializePageNotes(next));
  function add() {
    const p = cleanPage(page);
    if (!p || !text.trim()) return;
    // Leave the text box first: its own «blur» writes the old text back, so the draft has to be cleared after that.
    pageRef.current?.focus();
    write([...list, { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, page: p, text: text.trim(), html: draft.html, at: new Date().toISOString() }]);
    setDraft({ html: "", text: "" });
    setDraftKey((k) => k + 1);
    setPage("");
  }
  return (
    <div className="field page-notes" data-testid="page-notes">
      <span className="page-notes-title"><BookMarked size={14} />{en ? "Page notes" : "Sayfa notları"}{list.length > 0 && <em>{list.length}</em>}</span>
      <div className="page-note-add">
        <label className="page-no"><small>{en ? "Page" : "Sayfa"}</small>
          <input ref={pageRef} inputMode="numeric" data-testid="page-note-page" value={page} onChange={(e) => setPage(e.target.value.replace(/[^\d]/g, "").slice(0, 5))} placeholder="41" />
        </label>
        <div className="page-note-rich" onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }}>
          <MiniRich docKey={`new-${draftKey}`} html={draft.html} en={en} testId="page-note-text" onChange={(h, t) => setDraft({ html: h, text: t })}
            placeholder={en ? "What did you note on this page?" : "Bu sayfada ne not aldın?"} />
        </div>
        <button type="button" className="primary small" data-testid="page-note-add" disabled={!cleanPage(page) || !text.trim()} onClick={add}><Plus size={14} />{en ? "Add" : "Ekle"}</button>
      </div>
      {list.length > 0 && (
        <ol className="page-note-list">
          {list.map((n) => (
            <li key={n.id} className="page-note" data-testid="page-note">
              <label className="page-no"><small>{en ? "p." : "S."}</small>
                <input inputMode="numeric" value={String(n.page)} aria-label={en ? "Page" : "Sayfa"}
                  onChange={(e) => { const p = cleanPage(e.target.value); if (p) write(list.map((x) => (x.id === n.id ? { ...x, page: p } : x))); }} />
              </label>
              <div className="page-note-rich">
                <MiniRich docKey={n.id} html={noteHtml(n)} en={en} placeholder={en ? "Note" : "Not"}
                  onChange={(h, t) => onChange(JSON.stringify(list.map((x) => (x.id === n.id ? { ...x, text: t, html: h } : x))))}
                  onBlur={() => write(list)} />
              </div>
              <button type="button" className="iconbtn danger" aria-label={en ? "Delete note" : "Notu sil"} onClick={() => write(list.filter((x) => x.id !== n.id))}><Trash2 size={15} /></button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** v1.2.62: tap a cover → the whole book on one scrolling page: cover and details on top, then your own notes and review
 *  in a wide box and the page notes in page order. Changes save themselves (a moment after you stop typing, and on close). */
function BookPage({ item, accountId, startWriting, onEdit, onClose }: { item: OpenItem; accountId: string; startWriting?: boolean; onEdit: (item: OpenItem) => void; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const d = item.data;
  const [review, setReview] = useState(() => reviewHtml(d));
  const [pages, setPages] = useState(d.fields.bookPages || "");
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const touch = useTouchLayout();
  const [tab, setTab] = useState<"pages" | "review" | "about">(startWriting ? "review" : "pages");
  const [writing, setWriting] = useState(Boolean(startWriting));
  const latest = useRef({ item, review, pages });
  // Keep in step with changes made elsewhere (the edit window, another device) unless you are typing something unsaved here.
  const seen = useRef({ body: reviewHtml(d), pages: d.fields.bookPages || "" });
  useEffect(() => {
    const body = reviewHtml(d);
    const pg = d.fields.bookPages || "";
    setReview((r) => (r === seen.current.body ? body : r));
    setPages((p) => (serializePageNotes(parsePageNotes(p)) === serializePageNotes(parsePageNotes(seen.current.pages)) ? pg : p));
    seen.current = { body, pages: pg };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.body, d.fields.bookReviewHtml, d.fields.bookPages]);
  latest.current = { item, review, pages };
  // Saves run one after another, and each waits for the stored book to arrive: two saves at once would start from the same
  // old copy, so the second would be refused or would put the old text back.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const inLine = useCallback((job: () => Promise<void>) => {
    waiting.current += 1;
    const run = queue.current.then(job).catch(() => undefined).finally(() => { waiting.current -= 1; });
    queue.current = run;
    return run;
  }, []);
  const arrived = useCallback(async (old: OpenItem) => {
    const same = () => latest.current.item.revision === old.revision && latest.current.item.updatedAt === old.updatedAt;
    for (let i = 0; i < 40 && same(); i += 1) await new Promise((done) => window.setTimeout(done, 25));
    return !same();
  }, []);
  const store = useCallback(async () => {
    const { item: cur, review: r, pages: p } = latest.current;
    const cleanPages = serializePageNotes(parsePageNotes(p));
    if (r === reviewHtml(cur.data) && cleanPages === (cur.data.fields.bookPages || "")) return;
    setState("saving");
    try {
      seen.current = { body: r, pages: cleanPages };
      if (!(await v.saveItem(accountId, { ...cur.data, body: htmlToText(r), fields: { ...cur.data.fields, bookReviewHtml: r, bookPages: cleanPages }, modifiedAt: new Date().toISOString() }, cur))) { setState(""); return; }
      setState((await arrived(cur)) ? "saved" : "");
    } catch {
      setState("");
      v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
    }
  }, [accountId, arrived, en, v]);
  const flush = useCallback(() => inLine(store), [inLine, store]);
  useEffect(() => { const t = window.setTimeout(() => void flush(), 900); return () => window.clearTimeout(t); }, [review, pages, flush]);
  const close = useCallback(() => {
    if (!waiting.current) { void flush(); onClose(); return; }
    void flush().then(onClose); // a save is still running: the last words have to wait for it
  }, [flush, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".book-editor")) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  async function quick(fields: Record<string, string>) {
    await flush();
    await inLine(async () => {
      const cur = latest.current.item;
      await v.saveItem(accountId, { ...cur.data, fields: { ...cur.data.fields, ...fields }, modifiedAt: new Date().toISOString() }, cur);
      await arrived(cur);
    });
  }
  const st = BOOK_STATUS.find((x) => x.id === bookStatus(d)) || BOOK_STATUS[0];
  const toReview = (html: string) => setReview((r) => (r ? `${r}<br><br>${html}` : html));
  const statusRow = (
    <div className="seg">
      {BOOK_STATUS.map((x) => <button key={x.id} type="button" className={st.id === x.id ? "on" : ""} onClick={() => void quick({ bookStatus: x.id })}>{en ? x.en : x.tr}</button>)}
    </div>
  );
  if (touch) {
    const count = parsePageNotes(pages).filter((n) => n.text.trim()).length;
    const shown = tab === "about" && !d.fields.bookDesc ? "pages" : tab;
    const tabBtn = (id: typeof tab, label: string, n = 0) => (
      <button type="button" role="tab" aria-selected={shown === id} className={shown === id ? "on" : ""} data-testid={`book-tab-${id}`} onClick={() => setTab(id)}>{label}{n > 0 && <em>{n}</em>}</button>
    );
    return createPortal(
      <div className="book-page touch" role="dialog" aria-modal="true" aria-label={d.name} data-testid="book-page">
        <div className="book-page-bar">
          <button type="button" className="ghost" data-back="" data-testid="book-page-back" onClick={close}><ArrowLeft size={18} />{en ? "Books" : "Kitaplar"}</button>
          <span className="book-page-state muted">{state === "saving" ? (en ? "Saving…" : "Kaydediliyor…") : state === "saved" ? (en ? "Saved" : "Kaydedildi") : ""}</span>
          <FavStar item={item} accountId={accountId} size={19} />
          <button type="button" className="ghost" data-testid="book-page-edit" onClick={() => void flush().then(() => onEdit(latest.current.item))}><Pencil size={16} />{en ? "Edit" : "Düzenle"}</button>
        </div>
        <div className="book-touch-body">
          <header className="book-touch-hero">
            <div className="book-touch-cover"><BookCover data={d} size="lg" /></div>
            <div className="book-touch-info">
              <h1>{d.name}</h1>
              {d.fields.bookAuthor && <p className="book-page-author">{d.fields.bookAuthor}{d.fields.bookYear ? ` · ${d.fields.bookYear}` : ""}</p>}
              {d.fields.bookCat && <span className="book-card-cat">{d.fields.bookCat}</span>}
              <Stars value={bookRating(d)} onChange={(n) => void quick({ bookRating: String(n) })} />
            </div>
          </header>
          {statusRow}
          <div className="book-tabs" role="tablist">
            {tabBtn("pages", en ? "Page notes" : "Sayfa notları", count)}
            {tabBtn("review", en ? "My review" : "Yorumum")}
            {d.fields.bookDesc && tabBtn("about", en ? "About" : "Hakkında")}
          </div>
          {shown === "pages" && <PageNotesTouch bare value={pages} onChange={setPages} book={d.name} onToReview={(h) => { toReview(h); setTab("review"); }} />}
          {shown === "review" && (
            <div className="page-notes touch">
              {htmlToText(review).trim()
                ? <button type="button" className="page-note-card" data-testid="book-review-card" onClick={() => setWriting(true)}><RichView className="page-note-body" html={review} /></button>
                : <p className="page-notes-empty muted">{en ? "What did you think of the book? Only you can see this." : "Kitap hakkında ne düşündün? Bunu yalnız sen görürsün."}</p>}
              <button type="button" className="primary page-note-new" data-testid="book-review-write" onClick={() => setWriting(true)}><Pencil size={17} />{htmlToText(review).trim() ? (en ? "Continue writing" : "Yazmaya devam et") : (en ? "Write a review" : "Yorum yaz")}</button>
            </div>
          )}
          {shown === "about" && <p className="book-page-desc">{d.fields.bookDesc}</p>}
        </div>
        {writing && (
          <NoteWriter docKey={`review-${item.id}`} heading={en ? "My notes and review" : "Notlarım ve yorumum"} book={d.name} en={en} html={review}
            placeholder={en ? "Write as much as you like…" : "İstediğin kadar yaz…"} onLive={(h) => setReview(h)} onClose={() => { void flush(); setWriting(false); }} />
        )}
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div className="book-page" role="dialog" aria-modal="true" aria-label={d.name} data-testid="book-page">
      <div className="book-page-bar">
        <button type="button" className="ghost" data-back="" data-testid="book-page-back" onClick={close}><ArrowLeft size={18} />{en ? "Books" : "Kitaplar"}</button>
        <span className="book-page-state muted">{state === "saving" ? (en ? "Saving…" : "Kaydediliyor…") : state === "saved" ? (en ? "Saved" : "Kaydedildi") : ""}</span>
        <FavStar item={item} accountId={accountId} size={17} />
        <button type="button" className="ghost" data-testid="book-page-edit" onClick={() => void flush().then(() => onEdit(latest.current.item))}><Pencil size={16} />{en ? "Edit" : "Düzenle"}</button>
      </div>
      <div className="book-page-body">
        <header className="book-page-hero">
          <div className="book-page-cover"><BookCover data={d} size="lg" /></div>
          <div className="book-page-info">
            <h1>{d.name}</h1>
            {d.fields.bookAuthor && <p className="book-page-author">{d.fields.bookAuthor}{d.fields.bookYear ? ` · ${d.fields.bookYear}` : ""}</p>}
            {statusRow}
            <Stars value={bookRating(d)} onChange={(n) => void quick({ bookRating: String(n) })} />
            {d.fields.bookCat && <span className="book-card-cat">{d.fields.bookCat}</span>}
          </div>
        </header>
        {d.fields.bookDesc && <section className="book-page-sec"><h2>{en ? "About the book" : "Kitap hakkında"}</h2><p className="book-page-desc">{d.fields.bookDesc}</p></section>}
        <section className="book-page-sec">
          <h2><Pencil size={16} />{en ? "My notes and review" : "Kendi notlarım ve yorumum"}</h2>
          <div className="book-page-review">
            <MiniRich docKey={`page-${item.id}`} html={review} en={en} minHeight={220} testId="book-page-review" onChange={(h) => setReview(h)} onBlur={() => void flush()}
              placeholder={en ? "Write as much as you like: what you thought, quotes, ideas… Only you can see this." : "İstediğin kadar yaz: ne düşündün, sevdiğin cümleler, fikirlerin… Bunu yalnız sen görürsün."} />
          </div>
        </section>
        <section className="book-page-sec">
          <PageNotesEditor value={pages} onChange={setPages} book={d.name} onToReview={toReview} />
        </section>
      </div>
    </div>,
    document.body,
  );
}

function BookEditor({ item, initialName, accountId, cats, onAddCat, onClose }: { item: OpenItem | null; initialName?: string; accountId: string; cats: string[]; onAddCat: (c: string) => void; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [draft, setDraft] = useState<EntryData>(() => {
    if (item) return { ...item.data, fields: { ...item.data.fields } };
    const d = emptyEntry("memo");
    d.template = BOOK_TEMPLATE;
    d.fields = { bookStatus: "want" };
    if (initialName) d.name = initialName;
    return d;
  });
  const [hits, setHits] = useState<CoverHit[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverMsg, setCoverMsg] = useState("");
  const [newCat, setNewCat] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [start] = useState(draft);
  const dirty = draftNeedsSave(start, draft, !item);
  const [needName, setNeedName] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const f = draft.fields;
  const setField = (k: string, val: string) => setDraft((d) => ({ ...d, fields: { ...d.fields, [k]: val } }));

  // v1.2.64: back, ×, Esc and a click outside save first; only «Vazgeç» throws the changes away.
  const closeSaving = () => { if (savingRef.current) return; if (dirty) void save(); else onClose(); };
  useTopEscape(boxRef, closeSaving);
  useEffect(() => () => abortRef.current?.abort(), []);

  async function useHit(list: CoverHit[], index: number) {
    const hit = list[index];
    if (!hit) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setCoverBusy(true);
    setCoverMsg("");
    try {
      const blob = await downloadCover(hit.coverId, ctrl.signal);
      const src = await compressNoteImage(blob, COVER_BUDGET);
      setDraft((d) => ({
        ...d,
        // v1.2.62: author and category fill themselves when empty (the user can still change them).
        fields: { ...d.fields, bookCover: src, bookCoverOff: "", bookAuthor: d.fields.bookAuthor || hit.author, bookYear: d.fields.bookYear || hit.year,
          bookCat: d.fields.bookCat || guessBookCat(hit.subjects, cats) },
      }));
      setHitIndex(index);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setCoverMsg(en ? "The cover could not be downloaded." : "Kapak indirilemedi.");
    } finally {
      setCoverBusy(false);
    }
  }

  async function findCover(auto = false) {
    const title = draft.name.trim();
    if (title.length < 2) { if (!auto) setCoverMsg(en ? "Write the book's name first." : "Önce kitabın adını yaz."); return; }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setCoverBusy(true);
    setCoverMsg("");
    try {
      const list = await searchCovers(title, f.bookAuthor || "", ctrl.signal);
      setHits(list);
      if (!list.length) { setCoverMsg(en ? "No cover found on the internet. You can add your own picture." : "İnternette kapak bulunamadı. Kendi görselini ekleyebilirsin."); setCoverBusy(false); return; }
      await useHit(list, 0);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setCoverMsg(en ? "No internet connection or the search service did not answer." : "İnternet yok ya da arama hizmeti yanıt vermedi.");
      setCoverBusy(false);
    }
  }

  // Automatic: a new title with no picture (and the user did not remove one on purpose) → look for the cover.
  const autoKey = `${draft.name.trim().toLocaleLowerCase("tr")}`;
  const lastAuto = useRef("");
  useEffect(() => {
    if (f.bookCover || f.bookCoverOff === "1" || autoKey.length < 3 || lastAuto.current === autoKey) return;
    const timer = window.setTimeout(() => { lastAuto.current = autoKey; void findCover(true); }, 1100);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey, f.bookCover, f.bookCoverOff]);

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setCoverBusy(true);
    try {
      const src = await compressNoteImage(file, COVER_BUDGET);
      setDraft((d) => ({ ...d, fields: { ...d.fields, bookCover: src, bookCoverOff: "" } }));
      setCoverMsg("");
    } catch {
      setCoverMsg(en ? "This picture could not be used." : "Bu görsel kullanılamadı.");
    } finally {
      setCoverBusy(false);
    }
  }

  async function save() {
    if (savingRef.current) return;
    if (!draft.name.trim()) { setNeedName(true); titleRef.current?.focus(); titleRef.current?.scrollIntoView({ block: "center" }); return; }
    savingRef.current = true;
    setSaving(true);
    try {
      if (!(await v.saveItem(accountId, { ...draft, name: draft.name.trim(), modifiedAt: new Date().toISOString() }, item))) return;
      v.setToast({ text: item ? (en ? "Book saved" : "Kitap kaydedildi") : (en ? "Book added" : "Kitap eklendi") });
      onClose();
    } catch {
      v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const rating = bookRating(draft);
  return (
    <div className="modal-back edit-back" ref={boxRef} onClick={(e) => { if (e.target === e.currentTarget) closeSaving(); }}>
      <div className="modal modal-flex edit-window book-editor" data-testid="book-editor" role="dialog" aria-label={en ? "Book" : "Kitap"}>
        <SaveHead en={en} dirty={dirty} saving={saving} onClose={closeSaving} title={item ? (en ? "Book" : "Kitap") : (en ? "New book" : "Yeni kitap")}
          note={needName && !draft.name.trim() ? (en ? "Write the book's name to save it" : "Kaydetmek için kitabın adını yaz") : undefined} />
        <div className="modal-body-scroll">
        <div className="book-editor-grid">
          <div className="book-editor-cover">
            <div className="book-editor-cover-box">
              <BookCover data={draft} size="lg" />
              {coverBusy && <span className="book-cover-busy"><Loader2 className="spin" size={26} /></span>}
            </div>
            <div className="book-cover-actions">
              <button type="button" className="ghost small" onClick={() => fileRef.current?.click()}><ImagePlus size={14} />{en ? "My picture" : "Görsel yükle"}</button>
              <button type="button" className="ghost small" data-testid="book-find-cover" disabled={coverBusy} onClick={() => void findCover()}><Globe size={14} />{en ? "Find online" : "İnternetten bul"}</button>
              {hits.length > 1 && <button type="button" className="ghost small" disabled={coverBusy} onClick={() => void useHit(hits, (hitIndex + 1) % hits.length)}><RefreshCw size={14} />{en ? "Another cover" : "Başka kapak"} ({hitIndex + 1}/{hits.length})</button>}
              {f.bookCover && <button type="button" className="ghost small danger" data-testid="book-remove-cover" onClick={() => setDraft((d) => ({ ...d, fields: { ...d.fields, bookCover: "", bookCoverOff: "1" } }))}><ImageOff size={14} />{en ? "Remove picture" : "Görseli kaldır"}</button>}
            </div>
            {coverMsg && <p className="muted small book-cover-msg">{coverMsg}</p>}
            <p className="muted tiny">{en ? "Only the book's name is sent to Open Library to find a cover; the picture is then kept encrypted in your vault." : "Kapak için yalnız kitabın adı Open Library'ye sorulur; görsel sonra kasanda şifreli saklanır."}</p>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void pickFile(file); }} />
          </div>
          <div className="stack book-editor-fields">
            <label className="field"><span>{en ? "Book name" : "Kitabın adı"}</span>
              <input ref={titleRef} autoFocus data-testid="book-title" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder={en ? "e.g. Madonna in a Fur Coat" : "örn. Kürk Mantolu Madonna"} />
            </label>
            <label className="field"><span>{en ? "Author" : "Yazar"}</span>
              <input data-testid="book-author" value={f.bookAuthor || ""} onChange={(e) => setField("bookAuthor", e.target.value)} />
            </label>
            <div className="field"><span>{en ? "Category" : "Kategori"}</span>
              <div className="book-cat-pick">
                <select data-testid="book-cat" value={f.bookCat || ""} onChange={(e) => setField("bookCat", e.target.value)}>
                  <option value="">{en ? "— none —" : "— yok —"}</option>
                  {cats.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder={en ? "New category" : "Yeni kategori"}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const c = cleanCat(newCat); if (c) { onAddCat(c); setField("bookCat", c); setNewCat(""); } } }} />
                <button type="button" className="ghost small" disabled={!cleanCat(newCat)} onClick={() => { const c = cleanCat(newCat); if (c) { onAddCat(c); setField("bookCat", c); setNewCat(""); } }}><Plus size={14} />{en ? "Add" : "Ekle"}</button>
              </div>
            </div>
            <div className="field"><span>{en ? "Status" : "Durum"}</span>
              <div className="seg">
                {BOOK_STATUS.map((s) => <button key={s.id} type="button" className={bookStatus(draft) === s.id ? "on" : ""} onClick={() => setField("bookStatus", s.id)}>{en ? s.en : s.tr}</button>)}
              </div>
            </div>
            <div className="field"><span>{en ? "My rating" : "Puanım"}</span><Stars value={rating} onChange={(n) => setField("bookRating", String(n))} /></div>
            <div className="field book-review-field"><span><Pencil size={14} />{en ? "My notes and review" : "Kendi notlarım ve yorumum"}</span>
              <MiniRich docKey={`edit-${item?.id || "new"}`} html={reviewHtml(draft)} en={en} minHeight={150} testId="book-review"
                onChange={(h, t) => setDraft((d) => ({ ...d, body: t, fields: { ...d.fields, bookReviewHtml: h } }))}
                placeholder={en ? "Write anything: what you thought, quotes… Only you can see this." : "İstediğini yaz: ne düşündün, sevdiğin cümleler… Bunu yalnız sen görürsün."} />
            </div>
            <PageNotesEditor value={f.bookPages || ""} onChange={(raw) => setField("bookPages", raw)} book={draft.name} />
            <label className="field"><span>{en ? "Description" : "Açıklama"}</span>
              <textarea rows={3} data-testid="book-desc" value={f.bookDesc || ""} onChange={(e) => setField("bookDesc", e.target.value)} placeholder={en ? "What is the book about?" : "Kitap ne anlatıyor?"} />
            </label>
            <label className="book-fav-toggle">
              <input type="checkbox" checked={Boolean(draft.favorite || draft.quickAccess)} onChange={(e) => setDraft((d) => ({ ...d, favorite: e.target.checked, quickAccess: e.target.checked }))} />
              <Star size={15} />{en ? "Show in Favourites / Quick Access" : "Favoriler / Hızlı Erişim'de göster"}
            </label>
          </div>
        </div>
        </div>
        <div className="modal-foot-sticky">
          {item && <button type="button" className="danger" onClick={() => { void v.trashItem(item); onClose(); }}><Trash2 />{en ? "Delete" : "Sil"}</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="ghost" onClick={onClose}>{en ? "Cancel" : "Vazgeç"}</button>
          <button type="button" className="primary" data-testid="book-save" disabled={saving} onClick={() => void save()}>{saving ? <Loader2 className="spin" /> : <Check />}{en ? "Save" : "Kaydet"}</button>
        </div>
      </div>
    </div>
  );
}

function BookCatsModal({ cats, counts, books, onSave, onClose }: { cats: string[]; counts: Map<string, number>; books: { item: OpenItem; accountId: string }[]; onSave: (list: string[]) => void; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [list, setList] = useState(cats.map((c) => ({ from: c, to: c })));
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);
  const pendingAdd = cleanCat(add);
  const dirty = Boolean(pendingAdd) || removed.length > 0 || list.length !== cats.length || list.some((r) => cleanCat(r.to) !== r.from && Boolean(cleanCat(r.to)));
  const closeSaving = () => { if (busyRef.current) return; if (dirty) void apply(); else onClose(); };
  useTopEscape(boxRef, closeSaving);

  async function apply() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const byAccount = new Map<string, { id: string; fields: Record<string, string> }[]>();
      const push = (from: string, to: string) => {
        for (const row of books) {
          const change = planCatChange([{ id: row.item.id, data: row.item.data }], from, to);
          if (change.length) byAccount.set(row.accountId, [...(byAccount.get(row.accountId) || []), ...change]);
        }
      };
      for (const r of list) if (cleanCat(r.to) && cleanCat(r.to) !== r.from) push(r.from, r.to);
      for (const r of removed) push(r, "");
      for (const [acc, changes] of byAccount) await v.bulkSetFields(acc, changes);
      const next: string[] = [];
      // a name typed in the «new» box counts too, even if «Ekle» was not pressed; a name wiped empty keeps its old one
      for (const r of [...list, ...(pendingAdd ? [{ from: pendingAdd, to: pendingAdd }] : [])]) { const c = cleanCat(r.to) || r.from; if (c && !next.some((x) => x.toLocaleLowerCase("tr") === c.toLocaleLowerCase("tr"))) next.push(c); }
      onSave(next);
      v.setToast({ text: en ? "Categories saved" : "Kategoriler kaydedildi" });
      onClose();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="modal-back edit-back" ref={boxRef} onClick={(e) => { if (e.target === e.currentTarget) closeSaving(); }}>
      <div className="modal modal-flex edit-window book-cats-modal" data-testid="book-cats-modal" role="dialog">
        <SaveHead en={en} dirty={dirty} saving={busy} onClose={closeSaving} title={en ? "Book categories" : "Kitap kategorileri"} />
        <div className="modal-body-scroll">
        <p className="muted small" style={{ marginTop: 0 }}>{en ? "Rename a category to move its books with it. Deleting a category keeps the books (they become uncategorised)." : "Adını değiştirdiğin kategorinin kitapları da onunla gider. Silinen kategorinin kitapları silinmez, kategorisiz kalır."}</p>
        <div className="book-cats-list">
          {list.map((r, i) => (
            <div key={r.from} className="book-cats-row">
              <Pencil size={14} className="muted" />
              <input value={r.to} onChange={(e) => setList((l) => l.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
              <span className="muted small">{counts.get(r.from) || 0} {en ? "books" : "kitap"}</span>
              <button type="button" className="iconbtn danger" title={en ? "Delete category" : "Kategoriyi sil"} onClick={() => { setRemoved((x) => [...x, r.from]); setList((l) => l.filter((_, j) => j !== i)); }}><Trash2 size={15} /></button>
            </div>
          ))}
          <div className="book-cats-row add">
            <Plus size={14} className="muted" />
            <input value={add} data-testid="book-cats-add" onChange={(e) => setAdd(e.target.value)} placeholder={en ? "New category" : "Yeni kategori"}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const c = cleanCat(add); if (c) { setList((l) => [...l, { from: c, to: c }]); setAdd(""); } } }} />
            <button type="button" className="ghost small" disabled={!cleanCat(add)} onClick={() => { const c = cleanCat(add); if (c) { setList((l) => [...l, { from: c, to: c }]); setAdd(""); } }}>{en ? "Add" : "Ekle"}</button>
          </div>
        </div>
        </div>
        <div className="modal-foot-sticky">
          <span style={{ flex: 1 }} />
          <button type="button" className="ghost" onClick={onClose}>{en ? "Cancel" : "Vazgeç"}</button>
          <button type="button" className="primary" data-testid="book-cats-save" disabled={busy} onClick={() => void apply()}>{busy ? <Loader2 className="spin" /> : <Check />}{en ? "Save" : "Kaydet"}</button>
        </div>
      </div>
    </div>
  );
}
