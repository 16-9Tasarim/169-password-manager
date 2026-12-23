// v1.2.7 — who sees office-vault (Ekip Merkezi) records written from 169 PM.
// the owner's decision (20.12.2026): new records are visible to the admin + the two office mails only,
// not to every Ekip member. The admin is always required by Ekip's firestore.rules.
import { EKIP_ADMIN_EMAIL, EKIP_OFFICE_EMAILS } from "@/ekip/config";

const lower = (s: string) => (s || "").trim().toLowerCase();

/** People who can be picked in 169 PM's «Kimler görebilir?» list (admin is fixed, always on). */
export const OFFICE_SHARE_PICKS: readonly string[] = EKIP_OFFICE_EMAILS.map(lower);

/** Final allowed list: admin + writer always, then the picked office mails (deduped, lower-case). */
export function officeAllowed(me: string, picked: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of [EKIP_ADMIN_EMAIL, me, ...picked]) {
    const em = lower(raw);
    if (em && !out.includes(em)) out.push(em);
  }
  return out;
}

/** Default for a new record: admin + writer + both office mails. */
export function defaultOfficeAllowed(me: string): string[] {
  return officeAllowed(me, OFFICE_SHARE_PICKS);
}

/** Serialize/parse the picker selection carried on the draft (never stored in the encrypted payload). */
export function encodeSharePick(list: readonly string[]): string {
  return list.map(lower).filter(Boolean).join(",");
}
export function decodeSharePick(raw: string | undefined): string[] | null {
  if (raw == null) return null;
  return raw.split(",").map(lower).filter(Boolean);
}

export function sameSet(a: readonly string[], b: readonly string[]) {
  const A = new Set(a.map(lower));
  const B = new Set(b.map(lower));
  return A.size === B.size && [...A].every((x) => B.has(x));
}
