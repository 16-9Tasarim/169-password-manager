// v1.2.32: Ekip Merkezi employees and office records (the owner's decisions, 22.12.2026):
// - every active Ekip employee with vault access may open a personal 169 vault with their own e-mail;
// - office records (Ekip Merkezi) are kept only by the admin and the office accounts: an employee cannot save one
//   into their personal vault, and a copy found there is deleted permanently (on the employee's own device, where
//   the personal vault is open: the server never sees personal records);
// - when an employee leaves Ekip Merkezi, the office link on their devices drops; the personal vault stays.
// Office records are recognised by «site + user name». Only SHA-256 fingerprints are kept on the device (never the
// records), so a copy is still recognised after the Ekip link is gone.
import { siteKey } from "@/ekip/vaultLogic";
import { EKIP_ADMIN_EMAIL, EKIP_OFFICE_EMAILS } from "@/ekip/config";
import { ALLOWLIST_ADMINS } from "@/lib/vaultFirebase";
import type { EntryData } from "./types";

const FP_KEY = "pm169.officeFp";
const FP_MAX = 6000;

/** Accounts that may keep office records: the Ekip admin, the office accounts and the 169 admins. */
export function mayKeepOfficeRecords(email: string) {
  const e = email.trim().toLowerCase();
  if (!e) return true;
  return e === EKIP_ADMIN_EMAIL || (EKIP_OFFICE_EMAILS as readonly string[]).includes(e) || (ALLOWLIST_ADMINS as readonly string[]).includes(e);
}

/** Mirror of Ekip Merkezi's rule: archived / left = no; remote (uzaktan) only with vaultAccess === true; intern (stajyer) unless false. */
export function ekipEmployeeHasVault(emp: { email?: string; archived?: boolean; leftDate?: string; workType?: string; vaultAccess?: boolean }) {
  if (!emp.email || emp.archived || emp.leftDate) return false;
  if (emp.vaultAccess === true) return true;
  if (emp.vaultAccess === false) return false;
  return emp.workType !== "uzaktan";
}

function pairOf(data: EntryData, login: { user?: string }): string | null {
  const site = siteKey(data.url || "", data.name || "");
  if (site === "name:") return null;
  const user = String(login.user || "").trim().toLowerCase();
  return user.length < 3 ? null : `${site}|${user}`;
}

function loginPairs(data: EntryData): string[] {
  return (data.logins || []).map((login) => pairOf(data, login)).filter((x): x is string => Boolean(x));
}

/** Per login: true when that login is an office login (same site + same user name). */
export async function officeLoginFlags(data: EntryData, fp: Set<string>): Promise<boolean[]> {
  const out: boolean[] = [];
  for (const login of data.logins || []) {
    const pair = fp.size ? pairOf(data, login) : null;
    out.push(Boolean(pair && fp.has(await sha(pair))));
  }
  return out;
}

/**
 * v1.2.33: what to do with a personal record that holds office logins. Only the office logins go; the employee's own
 * logins, notes and fields stay. The whole record is removed only when every filled-in login is an office login.
 */
export async function planOfficeCleanup(data: EntryData, fp: Set<string>): Promise<"keep" | "delete" | { strip: EntryData }> {
  const flags = await officeLoginFlags(data, fp);
  if (!flags.some(Boolean)) return "keep";
  const logins = data.logins || [];
  // Any content counts as the employee's own (a login holding only a TOTP secret or a description is kept too).
  const filled = (l: { user?: string; pass?: string; totp?: string; description?: string }) =>
    [l.user, l.pass, l.totp, l.description].some((v) => String(v || "").trim());
  const ownLeft = logins.some((l, i) => !flags[i] && filled(l));
  if (!ownLeft) return "delete";
  return { strip: { ...data, logins: logins.filter((l, i) => !flags[i] && filled(l)) } };
}

async function sha(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pm169-office-fp-v1:${text}`));
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function officeFingerprints(entries: EntryData[]): Promise<string[]> {
  const set = new Set<string>();
  for (const data of entries) for (const pair of loginPairs(data)) set.add(await sha(pair));
  return [...set];
}

export function readOfficeFp(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FP_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/** v1.2.33: the office fingerprints are REPLACED by the current Ekip list each time Ekip loads, so a login removed
 *  from Ekip (e.g. handed over to the employee) is no longer treated as an office login. After leaving Ekip the last
 *  list stays on the device. An empty list never overwrites (a failed / empty read must not wipe the guard). */
export function rememberOfficeFp(hashes: string[]) {
  if (!hashes.length) return;
  try { localStorage.setItem(FP_KEY, JSON.stringify([...new Set(hashes)].slice(0, FP_MAX))); } catch { /* storage full / off */ }
}

/** True when the record carries a login that belongs to the office (same site + same user name). */
export async function isOfficeCopy(data: EntryData, fp: Set<string>) {
  if (!fp.size) return false;
  for (const pair of loginPairs(data)) if (fp.has(await sha(pair))) return true;
  return false;
}
