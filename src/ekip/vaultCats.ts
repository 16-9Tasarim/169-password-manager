// v4.10.5 Şifre kategorileri: kişiye özel filtre etiketleri (vaultCats/{e-posta}).
// Kayıtlar (vault/{id}) DEĞİŞMEZ: şifreli içerik, allowed, sarmalar ve 4.10.x güncelleme kuralları aynen kalır.
// Belge: { cats: string[] (ad listesi, sıralı), map: { [kayıtId]: string[] (kategori adları) }, updatedAt }
export const CAT_MAX = 40, CAT_NAME_MAX = 30, CAT_PER_RECORD = 8, CAT_MAP_MAX = 1000;
export type CatState = { cats: string[]; map: Record<string, string[]> };
export const EMPTY_CATS: CatState = { cats: [], map: {} };
const key = (s: string) => s.toLocaleLowerCase('tr');
/** Boşlukları sadeleştirir, uzunluğu keser; boşsa ''. */
export const cleanCatName = (s: string) => (s || '').replace(/\s+/g, ' ').trim().slice(0, CAT_NAME_MAX);
const dedupe = (xs: string[]) => { const seen = new Set<string>(); const out: string[] = []; for (const x of xs) { const k = key(x); if (!x || seen.has(k)) continue; seen.add(k); out.push(x); } return out; };
/** Firestore'dan gelen (bozuk olabilen) veriyi güvenli duruma getirir. */
export function normalizeCats(raw: any): CatState {
  const cats = dedupe((Array.isArray(raw?.cats) ? raw.cats : []).filter((x: any) => typeof x === 'string').map(cleanCatName)).slice(0, CAT_MAX);
  const known = new Map(cats.map(c => [key(c), c]));
  const map: Record<string, string[]> = {};
  if (raw?.map && typeof raw.map === 'object') for (const [id, v] of Object.entries(raw.map)) {
    if (!Array.isArray(v)) continue;
    const names = dedupe((v as any[]).filter(x => typeof x === 'string').map(x => known.get(key(cleanCatName(x))) || '')).slice(0, CAT_PER_RECORD);
    if (names.length) map[id] = names;
  }
  return { cats, map };
}
export type CatResult = { ok: true; state: CatState } | { ok: false; error: string };
export function addCat(s: CatState, name: string): CatResult {
  const n = cleanCatName(name); if (!n) return { ok: false, error: 'Kategori adı yazın.' };
  if (s.cats.some(c => key(c) === key(n))) return { ok: false, error: 'Bu adla bir kategori zaten var.' };
  if (s.cats.length >= CAT_MAX) return { ok: false, error: `En fazla ${CAT_MAX} kategori açılabilir.` };
  return { ok: true, state: { cats: [...s.cats, n], map: s.map } };
}
export function renameCat(s: CatState, from: string, to: string): CatResult {
  const n = cleanCatName(to); if (!n) return { ok: false, error: 'Kategori adı yazın.' };
  if (!s.cats.includes(from)) return { ok: false, error: 'Kategori bulunamadı.' };
  if (s.cats.some(c => c !== from && key(c) === key(n))) return { ok: false, error: 'Bu adla bir kategori zaten var.' };
  const map: Record<string, string[]> = {}; for (const [id, v] of Object.entries(s.map)) map[id] = v.map(c => c === from ? n : c);
  return { ok: true, state: { cats: s.cats.map(c => c === from ? n : c), map } };
}
export function deleteCat(s: CatState, name: string): CatState {
  const map: Record<string, string[]> = {}; for (const [id, v] of Object.entries(s.map)) { const r = v.filter(c => c !== name); if (r.length) map[id] = r; }
  return { cats: s.cats.filter(c => c !== name), map };
}
/** Bir kaydın kategorilerini yazar; olmayan kategori adı otomatik açılır (üst sınır dahilinde). */
export function setRecordCats(s: CatState, id: string, names: string[]): CatResult {
  let st = s;
  const want = dedupe(names.map(cleanCatName)).slice(0, CAT_PER_RECORD);
  for (const n of want) if (!st.cats.some(c => key(c) === key(n))) { const r = addCat(st, n); if (!r.ok) return r; st = r.state; }
  const canon = want.map(n => st.cats.find(c => key(c) === key(n))!);
  const map = { ...st.map }; if (canon.length) map[id] = canon; else delete map[id];
  return { ok: true, state: { cats: st.cats, map } };
}
/** Var olmayan kayıt kimliklerini düşürür (silinen şifreler). */
export function pruneCats(s: CatState, ids: string[]): CatState {
  const keep = new Set(ids); const map: Record<string, string[]> = {}; for (const [id, v] of Object.entries(s.map)) if (keep.has(id)) map[id] = v;
  return { cats: s.cats, map };
}
export const catsOf = (s: CatState, id: string): string[] => s.map[id] || [];
export const catCount = (s: CatState, name: string) => Object.values(s.map).filter(v => v.includes(name)).length;
/** Süzgeç: cat '' = Tümü. */
export const filterByCat = <T extends { id: string }>(rows: T[], s: CatState, cat: string): T[] => !cat ? rows : rows.filter(r => (s.map[r.id] || []).includes(cat));
/** Firestore'a yazılacak gövde (boyut sınırlarına uyar). */
export function catsPayload(s: CatState) { return { cats: s.cats.slice(0, CAT_MAX), map: Object.fromEntries(Object.entries(s.map).slice(0, CAT_MAP_MAX)) }; }
