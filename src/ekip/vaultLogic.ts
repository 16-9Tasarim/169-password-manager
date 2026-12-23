// v4.6 Kasa: izin mantığı ve kural aynaları (test edilir).
// vault/{id} {allowed[], wraps{email:sarılıAnahtar}, iv, ct, createdBy, createdAt, updatedBy, updatedAt}
// userKeys/{email} {publicKey, createdAt, updatedAt} (doğrulanmış herkes okur) · userKeys/{email}/private/key {encPriv, recPriv} (yalnız sahibi)
import { ADMIN } from './projectsLogic';
import { vaultAccessGranted, isActiveEmployee } from './leaveLogic';
export const AUTO_LOCK_MS = 0, CLIP_CLEAR_MS = 30 * 1000, CT_MAX = 20000;
export type VaultDoc = { id: string; allowed: string[]; wraps: Record<string, string>; iv: string; ct: string; createdBy: string; createdAt?: any; updatedBy?: string; updatedAt?: any; expiresOn?: string };
export type VaultPeer = { email: string; name?: string; archived?: boolean; leftDate?: string; workType?: string; vaultAccess?: boolean };
/** Eski varsayılan: yalnız oluşturan + yönetici. Yeni kayıtta defaultShareAllowed kullanın. */
export const createAllowed = (creator: string) => creator.toLowerCase() === ADMIN ? [ADMIN] : [creator.toLowerCase(), ADMIN];
/** Kasa-uygun (arşivsiz) e-postalar; yönetici ve oluşturan her zaman. */
export function vaultEligiblePeers(peers: VaultPeer[], me: string): VaultPeer[] {
  const mine = me.toLowerCase();
  const out: VaultPeer[] = [];
  const seen = new Set<string>();
  const push = (p: VaultPeer) => {
    const em = (p.email || '').toLowerCase();
    if (!em || seen.has(em) || !isActiveEmployee(p)) return;
    seen.add(em);
    out.push({ ...p, email: em });
  };
  push({ email: ADMIN, name: 'Yönetici' });
  push({ email: mine });
  for (const p of peers || []) {
    const em = (p.email || '').toLowerCase();
    if (em === ADMIN || em === mine) continue;
    if (vaultAccessGranted(p)) push(p);
  }
  return out.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'tr'));
}
/** Yeni kayıt / paylaşım seçici: tüm uygun kişiler seçili (istenmeyenler işaret kalkar). */
export function defaultShareAllowed(me: string, peers: VaultPeer[]): string[] {
  return vaultEligiblePeers(peers, me).map(p => p.email);
}
/** Kayıt kaydederken: bilinen ve artık kasa-uygun olmayan alıcıları düşür; listede olup çalışanlar arasında görünmeyenler kalır. Yönetici ve kaydeden her zaman. */
export function expiryToInput(v: unknown): string {
  if (v == null || v === '') return '';
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }
  if (typeof v === 'object') {
    const o = v as any;
    let d: Date | null = null;
    if (typeof o.toDate === 'function') { try { d = o.toDate(); } catch { d = null; } }
    else if (typeof o.seconds === 'number') d = new Date(o.seconds * 1000);
    else if (typeof o._seconds === 'number') d = new Date(o._seconds * 1000);
    if (d && !Number.isNaN(d.getTime())) {
      const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
  }
  return '';
}
export function sanitizeShareAllowed(list: string[], me: string, peers: VaultPeer[]): string[] {
  const eligible = new Set(vaultEligiblePeers(peers, me).map(p => (p.email || '').toLowerCase()));
  const known = new Set((peers || []).map(p => (p.email || '').toLowerCase()).filter(Boolean));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [ADMIN, me, ...(list || [])]) {
    const em = (raw || '').toLowerCase();
    if (!em || seen.has(em)) continue;
    if (known.has(em) && !eligible.has(em)) continue;
    seen.add(em);
    out.push(em);
  }
  return out;
}

export const canRead = (d: Pick<VaultDoc, 'allowed'>, me: string, isAdmin: boolean) => isAdmin || d.allowed.includes(me);
export const canUpdate = (d: Pick<VaultDoc, 'allowed'>, me: string, isAdmin: boolean) => isAdmin || d.allowed.includes(me);
/** Erişim listesini yönetici veya kaydı oluşturan değiştirir. */
export const canChangeAccess = (isAdmin: boolean, createdBy?: string, me?: string) => isAdmin || (!!createdBy && !!me && createdBy.toLowerCase() === me.toLowerCase());
/** Eksik sarmalar: izinli olup açık anahtarı olan ama sarması olmayanlar (sonradan kasa kuranlar). */
export const missingWraps = (d: Pick<VaultDoc, 'allowed' | 'wraps'>, pubs: Record<string, string | undefined>) => d.allowed.filter(e => !d.wraps[e] && !!pubs[e]);
/** Erişim değişikliği: eklenenler ve çıkarılanlar. Çıkarma varsa kayıt yeniden anahtarlanmalı. */
export function accessDiff(prev: string[], next: string[]) { const a = new Set(prev), b = new Set(next); return { added: next.filter(x => !a.has(x)), removed: prev.filter(x => !b.has(x)), rekey: prev.some(x => !b.has(x)) }; }
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x)) && b.every(x => a.includes(x));
const KEYS = ['allowed','wraps','iv','ct','createdBy','createdAt','updatedBy','updatedAt','expiresOn'];
const ymdOk = (s: unknown) => s === undefined || s === '' || (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s));
/** firestore.rules vault kurallarının saf aynası. peerOk: her allowed e-postası kasa-uygun mu (varsayılan: hepsi uygun). */
export function vaultWriteAllowed(me: string, isAdmin: boolean, isEmp: boolean, prev: Record<string, any> | null, next: Record<string, any>, now: number, peerOk: (em: string) => boolean = () => true): boolean {
  if (!isAdmin && !isEmp) return false;
  // Kural: şekil ≤100; uygun-alıcı denetimi tavan 24 (rules complexity).
  if (!Array.isArray(next.allowed) || next.allowed.length > 24 || typeof next.ct !== 'string' || next.ct.length > CT_MAX || typeof next.iv !== 'string' || !ymdOk(next.expiresOn)) return false;
  // v4.10.3: güncellemede önceki belgede kalan bilinmeyen alan durabilir; yeni/değişen bilinmeyen alan yok.
  if (prev == null) {
    if (!Object.keys(next).every(k => KEYS.includes(k))) return false;
  } else {
    if (!Object.keys(next).every(k => KEYS.includes(k) || Object.prototype.hasOwnProperty.call(prev, k))) return false;
    for (const k of Object.keys(next)) if (!KEYS.includes(k) && JSON.stringify(next[k]) !== JSON.stringify(prev[k])) return false;
    for (const k of Object.keys(prev)) if (!KEYS.includes(k) && !(k in next)) return false;
  }
  const wk = Object.keys(next.wraps || {}); if (!wk.every(k => next.allowed.includes(k)) || !next.allowed.includes(ADMIN)) return false;
  // v4.10.2: allowed aynıysa mevcut (artık uygun olmayan) alıcı güncellemeyi düşürmez.
  // v4.10.4: liste değişince yalnız YENİ eklenen alıcılar uygun olmalı; çıkarma ve mevcut alıcılar serbest.
  if (prev == null) {
    if (!next.allowed.every((e: string) => peerOk(e))) return false;
  } else if (!sameSet(next.allowed, prev.allowed)) {
    const prevSet = new Set(prev.allowed);
    if (!next.allowed.every((e: string) => prevSet.has(e) || peerOk(e))) return false;
  }
  if (next.updatedBy !== me || next.updatedAt !== now) return false;
  if (prev == null) {
    return next.createdBy === me && next.createdAt === now && next.allowed.includes(me) && (isAdmin || isEmp);
  }
  if (next.createdBy !== prev.createdBy || JSON.stringify(next.createdAt) !== JSON.stringify(prev.createdAt)) return false;
  if (isAdmin) return true;
  if (!prev.allowed.includes(me)) return false;
  if (same(next.allowed, prev.allowed)) {
    const prevW = prev.wraps || {}, nextW = next.wraps || {};
    if (Object.keys(prevW).some(k => k in nextW && nextW[k] !== prevW[k])) return false;
    if (Object.keys(prevW).some(k => !(k in nextW) && next.allowed.includes(k))) return false;
    return true;
  }
  // Erişim değişikliği: yalnız oluşturan; kendini listeden çıkaramaz; yükseltme yok (peerOk); yönetici sarması silinemez.
  if (prev.createdBy !== me || !next.allowed.includes(me)) return false;
  if (prev.wraps && ADMIN in prev.wraps && !(ADMIN in (next.wraps || {}))) return false;
  return true;
}
export const vaultDeleteAllowed = (isAdmin: boolean) => isAdmin;
/** userKeys yazımı: yalnız kendi belgesi. */
export const userKeyWriteAllowed = (me: string, docId: string) => me === docId;

/** Site grup anahtarı: URL origin/host (www yok, küçük harf, yol/sorgu yok). URL yoksa hizmet adı. */
export function siteKey(url?: string, name?: string): string {
  const raw = (url || '').trim();
  if (raw) {
    try {
      const href = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
      const host = new URL(href).hostname.toLowerCase().replace(/^www\./, '');
      if (host) return 'host:' + host;
    } catch { /* geçersiz URL → ada düş */ }
  }
  const n = (name || '').trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');
  return n ? 'name:' + n : 'name:';
}
export function siteLabel(url?: string, name?: string): string {
  const n = (name || '').trim().replace(/\s+\d+$/, '');
  if (n) return n;
  const k = siteKey(url, name);
  if (k.startsWith('host:')) return k.slice(5);
  return 'Diğer';
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** otpauth:// URI veya düz Base32 gizli anahtarını temizler; geçersizse null döner. */
export function parseTotpSecret(raw?: string): Uint8Array<ArrayBuffer> | null {
  let s = (raw || '').trim();
  if (!s) return null;
  if (/^otpauth:\/\//i.test(s)) {
    try { s = new URL(s).searchParams.get('secret') || ''; } catch { return null; }
  }
  const clean = s.toUpperCase().replace(/[\s=-]/g, '');
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) return null;
  const out: number[] = [];
  let bits = 0, val = 0;
  for (let i = 0; i < clean.length; i++) {
    const idx = B32.indexOf(clean[i]);
    if (idx < 0) return null;
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  if (!out.length) return null;
  const buf = new Uint8Array(new ArrayBuffer(out.length));
  buf.set(out);
  return buf;
}

/** RFC 6238 (30 sn, 6 hane, HMAC-SHA1) TOTP kodu üretir. */
export async function generateTotp(rawSecret: string, nowMs = Date.now()): Promise<{ code: string; remaining: number } | null> {
  const keyBytes = parseTotpSecret(rawSecret);
  if (!keyBytes) return null;
  const sec = Math.floor(nowMs / 1000);
  const step = Math.floor(sec / 30);
  const remaining = 30 - (sec % 30);
  const msg = new Uint8Array(new ArrayBuffer(8));
  let t = step;
  for (let i = 7; i >= 0; i--) { msg[i] = t & 0xff; t = Math.floor(t / 256); }
  const C = (globalThis as any).crypto as Crypto;
  const key = await C.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await C.subtle.sign('HMAC', key, msg));
  const off = sig[sig.length - 1] & 0x0f;
  const bin = ((sig[off] & 0x7f) << 24) | ((sig[off + 1] & 0xff) << 16) | ((sig[off + 2] & 0xff) << 8) | (sig[off + 3] & 0xff);
  const code = String(bin % 1000000).padStart(6, '0');
  return { code, remaining };
}
export type SiteGroup<T extends { data?: { url?: string; name?: string } | null }> = { key: string; label: string; items: T[] };
/** Mevcut kayıtları siteye göre grupla (veri modeli değişmez). */
/** Uzantıya giden liste: yalnız çözülen kayıtlar; site grubu tek hesaba indirgemez. */
export function vaultEntriesForExt<T extends { id: string; err?: boolean; data?: { name?: string; url?: string; user?: string; pass?: string } | null }>(rows: T[]) {
  return (rows || []).filter(r => r && r.data && !r.err).map(r => ({
    id: r.id,
    name: r.data!.name || '',
    url: r.data!.url || '',
    user: r.data!.user || '',
    pass: r.data!.pass || '',
  }));
}
export function groupBySite<T extends { data?: { url?: string; name?: string } | null }>(rows: T[]): SiteGroup<T>[] {
  const m = new Map<string, SiteGroup<T>>();
  for (const r of rows) {
    const url = r.data?.url || '', name = r.data?.name || '';
    const key = siteKey(url, name);
    let g = m.get(key);
    if (!g) { g = { key, label: siteLabel(url, name), items: [] }; m.set(key, g); }
    g.items.push(r);
  }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'tr'));
}
