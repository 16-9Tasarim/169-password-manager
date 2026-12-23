// v1.2.17: one-time invite codes. An admin creates «169-K7QM4-X2PHW»; the new user types it on the first screen,
// signs in with Google and is added to the allowlist for good. Only the SHA-256 of the code is stored in Firestore.

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I — easy to read out over the phone
const PENDING = "pm169.pendingInvite";

export function generateInviteCode(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `169-${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** «169-k7qm4 x2phw» → «K7QM4X2PHW» (prefix, spaces, dashes and case do not matter). */
export function normalizeInviteCode(raw: string): string {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = s.startsWith("169") && s.length === 13 ? s.slice(3) : s;
  return body;
}

export function looksLikeInviteCode(raw: string) {
  const body = normalizeInviteCode(raw);
  return body.length === 10 && [...body].every((c) => ALPHABET.includes(c));
}

export async function inviteId(raw: string): Promise<string> {
  const data = new TextEncoder().encode(`pm169-invite:${normalizeInviteCode(raw)}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The code typed on the first screen waits here until the Google sign-in finishes. */
export function setPendingInvite(code: string) {
  try {
    if (code && looksLikeInviteCode(code)) window.localStorage.setItem(PENDING, normalizeInviteCode(code));
    else window.localStorage.removeItem(PENDING);
  } catch { /* storage blocked */ }
}

export function pendingInvite(): string {
  try { return window.localStorage.getItem(PENDING) || ""; } catch { return ""; }
}

export function clearPendingInvite() {
  try { window.localStorage.removeItem(PENDING); } catch { /* storage blocked */ }
}

// v1.2.45: «no invite code — apply for the beta». Name, e-mail and a short note go to accessRequests/{email}; on
// approval the admin sends a fresh one-time invite code to that address (works with any provider).
export type AccessRequestDraft = { name: string; note: string };

export function cleanAccessRequest(draft: Partial<AccessRequestDraft>): AccessRequestDraft {
  const one = (s: unknown, n: number) => String(s || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  return { name: one(draft.name, 60), note: one(draft.note, 300) };
}
/** Ready-to-send message for the person being invited. */
export function inviteMessage(code: string, en: boolean) {
  return en
    ? `You are invited to 169 Password Manager.\n1. Open https://pm.example.com (or install the setup file I sent).\n2. On the first screen choose «I have an invite code».\n3. Type this code: ${code}\n4. Choose «Sign up with e-mail» (any address: Gmail, iCloud, Outlook, Yahoo…) or «Continue with Google», and create your own master password. With e-mail, click the link we send you (check spam too).\nThe code works once, for 7 days. Your vault is yours alone — nobody else (me included) can open it.`
    : `169 Password Manager'a davetlisin.\n1. https://pm.example.com adresini aç (ya da gönderdiğim kurulum dosyasıyla kur).\n2. İlk ekranda «Davet kodum var»ı seç.\n3. Bu kodu yaz: ${code}\n4. «E-postayla kayıt ol»u (her adres olur: Gmail, iCloud, Outlook, Yahoo…) ya da «Google ile devam et»i seç ve kendi ana kasa şifreni oluştur. E-postayla kayıtta gelen bağlantıya tıkla (Gereksiz klasörüne de bak).\nKod bir kez ve 7 gün geçerli. Kasan yalnızca senin; ben dahil kimse açamaz.`;
}
