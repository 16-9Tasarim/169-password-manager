// v1.2.15: Sticky Password keeps secure memos as RTF, sometimes written out as a long hex string
// («7B005C0072007400660031…» = "{\rtf1…" in UTF-16). Turn that back into the plain text the user typed.

const CP1254: Record<number, string> = { 0xd0: "Ğ", 0xdd: "İ", 0xde: "Ş", 0xf0: "ğ", 0xfd: "ı", 0xfe: "ş", 0x80: "€", 0x96: "–", 0x97: "—", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x85: "…" };

function hexToText(hex: string): string | null {
  if (hex.length < 16 || hex.length % 2 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  let zerosOdd = 0;
  for (let i = 1; i < bytes.length; i += 2) if (bytes[i] === 0) zerosOdd += 1;
  const utf16 = zerosOdd > bytes.length / 4;
  try {
    return new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(bytes);
  } catch {
    return null;
  }
}

/** Minimal RTF → plain text: paragraphs, \'hh (Turkish code page), \uN, and skips font / colour tables. */
export function rtfToText(rtf: string): string {
  let out = "";
  const skipStack: boolean[] = [];
  let skip = false;
  let ucSkip = 0;
  for (let i = 0; i < rtf.length; i += 1) {
    const ch = rtf[i];
    if (ch === "{") { skipStack.push(skip); continue; }
    if (ch === "}") { skip = skipStack.pop() ?? false; continue; }
    if (ch === "\\") {
      const next = rtf[i + 1];
      if (next === "\\" || next === "{" || next === "}") { if (!skip) out += next; i += 1; continue; }
      if (next === "'") {
        const code = parseInt(rtf.slice(i + 2, i + 4), 16);
        i += 3;
        if (ucSkip) { ucSkip -= 1; continue; }
        if (!skip && Number.isFinite(code)) out += CP1254[code] || String.fromCharCode(code);
        continue;
      }
      if (next === "*") { skip = true; i += 1; continue; }
      const m = /^([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i + 1));
      if (!m) { i += 1; continue; }
      i += m[0].length;
      const word = m[1];
      if (["fonttbl", "colortbl", "stylesheet", "info", "pict", "generator", "themedata", "listtable", "listoverridetable"].includes(word)) skip = true;
      else if (!skip && (word === "par" || word === "line")) out += "\n";
      else if (!skip && word === "tab") out += "\t";
      else if (!skip && word === "u" && m[2]) { let n = Number(m[2]); if (n < 0) n += 65536; out += String.fromCharCode(n); ucSkip = 1; }
      continue;
    }
    if (ch === "\r" || ch === "\n") continue;
    if (ucSkip) { ucSkip -= 1; continue; }
    if (!skip) out += ch;
  }
  return out.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Returns readable text for a memo body; leaves normal text untouched. */
export function readableNote(body: string): string {
  const raw = (body || "").trim();
  if (!raw) return body || "";
  let text: string | null = raw;
  if (/^[0-9a-f\s]+$/i.test(raw) && raw.replace(/\s/g, "").length >= 16) text = hexToText(raw.replace(/\s/g, ""));
  if (text && /^\{\\rtf/i.test(text.replace(/^﻿/, ""))) return rtfToText(text.replace(/^﻿/, ""));
  return text === raw ? body : text || body;
}
