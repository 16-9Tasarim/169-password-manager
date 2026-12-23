import type { EntryData } from "@/client/types";
import { sameSite } from "@/client/siteMatch";

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function safeHttpUrl(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function urlMatches(item: EntryData, pageUrl: string) {
  const link = safeHttpUrl(item.url);
  const page = safeHttpUrl(pageUrl);
  if (!link || !page) return false;
  const rule = item.tieWeb || "domain";
  if (rule === "exact") return page.origin === link.origin && page.pathname === link.pathname && page.search === link.search;
  if (rule === "path") {
    const base = link.pathname.replace(/\/$/, "") || "/";
    return page.origin === link.origin && (page.pathname === base || page.pathname.startsWith(base === "/" ? "/" : `${base}/`) || page.pathname.startsWith(base));
  }
  // v1.2.46: «domain» = the same host (www. ignored); «site» = the same registrable site (siteMatch.ts, Public
  // Suffix List), like the phones and the extensions: accounts.google.com ~ google.com, alice.github.io ≠ bob.github.io.
  const a = page.hostname.toLowerCase().replace(/^www\./, "");
  const b = link.hostname.toLowerCase().replace(/^www\./, "");
  if (rule === "domain") return a === b;
  return a === b || sameSite(a, b);
}

export function siteMatchesMask(host: string, masks: string[]) {
  const h = host.toLowerCase();
  return masks.some((raw) => {
    const mask = raw.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
    if (!mask) return false;
    if (mask.startsWith("*.")) {
      const base = mask.slice(2);
      return h === base || h.endsWith(`.${base}`);
    }
    return h === mask || h.endsWith(`.${mask}`);
  });
}

export function appMatches(
  item: EntryData,
  win: { title: string; process: string; bundleId: string; windowId: string },
) {
  if (item.kind !== "app") return false;
  const b = item.appBindings;
  const rule = item.tieApp || "app";
  const proc = win.process.toLowerCase();
  const title = win.title.toLowerCase();
  const bundle = (win.bundleId || "").toLowerCase();
  const exe = (b.winExe || "").toLowerCase().replace(/\.exe$/, "");
  const appHit =
    Boolean(exe && proc.includes(exe)) ||
    Boolean(b.macBundle && bundle === b.macBundle.toLowerCase()) ||
    Boolean(b.linuxBin && (proc === b.linuxBin.toLowerCase() || proc.includes(b.linuxBin.toLowerCase()) || bundle === b.linuxBin.toLowerCase())) ||
    Boolean(b.androidPackage && (bundle === b.androidPackage || proc.includes(b.androidPackage))) ||
    Boolean(b.iosBundle && bundle === b.iosBundle.toLowerCase());
  const titleHit = Boolean(b.winTitle && title.includes(b.winTitle.toLowerCase()));
  if (rule === "window") return Boolean(b.windowId && win.windowId && b.windowId === win.windowId);
  if (rule === "title") return titleHit;
  if (rule === "app") return appHit;
  return appHit && titleHit;
}

export function formIsRisky(pageUrl: string, actionUrl: string, trusted: string[]) {
  const page = safeHttpUrl(pageUrl);
  const action = safeHttpUrl(actionUrl || pageUrl);
  if (!page) return { insecure: false, cross: false };
  const insecure = page.protocol === "http:" || action?.protocol === "http:";
  const cross = Boolean(action && action.hostname !== page.hostname && !siteMatchesMask(action.hostname, trusted));
  return { insecure, cross };
}
