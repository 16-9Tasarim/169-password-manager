// Kasa kilidi açma: otomatik deneme (debounce) sayaç/spam kuralları. PBKDF2 ağır; UI debounce ile çağırır.
import { PW_MIN } from './vaultCrypto';

export const VAULT_UNLOCK_DEBOUNCE_MS = 600;

/** Debounce sonrası denenecek kadar uzun mu (kısa yazımda PBKDF2 yok). */
export function vaultUnlockDebounceReady(pw: string): boolean {
  return (pw || '').length >= PW_MIN;
}

export type VaultFailSource = 'auto' | 'explicit';

/**
 * Hata sayacı: Aç/Enter her zaman sayar.
 * Otomatik (debounce): aynı değere ikinci kez saymaz; yeni distinct değerde bir kez sayar.
 * Ara yazım (debounce iptali) sayılmaz — çağıran debounce bitmeden go() çağırmaz.
 */
export function vaultUnlockFailCount(opts: {
  source: VaultFailSource;
  pw: string;
  lastCounted: string | null;
}): { count: boolean; nextLastCounted: string | null } {
  const pw = opts.pw || '';
  if (opts.source === 'explicit') return { count: true, nextLastCounted: pw };
  if (!pw) return { count: false, nextLastCounted: opts.lastCounted };
  if (opts.lastCounted === pw) return { count: false, nextLastCounted: opts.lastCounted };
  return { count: true, nextLastCounted: pw };
}

/** Aynı şifre için tekrar otomatik deneme yok (debounce yeniden ateşlense bile). */
export function vaultUnlockShouldAutoTry(pw: string, lastTried: string | null): boolean {
  return vaultUnlockDebounceReady(pw) && pw !== lastTried;
}
