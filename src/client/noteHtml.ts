// v1.2.16: formatted notes (bold, italic, size, lists). The formatted version is kept encrypted in the record's
// `noteHtml` field; `body` always keeps the plain text, so search, copy, Ekip Merkezi and the extensions keep working.

const KEEP = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "BR", "DIV", "P", "UL", "OL", "LI", "FONT", "SPAN", "H1", "H2", "H3", "BLOCKQUOTE", "HR", "PRE", "CODE", "A",
  // v1.2.60: OneNote-like notes — pictures inside the text (on-device data URLs only), tables, sub/superscript.
  "IMG", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "SUB", "SUP"]);
/** Only pictures that already live inside the note (data URL) — never a web address, so a note can not load anything from outside. */
export const NOTE_IMG_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
export const NOTE_FONTS = [
  { css: "inherit", tr: "Varsayılan", en: "Default" },
  { css: "Georgia, 'Times New Roman', serif", tr: "Kitap (serif)", en: "Serif" },
  { css: "Consolas, 'Courier New', monospace", tr: "Daktilo", en: "Mono" },
  { css: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive", tr: "El yazısı", en: "Handwriting" },
];
const fontKey = (v: string) => v.toLowerCase().replace(/["'\s]/g, "");
const FONT_OK = new Set(NOTE_FONTS.map((f) => fontKey(f.css)));

// v1.2.18: colours offered in the note editor — brand palette only, brand colours only.
export const NOTE_TEXT_COLORS = [
  { hex: "#10b981", tr: "Zümrüt", en: "Emerald" }, { hex: "#14b8a6", tr: "Turkuaz", en: "Teal" }, { hex: "#06b6d4", tr: "Camgöbeği", en: "Cyan" },
  { hex: "#84cc16", tr: "Limon", en: "Lime" }, { hex: "#f59e0b", tr: "Kehribar", en: "Amber" }, { hex: "#f97316", tr: "Turuncu", en: "Orange" },
  { hex: "#f43f5e", tr: "Gül kırmızısı", en: "Rose" }, { hex: "#ef4444", tr: "Kırmızı", en: "Red" }, { hex: "#64748b", tr: "Çelik gri", en: "Steel" },
];
export const NOTE_HIGHLIGHTS = [
  { css: "rgba(250, 204, 21, 0.35)", tr: "Sarı", en: "Yellow" }, { css: "rgba(16, 185, 129, 0.3)", tr: "Yeşil", en: "Green" },
  { css: "rgba(6, 182, 212, 0.3)", tr: "Mavi", en: "Blue" }, { css: "rgba(249, 115, 22, 0.32)", tr: "Turuncu", en: "Orange" },
  { css: "rgba(244, 63, 94, 0.3)", tr: "Pembe", en: "Pink" }, { css: "rgba(100, 116, 139, 0.35)", tr: "Gri", en: "Grey" },
];
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)|transparent)$/i;
const ALIGN_RE = /^(left|right|center|justify|start|end)$/i;

/** Only colour / background / alignment survive from a style attribute; everything else (urls, positions …) is dropped. */
function cleanStyle(style: string): string {
  const out: string[] = [];
  for (const part of style.split(";")) {
    const [rawKey, ...rest] = part.split(":");
    const key = (rawKey || "").trim().toLowerCase();
    const value = rest.join(":").trim();
    if ((key === "color" || key === "background-color") && COLOR_RE.test(value)) out.push(`${key}: ${value}`);
    else if (key === "text-align" && ALIGN_RE.test(value)) out.push(`${key}: ${value}`);
    else if (key === "margin-left" && /^\d{1,3}px$/.test(value)) out.push(`${key}: ${value}`);
    else if (key === "width" && /^(\d{1,3}%|\d{2,4}px)$/.test(value)) out.push(`${key}: ${value}`);
    else if (key === "font-family" && FONT_OK.has(fontKey(value))) out.push(`${key}: ${value}`);
  }
  return out.join("; ");
}
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "SVG", "MATH", "TEMPLATE", "FORM", "INPUT", "TEXTAREA", "BUTTON", "SELECT", "VIDEO", "AUDIO"]);

export function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Plain text → simple HTML (line breaks kept). */
export function textToHtml(text: string) {
  return escapeHtml(text || "").replace(/\r?\n/g, "<br>");
}

/** Keeps only harmless formatting tags; every attribute except <font size="1-7"> is removed. Browser only. */
export function sanitizeNoteHtml(html: string): string {
  if (typeof DOMParser === "undefined") return textToHtml(htmlToTextRough(html));
  const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
  const root = doc.body.firstElementChild as HTMLElement | null;
  if (!root) return "";
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (DROP.has(child.tagName)) { child.remove(); continue; }
      walk(child);
      if (!KEEP.has(child.tagName)) { child.replaceWith(...Array.from(child.childNodes)); continue; }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const tag = child.tagName;
        if (name === "style") {
          const clean = cleanStyle(attr.value);
          if (clean) child.setAttribute("style", clean); else child.removeAttribute("style");
          continue;
        }
        const ok = (tag === "FONT" && name === "size" && /^[1-7]$/.test(attr.value))
          || (tag === "FONT" && name === "color" && COLOR_RE.test(attr.value))
          || (name === "align" && ALIGN_RE.test(attr.value))
          || (tag === "UL" && name === "data-check" && attr.value === "1")
          || (tag === "LI" && name === "data-c" && /^[01]$/.test(attr.value))
          || (tag === "A" && name === "href" && /^(https?:|mailto:)/i.test(attr.value.trim()))
          || (tag === "IMG" && name === "src" && NOTE_IMG_RE.test(attr.value.trim()))
          || (tag === "FONT" && name === "face" && FONT_OK.has(fontKey(attr.value)))
          || ((tag === "TD" || tag === "TH") && (name === "colspan" || name === "rowspan") && /^[1-9]$/.test(attr.value));
        if (!ok) child.removeAttribute(attr.name);
      }
      if (child.tagName === "A") { child.setAttribute("rel", "noopener noreferrer"); child.setAttribute("target", "_blank"); }
      if (child.tagName === "IMG" && !child.getAttribute("src")) child.remove();
    }
  };
  walk(root);
  return root.innerHTML;
}

function htmlToTextRough(html: string) {
  // Each block (a new line typed in the editor becomes <div>…</div>) starts on its own line.
  return (html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<li\b[^>]*data-c="1"[^>]*>/gi, "\n☑ ").replace(/<li\b[^>]*data-c="0"[^>]*>/gi, "\n☐ ").replace(/<hr\b[^>]*>/gi, "\n———\n").replace(/<img\b[^>]*>/gi, " ").replace(/<\/t[dh]>/gi, "\t")
    .replace(/<(div|p|li|h1|h2|h3|blockquote|pre|tr)\b[^>]*>/gi, "\n").replace(/<\/(div|p|li|h1|h2|h3|blockquote|pre|tr)>/gi, "").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
}

/** Formatted note → plain text for search / copy / other apps. */
export function htmlToText(html: string): string {
  return htmlToTextRough(html).replace(/\n{3,}/g, "\n\n").replace(/^\n+|\s+$/g, "");
}

/** Turkish-aware case change (i ↔ İ, ı ↔ I). */
export function changeCase(text: string, mode: "upper" | "lower" | "title") {
  if (mode === "upper") return text.toLocaleUpperCase("tr-TR");
  if (mode === "lower") return text.toLocaleLowerCase("tr-TR");
  return text.toLocaleLowerCase("tr-TR").replace(/(^|[\s(«"'-])(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase("tr-TR"));
}
