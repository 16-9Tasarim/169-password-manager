"use client";

// v1.2.16: note editor with a formatting bar. v1.2.18: much richer — text colour and highlight (brand palette, no
// brand colours), headings, alignment, checklist (click the box to tick), link, quote, code, divider, indent, undo / redo,
// word count. Same editor in the Notes screen and in «Yeni Kayıt Ekle». Ctrl+B / I / U / Z / Y work too.
import { useEffect, useRef, useState } from "react";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, CalendarPlus, CaseLower, CaseSensitive, CaseUpper, Code,
  Heading1, Heading2, Heading3, Highlighter, IndentDecrease, IndentIncrease, Italic, Link2, List, ListChecks, ListOrdered,
  Minus, Pilcrow, Quote, Redo2, RemoveFormatting, Strikethrough, Underline, Undo2,
} from "lucide-react";
import { changeCase, htmlToText, NOTE_HIGHLIGHTS, NOTE_TEXT_COLORS, sanitizeNoteHtml } from "@/client/noteHtml";

type Props = { docKey: string; html: string; en: boolean; placeholder: string; onChange: (html: string, text: string) => void };
type Pop = null | "color" | "mark" | "link";

export function RichNote({ docKey, html, en, placeholder, onChange }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const [pop, setPop] = useState<Pop>(null);
  const [link, setLink] = useState("");
  const [count, setCount] = useState({ words: 0, chars: 0 });
  // Load the note only when another note is opened, so typing never jumps the cursor.
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = sanitizeNoteHtml(html);
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);
  function measure() {
    const text = ref.current?.innerText || "";
    setCount({ words: (text.match(/\S+/g) || []).length, chars: text.replace(/\s/g, "").length });
  }
  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const clean = el.innerHTML;
    onChange(clean, htmlToText(clean));
    measure();
  };
  const keepSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && ref.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
  };
  const restoreSelection = () => {
    ref.current?.focus();
    if (saved.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(saved.current);
    }
  };
  const cmd = (name: string, value?: string, css = false) => {
    restoreSelection();
    document.execCommand("styleWithCSS", false, css ? "true" : "false");
    document.execCommand(name, false, value);
    document.execCommand("styleWithCSS", false, "false");
    setPop(null);
    emit();
  };
  const block = (tag: string) => cmd("formatBlock", tag === "p" ? "div" : tag);
  const recase = (mode: "upper" | "lower" | "title") => {
    const sel = window.getSelection();
    const text = sel?.toString() || "";
    if (!text || !ref.current || !sel?.anchorNode || !ref.current.contains(sel.anchorNode)) return;
    document.execCommand("insertText", false, changeCase(text, mode));
    emit();
  };
  const today = () => {
    restoreSelection();
    const d = new Date().toLocaleString(en ? "en-GB" : "tr-TR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
    document.execCommand("insertText", false, d + " ");
    emit();
  };
  const checklist = () => {
    restoreSelection();
    document.execCommand("insertUnorderedList");
    const sel = window.getSelection();
    let node: Node | null = sel?.anchorNode || null;
    while (node && node !== ref.current && (node as Element).tagName !== "UL") node = node.parentNode;
    if (node && node !== ref.current) {
      const ul = node as HTMLElement;
      if (ul.getAttribute("data-check") === "1") {
        // Second press turns it back into a normal list.
        ul.removeAttribute("data-check");
        ul.querySelectorAll("li").forEach((li) => li.removeAttribute("data-c"));
      } else {
        ul.setAttribute("data-check", "1");
        ul.querySelectorAll("li").forEach((li) => { if (!li.getAttribute("data-c")) li.setAttribute("data-c", "0"); });
      }
    }
    emit();
  };
  const addLink = () => {
    const url = link.trim();
    if (!url) return;
    const href = /^(https?:|mailto:)/i.test(url) ? url : `https://${url}`;
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) document.execCommand("insertText", false, url);
    if (sel && !sel.isCollapsed) document.execCommand("createLink", false, href);
    else {
      // Collapsed after inserting the text: select the inserted text back and link it.
      const r = sel?.rangeCount ? sel.getRangeAt(0) : null;
      if (r && r.startContainer.nodeType === Node.TEXT_NODE && r.startOffset >= url.length) {
        const nr = document.createRange();
        nr.setStart(r.startContainer, r.startOffset - url.length);
        nr.setEnd(r.startContainer, r.startOffset);
        sel?.removeAllRanges();
        sel?.addRange(nr);
        document.execCommand("createLink", false, href);
        sel?.collapseToEnd();
      }
    }
    setLink("");
    setPop(null);
    emit();
  };
  const openPop = (p: Pop) => { keepSelection(); setPop(pop === p ? null : p); };

  const Btn = ({ title, onClick, children, testId }: { title: string; onClick: () => void; children: React.ReactNode; testId?: string }) => (
    <button type="button" className="rn-btn" title={title} aria-label={title} data-testid={testId} onMouseDown={(e) => { e.preventDefault(); keepSelection(); }} onClick={onClick}>{children}</button>
  );
  return (
    <div className="rich-note" data-testid="rich-note">
      <div className="rn-bar" role="toolbar" aria-label={en ? "Formatting" : "Biçim"}>
        <Btn title={en ? "Undo (Ctrl+Z)" : "Geri al (Ctrl+Z)"} onClick={() => cmd("undo")}><Undo2 size={16} /></Btn>
        <Btn title={en ? "Redo (Ctrl+Y)" : "Yinele (Ctrl+Y)"} onClick={() => cmd("redo")}><Redo2 size={16} /></Btn>
        <span className="rn-sep" />
        <Btn title={en ? "Normal text" : "Normal metin"} onClick={() => block("p")}><Pilcrow size={16} /></Btn>
        <Btn title={en ? "Heading 1" : "Büyük başlık"} onClick={() => block("h1")} testId="rn-h1"><Heading1 size={17} /></Btn>
        <Btn title={en ? "Heading 2" : "Orta başlık"} onClick={() => block("h2")}><Heading2 size={17} /></Btn>
        <Btn title={en ? "Heading 3" : "Küçük başlık"} onClick={() => block("h3")}><Heading3 size={17} /></Btn>
        <select className="rn-size" title={en ? "Text size" : "Yazı boyutu"} data-testid="rn-size" value="" onMouseDown={(e) => { e.stopPropagation(); keepSelection(); }} onChange={(e) => { const val = e.target.value; e.target.value = ""; if (val) cmd("fontSize", val); }}>
          <option value="">{en ? "Size" : "Boyut"}</option>
          <option value="1">{en ? "Tiny" : "Çok küçük"}</option>
          <option value="2">{en ? "Small" : "Küçük"}</option>
          <option value="3">{en ? "Normal" : "Normal"}</option>
          <option value="4">{en ? "Medium" : "Orta"}</option>
          <option value="5">{en ? "Large" : "Büyük"}</option>
          <option value="6">{en ? "Huge" : "Çok büyük"}</option>
        </select>
        <span className="rn-sep" />
        <Btn title={en ? "Bold (Ctrl+B)" : "Kalın (Ctrl+B)"} onClick={() => cmd("bold")} testId="rn-bold"><Bold size={16} /></Btn>
        <Btn title={en ? "Italic (Ctrl+I)" : "İtalik (Ctrl+I)"} onClick={() => cmd("italic")} testId="rn-italic"><Italic size={16} /></Btn>
        <Btn title={en ? "Underline (Ctrl+U)" : "Altı çizili (Ctrl+U)"} onClick={() => cmd("underline")}><Underline size={16} /></Btn>
        <Btn title={en ? "Strikethrough" : "Üstü çizili"} onClick={() => cmd("strikeThrough")}><Strikethrough size={16} /></Btn>
        <span className="rn-pop-wrap">
          <Btn title={en ? "Text colour" : "Yazı rengi"} onClick={() => openPop("color")} testId="rn-color"><Baseline size={17} /></Btn>
          {pop === "color" && (
            <span className="rn-pop" role="dialog" data-testid="rn-color-pop">
              <span className="rn-pop-title">{en ? "Text colour" : "Yazı rengi"}</span>
              <span className="rn-swatches">
                {NOTE_TEXT_COLORS.map((c) => (
                  <button key={c.hex} type="button" className="rn-swatch" title={en ? c.en : c.tr} aria-label={en ? c.en : c.tr} style={{ color: c.hex }} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("foreColor", c.hex)}>A</button>
                ))}
              </span>
              <button type="button" className="rn-pop-reset" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("removeFormat")}>{en ? "Default colour" : "Varsayılan renk"}</button>
            </span>
          )}
        </span>
        <span className="rn-pop-wrap">
          <Btn title={en ? "Highlight (background)" : "Vurgu (zemin rengi)"} onClick={() => openPop("mark")} testId="rn-mark"><Highlighter size={16} /></Btn>
          {pop === "mark" && (
            <span className="rn-pop" role="dialog" data-testid="rn-mark-pop">
              <span className="rn-pop-title">{en ? "Highlight" : "Zemin rengi"}</span>
              <span className="rn-swatches">
                {NOTE_HIGHLIGHTS.map((c) => (
                  <button key={c.css} type="button" className="rn-swatch mark" title={en ? c.en : c.tr} aria-label={en ? c.en : c.tr} style={{ background: c.css }} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("hiliteColor", c.css, true)} />
                ))}
              </span>
              <button type="button" className="rn-pop-reset" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("hiliteColor", "transparent", true)}>{en ? "No highlight" : "Zemini kaldır"}</button>
            </span>
          )}
        </span>
        <span className="rn-sep" />
        <Btn title={en ? "Align left" : "Sola hizala"} onClick={() => cmd("justifyLeft")}><AlignLeft size={16} /></Btn>
        <Btn title={en ? "Center" : "Ortala"} onClick={() => cmd("justifyCenter")} testId="rn-center"><AlignCenter size={16} /></Btn>
        <Btn title={en ? "Align right" : "Sağa hizala"} onClick={() => cmd("justifyRight")}><AlignRight size={16} /></Btn>
        <Btn title={en ? "Justify" : "İki yana yasla"} onClick={() => cmd("justifyFull")}><AlignJustify size={16} /></Btn>
        <span className="rn-sep" />
        <Btn title={en ? "Bulleted list" : "Madde işaretli liste"} onClick={() => cmd("insertUnorderedList")}><List size={16} /></Btn>
        <Btn title={en ? "Numbered list" : "Numaralı liste"} onClick={() => cmd("insertOrderedList")}><ListOrdered size={16} /></Btn>
        <Btn title={en ? "Checklist — click a box to tick it" : "Yapılacaklar listesi — kutuya tıklayıp işaretle"} onClick={checklist} testId="rn-check"><ListChecks size={16} /></Btn>
        <Btn title={en ? "Indent" : "İçeri al"} onClick={() => cmd("indent")}><IndentIncrease size={16} /></Btn>
        <Btn title={en ? "Outdent" : "Dışarı al"} onClick={() => cmd("outdent")}><IndentDecrease size={16} /></Btn>
        <span className="rn-sep" />
        <span className="rn-pop-wrap">
          <Btn title={en ? "Link" : "Bağlantı ekle"} onClick={() => openPop("link")} testId="rn-link"><Link2 size={16} /></Btn>
          {pop === "link" && (
            <span className="rn-pop rn-pop-link" role="dialog">
              <span className="rn-pop-title">{en ? "Link address" : "Bağlantı adresi"}</span>
              <input autoFocus value={link} placeholder="ornek.com" data-testid="rn-link-input" onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setPop(null); } }} />
              <span className="rn-pop-hint">{en ? "Select text first to turn it into a link. Ctrl+click opens it." : "Önce metni seçersen o metin bağlantı olur. Açmak için Ctrl+tık."}</span>
              <button type="button" className="primary small" onClick={addLink}>{en ? "Add" : "Ekle"}</button>
            </span>
          )}
        </span>
        <Btn title={en ? "Quote" : "Alıntı"} onClick={() => block("blockquote")}><Quote size={16} /></Btn>
        <Btn title={en ? "Code / fixed width" : "Kod (sabit aralıklı)"} onClick={() => block("pre")}><Code size={16} /></Btn>
        <Btn title={en ? "Divider line" : "Ayırıcı çizgi"} onClick={() => cmd("insertHorizontalRule")}><Minus size={16} /></Btn>
        <span className="rn-sep" />
        <Btn title={en ? "UPPER CASE (select text)" : "BÜYÜK HARF (metni seç)"} onClick={() => recase("upper")} testId="rn-upper"><CaseUpper size={17} /></Btn>
        <Btn title={en ? "lower case (select text)" : "küçük harf (metni seç)"} onClick={() => recase("lower")} testId="rn-lower"><CaseLower size={17} /></Btn>
        <Btn title={en ? "Title Case (select text)" : "Baş Harfler Büyük (metni seç)"} onClick={() => recase("title")}><CaseSensitive size={17} /></Btn>
        <Btn title={en ? "Insert today's date" : "Bugünün tarihini ekle"} onClick={today} testId="rn-date"><CalendarPlus size={16} /></Btn>
        <Btn title={en ? "Clear formatting" : "Biçimi temizle"} onClick={() => cmd("removeFormat")}><RemoveFormatting size={16} /></Btn>
      </div>
      {pop && <div className="rn-pop-back" onMouseDown={() => setPop(null)} />}
      <div
        ref={ref}
        className="rn-area note-body"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder}
        data-testid="rn-area"
        spellCheck={false}
        onInput={emit}
        onMouseUp={keepSelection}
        onKeyUp={keepSelection}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          // Checklist: a click on the box (left edge of the line) ticks / unticks it.
          const li = target.closest("li");
          if (li && li.parentElement?.getAttribute("data-check") === "1") {
            const box = li.getBoundingClientRect();
            if (e.clientX - box.left < 26) {
              li.setAttribute("data-c", li.getAttribute("data-c") === "1" ? "0" : "1");
              emit();
            }
          }
          const a = target.closest("a");
          if (a && (e.ctrlKey || e.metaKey)) {
            const href = a.getAttribute("href") || "";
            if (/^(https?:|mailto:)/i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
          }
        }}
        onPaste={(e) => {
          // Screenshots go to the note's image area (handled by the parent); text is pasted as plain text.
          if (Array.from(e.clipboardData.items || []).some((i) => i.type.startsWith("image/"))) return;
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          emit();
        }}
      />
      <div className="rn-foot" data-testid="rn-count">{en ? `${count.words} words · ${count.chars} characters` : `${count.words} kelime · ${count.chars} karakter`}</div>
    </div>
  );
}
