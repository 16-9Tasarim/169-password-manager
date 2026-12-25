import { emptyEntry, normalizeEntry, type EntryData, type OpenItem } from "@/client/types";

/** Where a password caught on a site (browser extension) or in another app (phone autofill) belongs. */
export type CaughtAccount = { accountId: string; source: string; locked: boolean; items: OpenItem[] };
/** `into`: v1.2.58, the vault the user picked in the extension's save panel (new records only). */
export type CaughtLogin = { host: string; url?: string; title?: string; user: string; pass: string; account?: string; item?: string; into?: string };
export type CaughtPlan =
  | { kind: "same" }
  | { kind: "update"; accountId: string; item: OpenItem; data: EntryData }
  | { kind: "create"; accountId: string; data: EntryData }
  | { kind: "none" };

/** Android apps are saved as "androidapp://package": never comparable with a web address. */
const APP = "androidapp://";
export function loginHost(raw: string) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (text.toLowerCase().startsWith(APP)) return text.toLowerCase().replace(/\/+$/, "");
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
}

/** The page's own host or a subdomain of the saved one; never the other way round. */
export function hostFits(page: string, saved: string) {
  return Boolean(page && saved) && (page === saved || (!page.startsWith(APP) && !saved.startsWith(APP) && saved.includes(".") && page.endsWith(`.${saved}`)));
}

/** v1.2.58: where a NEW login for this site belongs: the open vault that already keeps this site's records (office site →
 * office vault), otherwise the first personal one. */
export function suggestedVault<T extends CaughtAccount>(open: T[], host: string): T | undefined {
  const keeps = (row: T) => row.items.some((item) => !item.deletedAt && (item.data.kind === "web" || item.data.kind === "app") && hostFits(host, loginHost(item.data.url)));
  return open.find(keeps) || open.find((row) => row.source !== "ekip");
}

/** Looks through every open account (not only the first): the exact host wins over a parent domain. */
export function planCaughtLogin(accounts: CaughtAccount[], caught: CaughtLogin): CaughtPlan {
  const host = loginHost(caught.host || caught.url || "");
  const user = caught.user.trim().toLowerCase();
  if (!host || !caught.pass) return { kind: "none" };
  const open = accounts.filter((row) => !row.locked);
  const app = host.startsWith(APP);
  // An app names no site: the record the user picked for it on the phone counts as its record.
  const chosen = (row: CaughtAccount, item: OpenItem) => app && Boolean(caught.item) && row.accountId === caught.account && item.id === caught.item?.split("#")[0];
  const hits = open.flatMap((row) => row.items
    .filter((item) => !item.deletedAt && (item.data.kind === "web" || item.data.kind === "app") && (hostFits(host, loginHost(item.data.url)) || chosen(row, item)))
    .flatMap((item) => item.data.logins.map((login, index) => ({ row, item, login, index }))))
    .filter((hit) => !user || (hit.login.user || "").trim().toLowerCase() === user)
    .sort((a, b) => Number(loginHost(b.item.data.url) === host) - Number(loginHost(a.item.data.url) === host));
  if (hits.some((hit) => hit.login.pass === caught.pass)) return { kind: "same" };
  // Without a user name several records fit: guessing could overwrite the wrong one.
  if (!user && new Set(hits.map((hit) => hit.item.id)).size > 1) return { kind: "none" };
  const hit = hits[0];
  if (hit) {
    const data = normalizeEntry(hit.item.data);
    data.logins[hit.index].pass = caught.pass;
    return { kind: "update", accountId: hit.row.accountId, item: hit.item, data };
  }
  const home = open.find((row) => row.accountId === caught.into) || suggestedVault(open, host) || open[0];
  if (!home) return { kind: "none" };
  const data = emptyEntry(app ? "app" : "web");
  data.name = caught.title || host;
  data.url = caught.url || (app ? host : `https://${host}`);
  if (data.logins[0]) { data.logins[0].user = caught.user; data.logins[0].pass = caught.pass; }
  return { kind: "create", accountId: home.accountId, data };
}
