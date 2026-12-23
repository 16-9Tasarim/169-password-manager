export type BookmarkRecord = {
  name: string;
  url: string;
  folder?: string;
};

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function parseNetscapeBookmarksHtml(html: string): BookmarkRecord[] {
  const out: BookmarkRecord[] = [];
  const seen = new Set<string>();
  const folderStack: string[] = [];
  const tokenRe = /<\/?DL\b[^>]*>|<H3\b[^>]*>([\s\S]*?)<\/H3>|<A\b([^>]*)>([\s\S]*?)<\/A>/gi;
  let pendingFolder: string | null = null;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(html)) !== null) {
    const token = match[0];
    if (/^<H3/i.test(token)) {
      pendingFolder = decodeHtml(match[1].replace(/<[^>]+>/g, "")).trim();
    } else if (/^<DL/i.test(token)) {
      if (pendingFolder !== null) {
        folderStack.push(pendingFolder);
        pendingFolder = null;
      } else {
        folderStack.push("");
      }
    } else if (/^<\/DL/i.test(token)) {
      folderStack.pop();
    } else if (/^<A/i.test(token)) {
      const attrs = match[2] || "";
      const hrefMatch = attrs.match(/HREF\s*=\s*"([^"]+)"|HREF\s*=\s*'([^']+)'/i);
      const url = decodeHtml((hrefMatch?.[1] || hrefMatch?.[2] || "").trim());
      if (!/^https?:\/\//i.test(url)) continue;
      const key = url.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const name = decodeHtml((match[3] || "").replace(/<[^>]+>/g, "")).trim() || url;
      const folder = folderStack.filter(Boolean).join(" / ");
      out.push({ name: name.slice(0, 140), url, folder });
    }
  }
  return out;
}

export function generateNetscapeBookmarksHtml(bookmarks: readonly BookmarkRecord[], title = "169 Password Manager Bookmarks"): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const byFolder = new Map<string, BookmarkRecord[]>();
  for (const bm of bookmarks) {
    const url = String(bm.url || "").trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const folder = String(bm.folder || "").trim();
    const list = byFolder.get(folder) || [];
    list.push({ name: String(bm.name || url).trim(), url, folder });
    byFolder.set(folder, list);
  }

  const lines: string[] = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    "<!-- This is an automatically generated file by 169 Password Manager. -->",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    `<TITLE>${escapeHtml(title)}</TITLE>`,
    `<H1>${escapeHtml(title)}</H1>`,
    "<DL><p>",
    `    <DT><H3 ADD_DATE="${nowSec}" LAST_MODIFIED="${nowSec}">169 Password Manager</H3>`,
    "    <DL><p>",
  ];

  const rootItems = byFolder.get("") || [];
  for (const bm of rootItems) {
    lines.push(`        <DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${nowSec}">${escapeHtml(bm.name)}</A>`);
  }

  for (const [folder, items] of byFolder.entries()) {
    if (!folder) continue;
    lines.push(`        <DT><H3 ADD_DATE="${nowSec}" LAST_MODIFIED="${nowSec}">${escapeHtml(folder)}</H3>`);
    lines.push("        <DL><p>");
    for (const bm of items) {
      lines.push(`            <DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${nowSec}">${escapeHtml(bm.name)}</A>`);
    }
    lines.push("        </DL><p>");
  }

  lines.push("    </DL><p>");
  lines.push("</DL><p>");
  return lines.join("\n") + "\n";
}
