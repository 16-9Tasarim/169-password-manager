"use client";

// v1.2.68: full-screen writing page for book notes on phones and tablets. The text fills everything between the top bar
// and the keyboard, so the line being written can never end up under the keyboard. What is typed is handed over at once
// (onLive); there is no save button to forget.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Trash2 } from "lucide-react";
import { cleanPage } from "@/client/books";
import { htmlToText } from "@/client/noteHtml";
import { MiniRich } from "./MiniRich";

const TOUCH = "(max-width: 720px), (pointer: coarse)";

/** Phone / tablet layout for books: small windows and touch screens. */
export function useTouchLayout(): boolean {
  const [on, setOn] = useState(() => typeof window !== "undefined" && window.matchMedia(TOUCH).matches);
  useEffect(() => {
    const m = window.matchMedia(TOUCH);
    const sync = () => setOn(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  return on;
}

type Props = {
  docKey: string; heading: string; book: string; en: boolean; html: string; placeholder: string;
  page?: string; // given = a page note, with its page number on top
  onLive: (html: string, text: string, page: number) => void;
  onDelete?: () => void;
  /** A page note without a number has no place in the list: the text can go to the review instead of being lost. */
  onNoPage?: (html: string) => void;
  onClose: () => void;
};

export function NoteWriter({ docKey, heading, book, en, html, placeholder, page, onLive, onDelete, onNoPage, onClose }: Props) {
  const paged = page !== undefined;
  const boxRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLInputElement>(null);
  const [no, setNo] = useState(page || "");
  const [text, setText] = useState(html);
  const [needPage, setNeedPage] = useState(false);
  const [sure, setSure] = useState(false);
  const startsOnPage = paged && !page;

  // Follow the visible part of the screen: browsers lay the keyboard over the page, the phone app shortens the page.
  useEffect(() => {
    const vv = window.visualViewport;
    const fit = () => {
      const el = boxRef.current;
      if (!el) return;
      if (vv) {
        el.style.height = `min(100%, ${Math.round(vv.height)}px)`;
        el.style.top = `${Math.max(0, Math.round(vv.offsetTop))}px`;
      }
      el.classList.toggle("kb", el.getBoundingClientRect().height < window.screen.height * 0.75);
      const area = el.querySelector<HTMLElement>(".mini-rich-area");
      const sel = window.getSelection();
      if (!area || !sel?.rangeCount || !area.contains(sel.anchorNode)) return;
      const caret = sel.getRangeAt(0).getBoundingClientRect();
      const box = area.getBoundingClientRect();
      if (!caret.height) return;
      if (caret.bottom > box.bottom - 12) area.scrollTop += caret.bottom - box.bottom + 28;
      else if (caret.top < box.top) area.scrollTop -= box.top - caret.top + 12;
    };
    fit();
    const watch = new ResizeObserver(fit);
    if (boxRef.current) watch.observe(boxRef.current);
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    return () => { watch.disconnect(); vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit); };
  }, []);
  useEffect(() => { if (startsOnPage) pageRef.current?.focus(); }, [startsOnPage]);

  const done = useCallback(() => {
    if (paged && !page && !cleanPage(no) && htmlToText(text).trim()) { setNeedPage(true); pageRef.current?.focus(); return; }
    onClose();
  }, [no, onClose, page, paged, text]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); done(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [done]);
  const toText = () => boxRef.current?.querySelector<HTMLElement>(".mini-rich-area")?.focus();

  return createPortal(
    <div className="note-writer" ref={boxRef} role="dialog" aria-modal="true" aria-label={heading} data-testid="note-writer">
      <div className="note-writer-bar">
        <button type="button" className="iconbtn" data-back="" data-testid="note-writer-back" aria-label={en ? "Back" : "Geri"} onClick={done}><ArrowLeft size={20} /></button>
        <div className="note-writer-title"><strong>{heading}</strong><small className="muted">{book}</small></div>
        <button type="button" className="primary" data-testid="note-writer-done" onClick={done}><Check size={17} />{en ? "Done" : "Bitti"}</button>
      </div>
      {paged && (
        <label className={`note-writer-page ${needPage && !cleanPage(no) ? "need" : ""}`}>
          <span>{en ? "Page" : "Sayfa"}</span>
          <input ref={pageRef} inputMode="numeric" enterKeyHint="next" data-testid="note-writer-page" value={no} placeholder="41"
            onChange={(e) => {
              const next = e.target.value.replace(/[^\d]/g, "").slice(0, 5);
              setNo(next);
              if (cleanPage(next)) onLive(text, htmlToText(text), cleanPage(next));
            }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); toText(); } }} />
          {onDelete && (
            <button type="button" className={`ghost small danger ${sure ? "sure" : ""}`} data-testid="note-writer-delete" onClick={() => { if (sure) onDelete(); else setSure(true); }}>
              <Trash2 size={15} />{sure ? (en ? "Tap again to delete" : "Silmek için tekrar dokun") : (en ? "Delete" : "Sil")}
            </button>
          )}
        </label>
      )}
      {needPage && !cleanPage(no) && (
        <div className="note-writer-need" role="alert">
          <span>{en ? "Write the page number to save this note." : "Bu notu kaydetmek için sayfa numarasını yaz."}</span>
          {onNoPage && <button type="button" className="ghost small" data-testid="note-writer-to-review" onClick={() => onNoPage(text)}>{en ? "Add to my review" : "Yorumuma ekle"}</button>}
          <button type="button" className="ghost small danger" onClick={onClose}>{en ? "Discard" : "Notu at"}</button>
        </div>
      )}
      <MiniRich docKey={docKey} html={html} en={en} fill autoFocus={!startsOnPage} minHeight={0} testId="note-writer-text" placeholder={placeholder}
        onChange={(h, t) => { setText(h); onLive(h, t, cleanPage(no)); }} hint={en ? "Saves itself" : "Kendiliğinden kaydedilir"} />
    </div>,
    document.body,
  );
}
