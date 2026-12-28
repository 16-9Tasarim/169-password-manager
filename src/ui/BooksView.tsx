"use client";

// v1.2.60: «Kitaplar» tab inside Notes. A book = encrypted memo record (template «book»).
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, Globe, ImageOff, ImagePlus, Loader2, Pencil, Plus, RefreshCw, Search, Settings2, Star, Trash2 } from "lucide-react";
import { emptyEntry, type EntryData, type OpenItem } from "@/client/types";
import { compressNoteImage } from "@/client/noteImages";
import {
  BOOK_STATUS, BOOK_TEMPLATE, bookCatCounts, bookHue, bookInitials, bookRating, bookStatus, cleanCat, DEFAULT_BOOK_CATS_EN, DEFAULT_BOOK_CATS_TR,
  downloadCover, mergeBookCats, planCatChange, searchCovers, type BookStatus, type CoverHit,
} from "@/client/books";
import { useVault } from "@/ui/state";
import { AccountTag, scopeAccounts } from "@/ui/accountScope";
import { FavStar, isFav, noteRows } from "@/ui/noteShared";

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
  const [editing, setEditing] = useState<{ item: OpenItem | null; accountId: string } | null>(null);
  const [catsOpen, setCatsOpen] = useState(false);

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
            <div key={item.id} role="button" tabIndex={0} className="book-card" data-testid="book-card" onClick={() => setEditing({ item, accountId: owner })} onKeyDown={(e) => { if (e.key === "Enter") setEditing({ item, accountId: owner }); }}>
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
            </div>
          );
        })}
      </div>
      {editing && <BookEditor item={editing.item} accountId={editing.accountId} cats={cats} onAddCat={(c) => { if (!cats.some((x) => x.toLocaleLowerCase("tr") === c.toLocaleLowerCase("tr"))) saveOwnCats([...ownCats, c]); }} onClose={() => setEditing(null)} />}
      {catsOpen && <BookCatsModal cats={cats} counts={counts} books={all} onSave={saveOwnCats} onClose={() => setCatsOpen(false)} />}
    </div>
  );
}

function BookEditor({ item, accountId, cats, onAddCat, onClose }: { item: OpenItem | null; accountId: string; cats: string[]; onAddCat: (c: string) => void; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [draft, setDraft] = useState<EntryData>(() => {
    if (item) return { ...item.data, fields: { ...item.data.fields } };
    const d = emptyEntry("memo");
    d.template = BOOK_TEMPLATE;
    d.fields = { bookStatus: "want" };
    return d;
  });
  const [hits, setHits] = useState<CoverHit[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverMsg, setCoverMsg] = useState("");
  const [newCat, setNewCat] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const f = draft.fields;
  const setField = (k: string, val: string) => setDraft((d) => ({ ...d, fields: { ...d.fields, [k]: val } }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); abortRef.current?.abort(); };
  }, [onClose]);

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
        fields: { ...d.fields, bookCover: src, bookCoverOff: "", bookAuthor: d.fields.bookAuthor || hit.author, bookYear: d.fields.bookYear || hit.year },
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
    if (!draft.name.trim()) { setCoverMsg(en ? "Write the book's name." : "Kitabın adını yaz."); return; }
    setSaving(true);
    try {
      await v.saveItem(accountId, { ...draft, name: draft.name.trim(), modifiedAt: new Date().toISOString() }, item);
      v.setToast({ text: item ? (en ? "Book saved" : "Kitap kaydedildi") : (en ? "Book added" : "Kitap eklendi") });
      onClose();
    } catch {
      v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." });
    } finally {
      setSaving(false);
    }
  }

  const rating = bookRating(draft);
  return (
    <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal book-editor" data-testid="book-editor" role="dialog" aria-label={en ? "Book" : "Kitap"}>
        <div className="modal-head-sticky">
          <h2 style={{ margin: 0 }}>{item ? (en ? "Book" : "Kitap") : (en ? "New book" : "Yeni kitap")}</h2>
          <button type="button" className="iconbtn modal-close-btn" aria-label={en ? "Close" : "Kapat"} onClick={onClose}>×</button>
        </div>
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
              <input autoFocus data-testid="book-title" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder={en ? "e.g. Madonna in a Fur Coat" : "örn. Kürk Mantolu Madonna"} />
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
            <label className="field"><span>{en ? "Description" : "Açıklama"}</span>
              <textarea rows={3} data-testid="book-desc" value={f.bookDesc || ""} onChange={(e) => setField("bookDesc", e.target.value)} placeholder={en ? "What is the book about?" : "Kitap ne anlatıyor?"} />
            </label>
            <label className="field"><span>{en ? "My review / notes" : "Yorumum / notlarım"}</span>
              <textarea rows={5} data-testid="book-review" value={draft.body || ""} onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))} placeholder={en ? "Only you can see this." : "Bunu yalnız sen görürsün."} />
            </label>
            <label className="book-fav-toggle">
              <input type="checkbox" checked={Boolean(draft.favorite || draft.quickAccess)} onChange={(e) => setDraft((d) => ({ ...d, favorite: e.target.checked, quickAccess: e.target.checked }))} />
              <Star size={15} />{en ? "Show in Favourites / Quick Access" : "Favoriler / Hızlı Erişim'de göster"}
            </label>
          </div>
        </div>
        <div className="row book-editor-foot">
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

  async function apply() {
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
      for (const r of list) { const c = cleanCat(r.to); if (c && !next.some((x) => x.toLocaleLowerCase("tr") === c.toLocaleLowerCase("tr"))) next.push(c); }
      onSave(next);
      v.setToast({ text: en ? "Categories saved" : "Kategoriler kaydedildi" });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal book-cats-modal" data-testid="book-cats-modal" role="dialog">
        <div className="modal-head-sticky">
          <h2 style={{ margin: 0 }}>{en ? "Book categories" : "Kitap kategorileri"}</h2>
          <button type="button" className="iconbtn modal-close-btn" aria-label={en ? "Close" : "Kapat"} onClick={onClose}>×</button>
        </div>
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
        <div className="row book-editor-foot">
          <span style={{ flex: 1 }} />
          <button type="button" className="ghost" onClick={onClose}>{en ? "Cancel" : "Vazgeç"}</button>
          <button type="button" className="primary" data-testid="book-cats-save" disabled={busy} onClick={() => void apply()}>{busy ? <Loader2 className="spin" /> : <Check />}{en ? "Save" : "Kaydet"}</button>
        </div>
      </div>
    </div>
  );
}
