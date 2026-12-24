// v1.2.18: «Cihazlar ve Güvenlik Günlüğü» — which devices use the account, and a 14-day event log.
// Only device kind / name / browser / OS / connection type and the time are recorded — never a password or record.

export type DeviceKind = "desktop" | "web" | "pwa" | "extension" | "mobile";
export type DeviceInfo = { kind: DeviceKind; name: string; browser: string; os: string; conn: string; public: boolean };
export type DeviceRow = DeviceInfo & { id: string; firstSeen: string; lastSeen: string; revoked: boolean; revokedAt?: string };
export type SecurityEvent = { id: string; type: string; device: string; deviceId: string; detail: string; at: string };

export const LOG_DAYS = 14;
const ID_KEY = "pm169.deviceId";
const PUBLIC_KEY = "pm169.publicMode";

function randomId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** «Bu benim bilgisayarım değil» — nothing is remembered; the id lives only in this tab. */
export function isPublicMode(): boolean {
  try { return window.sessionStorage.getItem(PUBLIC_KEY) === "1"; } catch { return false; }
}
export const PUBLIC_DIRTY_KEY = "pm169.publicDirty";
export function setPublicMode(on: boolean) {
  try {
    // The marker survives closing the tab: the next visit wipes whatever the shared session left behind.
    if (on) window.localStorage.setItem(PUBLIC_DIRTY_KEY, "1");
    else window.localStorage.removeItem(PUBLIC_DIRTY_KEY);
    if (on) window.sessionStorage.setItem(PUBLIC_KEY, "1");
    else window.sessionStorage.removeItem(PUBLIC_KEY);
  } catch { /* storage unavailable */ }
}

export function deviceId(): string {
  try {
    const store = isPublicMode() ? window.sessionStorage : window.localStorage;
    let id = store.getItem(ID_KEY);
    if (!id || !/^[a-z0-9-]{8,64}$/.test(id)) {
      id = `d-${randomId()}`;
      store.setItem(ID_KEY, id);
    }
    return id;
  } catch {
    return `d-${randomId()}`;
  }
}

export function parseUserAgent(ua: string): { browser: string; os: string } {
  const s = ua || "";
  const os = /Windows NT/i.test(s) ? "Windows" : /Android/i.test(s) ? "Android" : /iPhone|iPad|iPod/i.test(s) ? "iOS" : /Mac OS X|Macintosh/i.test(s) ? "macOS" : /Linux/i.test(s) ? "Linux" : "";
  const browser = /Electron\//i.test(s) ? "169 PM" : /Edg\//i.test(s) ? "Edge" : /OPR\/|Opera/i.test(s) ? "Opera" : /Vivaldi/i.test(s) ? "Vivaldi"
    : /SamsungBrowser/i.test(s) ? "Samsung Internet" : /Firefox\//i.test(s) ? "Firefox" : /Chrome\//i.test(s) ? "Chrome" : /Safari\//i.test(s) ? "Safari" : "";
  return { browser, os };
}

export function describeDevice(): DeviceInfo {
  const nav = typeof navigator !== "undefined" ? navigator : ({} as Navigator);
  const { browser, os } = parseUserAgent(nav.userAgent || "");
  const desktop = typeof window !== "undefined" && Boolean((window as unknown as { desktopBridge?: unknown }).desktopBridge);
  const standalone = typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (nav as Navigator & { standalone?: boolean }).standalone === true);
  const mobileOs = os === "Android" || os === "iOS";
  const kind: DeviceKind = desktop ? "desktop" : standalone ? (mobileOs ? "mobile" : "pwa") : "web";
  const conn = (nav as Navigator & { connection?: { type?: string; effectiveType?: string } }).connection;
  const connType = conn?.type === "wifi" ? "wifi" : conn?.type === "cellular" ? "mobil" : conn?.type === "ethernet" ? "kablo" : "";
  const name = desktop ? `${os || "Windows"} uygulaması` : `${os || "Bilinmeyen"} · ${browser || "Tarayıcı"}`;
  return { kind, name: name.slice(0, 80), browser, os, conn: connType, public: isPublicMode() };
}

/** Readable Turkish / English labels for the event log. */
export function eventLabel(type: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    unlock: ["Kasa açıldı", "Vault unlocked"],
    new_device: ["Yeni cihazdan ilk giriş", "First sign-in from a new device"],
    master_reset: ["Ana şifre e-posta ile sıfırlandı", "Master password reset by e-mail"],
    reset_cancelled: ["E-postayla sıfırlama isteği iptal edildi", "E-mail reset request cancelled"],
    master_reset_undone: ["E-postayla sıfırlama geri alındı (eski ana şifre)", "E-mail reset undone (old master password)"],
    master_changed: ["Ana şifre değiştirildi", "Master password changed"],
    recovery_renewed: ["Yeni kurtarma kodu oluşturuldu", "New recovery code created"],
    two_step_on: ["İki adımlı doğrulama açıldı", "Two-step sign-in turned on"],
    two_step_off: ["İki adımlı doğrulama kapatıldı", "Two-step sign-in turned off"],
    lock: ["Kasa kilitlendi", "Vault locked"],
    export: ["Dışa aktarma yapıldı", "Export made"],
    secret_key_shown: ["Gizli Anahtar görüntülendi", "Secret Key viewed"],
    device_revoked: ["Bir cihazın oturumu kapatıldı", "A device was signed out"],
    session_expired: ["Ortak bilgisayar oturumu kapandı", "Shared-computer session closed"],
    invite_used: ["Davet kodu kullanıldı", "Invite code used"],
    extension_paired: ["Tarayıcı eklentisi eşleşti", "Browser extension paired"],
  };
  const row = map[type];
  return row ? (en ? row[1] : row[0]) : type;
}

/** Events older than two weeks are not shown (and are deleted when the log is read). */
export function withinLog(at: string, now = Date.now()): boolean {
  const t = Date.parse(at);
  return Number.isFinite(t) && now - t <= LOG_DAYS * 86_400_000;
}

/** v1.2.52: e-mail resets this device has not shown yet. Its own reset is not news. */
export function newMasterResets<T extends { id: string; deviceId: string; at: string }>(rows: T[], me: string, seen: readonly string[], now = Date.now()): T[] {
  return rows.filter((r) => r.deviceId !== me && !seen.includes(r.id) && withinLog(r.at, now)).sort((a, b) => b.at.localeCompare(a.at));
}

/** A device unseen for two weeks is marked «eski». */
export function isStale(lastSeen: string, now = Date.now()): boolean {
  const t = Date.parse(lastSeen);
  return !Number.isFinite(t) || now - t > LOG_DAYS * 86_400_000;
}

export function deviceIcon(kind: DeviceKind): "laptop" | "phone" | "globe" | "puzzle" {
  return kind === "desktop" ? "laptop" : kind === "mobile" || kind === "pwa" ? "phone" : kind === "extension" ? "puzzle" : "globe";
}
