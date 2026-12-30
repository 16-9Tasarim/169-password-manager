"use client";

// v1.2.62: a small formatted text box (bold / italic / underline) for book notes. The HTML goes through the same
// sanitizer as Notes, so only harmless formatting tags are ever stored.
import { useEffect, useRef } from "react";
import { Bold, Italic, Underline } from "lucide-react";
import { htmlToText, sanitizeNoteHtml } from "@/client/noteHtml";

type Props = { docKey: string; html: string; placeholder: string; en: boolean; onChange: (html: string, text: string) => void; onBlur?: () => void; autoFocus?: boolean; minHeight?: number; testId?: string; fill?: boolean; hint?: string };

export function MiniRich({ docKey, html, placeholder, en, onChange, onBlur, autoFocus, minHeight = 64, testId, fill, hint }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef("");
  // Load the stored text when the note changes (not on every keystroke, so the cursor never jumps).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (html !== last.current) { el.innerHTML = sanitizeNoteHtml(html); last.current = html; }
    if (autoFocus) {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);
  useEffect(() => {
    const el = ref.current;
    if (el && html !== last.current && document.activeElement !== el) { el.innerHTML = sanitizeNoteHtml(html); last.current = html; }
  }, [html]);
  function emit() {
    const el = ref.current;
    if (!el) return;
    const clean = sanitizeNoteHtml(el.innerHTML);
    const text = htmlToText(clean);
    const out = text.trim() ? clean : "";
    last.current = out;
    onChange(out, text);
  }
  function cmd(name: "bold" | "italic" | "underline") {
    ref.current?.focus();
    document.execCommand(name);
    emit();
  }
  const btn = (name: "bold" | "italic" | "underline", Icon: typeof Bold, label: string) => (
    <button type="button" className="mini-rich-btn" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd(name)}><Icon size={15} /></button>
  );
  return (
    <div className={`mini-rich ${fill ? "fill" : ""}`}>
      <div className="mini-rich-bar">
        {btn("bold", Bold, en ? "Bold (Ctrl+B)" : "Kalın (Ctrl+B)")}
        {btn("underline", Underline, en ? "Underline (Ctrl+U)" : "Altı çizili (Ctrl+U)")}
        {btn("italic", Italic, en ? "Italic (Ctrl+I)" : "İtalik (Ctrl+I)")}
        {hint && <span className="mini-rich-hint muted">{hint}</span>}
      </div>
      <div ref={ref} className="mini-rich-area" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={placeholder}
        data-placeholder={placeholder} data-testid={testId} style={{ minHeight }}
        onInput={emit} onBlur={() => { emit(); onBlur?.(); }}
        onPaste={(e) => { e.preventDefault(); const t = e.clipboardData.getData("text/plain"); document.execCommand("insertText", false, t); emit(); }} />
    </div>
  );
}

/** Formatted book text for display (already sanitized when stored; sanitized again here to be safe). */
export function RichView({ html, className }: { html: string; className?: string }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: sanitizeNoteHtml(html) }} />;
}
