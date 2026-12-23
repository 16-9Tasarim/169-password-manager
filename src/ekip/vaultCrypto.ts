// v4.6 Şifreler kasası: uçtan uca şifreleme (yalnız WebCrypto). Sunucu düz metni hiç görmez.
// Kullanıcı anahtarı: RSA-OAEP 3072 / SHA-256. Özel anahtar, kasa şifresinden PBKDF2-SHA256 (600.000 tur, rastgele tuz) ile türetilen AES-GCM anahtarıyla şifreli. Eski sarmalar kendi `iter` değeriyle açılır.
// Kayıt: rastgele AES-GCM 256 anahtarla şifreli; bu anahtar her izinli kullanıcının açık anahtarıyla ayrı ayrı sarılır (wraps).
export const PBKDF2_ITER = 600000;
export const PW_MIN = 6;
export const PW_MSG = 'Kasa şifresi en az 6 karakter olmalı ve harf ile rakam içermeli.';
const C: Crypto = (globalThis as any).crypto;
const enc = new TextEncoder(), dec = new TextDecoder();
type U8 = Uint8Array<ArrayBuffer>;
const te = (x: string): U8 => { const a = enc.encode(x); const u = new Uint8Array(new ArrayBuffer(a.length)); u.set(a); return u; };
export const b64 = (b: ArrayBuffer | Uint8Array) => { const u = b instanceof Uint8Array ? b : new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
export const unb64 = (s: string) => { const r = atob(s); const u: U8 = new Uint8Array(new ArrayBuffer(r.length)); for (let i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; };
export const rand = (n: number): U8 => C.getRandomValues(new Uint8Array(new ArrayBuffer(n)));
export type Sealed = { salt: string; iv: string; ct: string; iter: number };
export type EntryData = { name: string; url: string; user: string; pass: string; note: string; totp?: string };
async function pwKey(pw: string, salt: U8, iter: number) {
  const base = await C.subtle.importKey('raw', te(pw), 'PBKDF2', false, ['deriveKey']);
  return C.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealWithPassword(data: U8, pw: string, iter = PBKDF2_ITER): Promise<Sealed> {
  const salt = rand(16), iv = rand(12); const k = await pwKey(pw, salt, iter);
  return { salt: b64(salt), iv: b64(iv), ct: b64(await C.subtle.encrypt({ name: 'AES-GCM', iv }, k, data)), iter };
}
export async function openWithPassword(s: Sealed, pw: string): Promise<U8> {
  const k = await pwKey(pw, unb64(s.salt), s.iter || 310000); return new Uint8Array(await C.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, k, unb64(s.ct)));
}
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;
/** Kurtarma kodu: 25 karakter (5'li gruplar), karışan harfler yok. */
export function recoveryCode(): string { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const r = rand(25); let s = ''; for (let i = 0; i < 25; i++) { s += A[r[i] % A.length]; if (i % 5 === 4 && i < 24) s += '-'; } return s; }
export const normCode = (s: string) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{5})(?=.)/g, '$1-');
export type KeySetup = { publicKey: string; encPriv: Sealed; recPriv: Sealed; code: string };
/** Kasa kurulumu: anahtar çifti + şifreyle ve kurtarma koduyla şifreli iki özel anahtar kopyası. */
export async function setupKeys(pw: string, iter = PBKDF2_ITER): Promise<KeySetup> {
  const kp = await C.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['wrapKey', 'unwrapKey']);
  const pub = b64(await C.subtle.exportKey('spki', kp.publicKey)); const priv: U8 = new Uint8Array(await C.subtle.exportKey('pkcs8', kp.privateKey));
  const code = recoveryCode(); const r = { publicKey: pub, encPriv: await sealWithPassword(priv, pw, iter), recPriv: await sealWithPassword(priv, normCode(code), iter), code };
  priv.fill(0); return r;
}
export async function importPriv(pkcs8: U8) { const k = await C.subtle.importKey('pkcs8', pkcs8, RSA, false, ['unwrapKey']); pkcs8.fill(0); return k; }
export const importPub = (spki: string) => C.subtle.importKey('spki', unb64(spki), RSA, false, ['wrapKey']);
/** Şifreyle (ya da kurtarma koduyla) özel anahtarı aç; yanlışsa hata fırlatır. */
export async function unlock(sealed: Sealed, secret: string) { return importPriv(await openWithPassword(sealed, secret)); }
/** Açarken PKCS8 kopyasını da döner (cihaz sarması için; kopyayı sarmadan sonra sıfırlayın). */
export async function unlockWithPkcs8(sealed: Sealed, secret: string): Promise<{ key: CryptoKey; pkcs8: U8 }> {
  const pkcs8 = await openWithPassword(sealed, secret); const copy: U8 = new Uint8Array(new ArrayBuffer(pkcs8.length)); copy.set(pkcs8);
  return { key: await importPriv(pkcs8), pkcs8: copy };
}
export const newDeviceKey = () => C.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
export async function wrapPkcs8ForDevice(pkcs8: U8, deviceKey: CryptoKey): Promise<Sealed> {
  const salt = rand(16), iv = rand(12);
  const ct = await C.subtle.encrypt({ name: 'AES-GCM', iv }, deviceKey, pkcs8);
  return { salt: b64(salt), iv: b64(iv), ct: b64(ct), iter: 1 };
}
export async function unwrapPkcs8FromDevice(s: Sealed, deviceKey: CryptoKey): Promise<U8> {
  return new Uint8Array(await C.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, deviceKey, unb64(s.ct)));
}
/** Kurtarma koduyla açıp yeni şifreyle yeniden mühürle. */
export async function resealWithNewPassword(rec: Sealed, code: string, newPw: string, iter = PBKDF2_ITER) { const p = await openWithPassword(rec, normCode(code)); const s = await sealWithPassword(p, newPw, iter); p.fill(0); return s; }
export async function changePassword(encPriv: Sealed, oldPw: string, newPw: string, iter = PBKDF2_ITER) { const p = await openWithPassword(encPriv, oldPw); const s = await sealWithPassword(p, newPw, iter); p.fill(0); return s; }
export const newEntryKey = () => C.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
export async function wrapFor(entryKey: CryptoKey, pubSpki: string) { return b64(await C.subtle.wrapKey('raw', entryKey, await importPub(pubSpki), RSA)); }
export async function unwrapEntryKey(wrapped: string, priv: CryptoKey) { return C.subtle.unwrapKey('raw', unb64(wrapped), priv, RSA, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']); }
export async function encryptEntry(d: EntryData, k: CryptoKey) { const iv = rand(12); return { iv: b64(iv), ct: b64(await C.subtle.encrypt({ name: 'AES-GCM', iv }, k, te(JSON.stringify(d)))) }; }
export async function decryptEntry(e: { iv: string; ct: string }, k: CryptoKey): Promise<EntryData> { return JSON.parse(dec.decode(await C.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv) }, k, unb64(e.ct)))); }
/** Tam şifreleme: yeni anahtar, şifreli içerik ve verilen açık anahtarlar için sarmalar (açık anahtarı olmayanlar atlanır). */
export async function sealEntry(d: EntryData, pubs: Record<string, string | undefined>) {
  const k = await newEntryKey(); const e = await encryptEntry(d, k); const wraps: Record<string, string> = {};
  for (const [em, p] of Object.entries(pubs)) if (p) wraps[em] = await wrapFor(k, p);
  return { ...e, wraps, key: k };
}
export const pwStrength = (pw: string) => { let s = 0; if (pw.length >= PW_MIN) s++; if (pw.length >= 10) s++; if (/[a-zçğıöşü]/.test(pw) && /[A-ZÇĞİÖŞÜ]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^\w\sçğıöşüÇĞİÖŞÜ]/.test(pw)) s++; return s; };
export const pwOk = (pw: string) => pw.length >= PW_MIN && /[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(pw) && /\d/.test(pw);
