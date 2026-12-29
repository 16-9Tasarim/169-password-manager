"use client";

// v1.2.64: one top bar for every add / edit window. It never scrolls away, and both the back button and × save what
// was typed before closing. Only «Vazgeç» at the bottom throws changes away.
import { ArrowLeft, Loader2, X } from "lucide-react";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";

export function SaveHead({ title, icon, en, dirty, saving, note, onClose, children, closeTestId = "modal-close-btn" }: {
  title: ReactNode; icon?: ReactNode; en: boolean; dirty: boolean; saving?: boolean; note?: string;
  onClose: () => void; children?: ReactNode; closeTestId?: string;
}) {
  const label = dirty ? (en ? "Save and close" : "Kaydet ve kapat") : (en ? "Close" : "Kapat");
  return (
    <div className="modal-head-sticky save-head">
      <button type="button" className="ghost save-head-back" data-testid="save-back-btn" aria-label={label} title={label} disabled={saving} onClick={onClose}>
        {saving ? <Loader2 size={18} className="spin" /> : <ArrowLeft size={18} />}<span>{en ? "Back" : "Geri"}</span>
      </button>
      <div className="save-head-title">
        <strong>{icon}<span>{title}</span></strong>
        {note
          ? <small className="save-head-note" role="alert" data-testid="save-head-note">{note}</small>
          : <small className="muted" data-testid="save-head-hint">{saving ? (en ? "Saving…" : "Kaydediliyor…") : dirty ? (en ? "Saved when you close" : "Kapatınca kaydedilir") : ""}</small>}
      </div>
      {children}
      <button type="button" className="iconbtn modal-close-btn" data-testid={closeTestId} aria-label={label} title={label} disabled={saving} onClick={onClose}><X size={18} /></button>
    </div>
  );
}

/** Esc, and only for the window on top: a window opened above this one keeps its own Esc. */
export function useTopEscape(box: RefObject<HTMLElement | null>, onEscape: () => void) {
  const fn = useRef(onEscape);
  fn.current = onEscape;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const all = document.querySelectorAll(".modal-back");
      if (box.current && all[all.length - 1] !== box.current) return;
      fn.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [box]);
}
