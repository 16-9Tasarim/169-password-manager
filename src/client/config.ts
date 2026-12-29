export type UpdateManifest = {
  version: string;
  webBuildId: string;
  releaseDate: string;
  notesTr: string;
  notesEn: string;
  windowsX64?: { url: string; sha256: string; size: number };
  desktopUpdate?: boolean;
  currentVersion?: string;
};

declare global {
  interface Window {
    __PM169_CONFIG__?: { apiBase?: string };
    pm169Desktop?: {
      onLock: (cb: () => void) => void;
      onLockFromTray?: (cb: () => void) => void;
      onFocusUnlock?: (cb: () => void) => void;
      onAutotype: (cb: () => void) => void;
      onPalette?: (cb: (mode: "search" | "fill") => void) => void;
      paletteTarget?: () => Promise<{ title: string; process: string } | null>;
      paletteDone?: () => Promise<boolean>;
      paletteFill?: (payload: { username: string; password: string; fields?: string[]; submit?: boolean }) => Promise<{ ok: boolean; error?: string }>;
      setLockedScreen?: (kind: "unlock" | "signin") => Promise<boolean>;
      setVaultState?: (state: { unlocked: boolean; accountCount: number; lang?: string; clipboardSeconds?: number; vaults?: { id: string; label: string; kind: string; locked: boolean }[] }) => Promise<boolean>;
      onBridgeSaveNote?: (cb: (payload: { title: string; text: string; url?: string; account?: string }) => void) => void;
      syncBridgeEntries?: (entries: { id: string; name: string; url: string; user: string; pass: string; totp: string }[]) => Promise<boolean>;
      onBridgeSaveCredential?: (cb: (payload: { origin: string; url: string; title: string; username: string; password: string; account?: string }) => void) => void;
      clearClipboardIfMatch?: (expected: string) => Promise<boolean>;
      activeWindow: () => Promise<{ title: string; process: string; bundleId: string; windowId: string }>;
      autotype: (payload: { username: string; password: string }) => Promise<{ ok: boolean; error?: string }>;
      platform: string;
      setStartup?: (enabled: boolean) => Promise<void>;
    };
    desktopBridge?: {
      platform?: string;
      detectBrowsers: () => Promise<{ id: string; name: string; installed: boolean; path: string }[]>;
      installExtension: (browserId: string) => Promise<{ ok: boolean; path: string; browserId: string; extensionsUrl: string; error?: string }>;
      onSleep?: (cb: () => void) => void;
      onLockFromTray?: (cb: () => void) => void;
      onFocusUnlock?: (cb: () => void) => void;
      setLockedScreen?: (kind: "unlock" | "signin") => Promise<boolean>;
      setVaultState?: (state: { unlocked: boolean; accountCount: number; lang?: string; clipboardSeconds?: number; vaults?: { id: string; label: string; kind: string; locked: boolean }[] }) => Promise<boolean>;
      onBridgeSaveNote?: (cb: (payload: { title: string; text: string; url?: string; account?: string }) => void) => void;
      syncBridgeEntries?: (entries: { id: string; name: string; url: string; user: string; pass: string; totp: string }[]) => Promise<boolean>;
      onBridgeSaveCredential?: (cb: (payload: { origin: string; url: string; title: string; username: string; password: string; account?: string }) => void) => void;
      clearClipboardIfMatch?: (expected: string) => Promise<boolean>;
      setAppUrl?: (url: string) => Promise<string>;
      getAppUrl?: () => Promise<string>;
      setStartup?: (enabled: boolean) => Promise<boolean>;
      notify?: (payload: { title: string; body: string; tag?: string }) => Promise<boolean>;
      detectBookmarkBrowsers?: () => Promise<{ id: string; name: string; kind: string; available: boolean; canDirectExport: boolean }[]>;
      readSavedWifi?: () => Promise<{ ok: boolean; error?: string; networks: { ssid: string; password: string; security: string }[]; skipped: { ssid: string; reason: string }[] }>;
  importBrowserBookmarks?: (browserId: string) => Promise<{ ok: boolean; browser?: string; error?: string; items: { name: string; url: string; folder?: string }[] }>;
      exportBrowserBookmarks?: (browserId: string, bookmarks: { name: string; url: string; folder?: string }[]) => Promise<{ ok: boolean; browser?: string; error?: string; added: number; backupPath?: string }>;
      setShortcuts?: (map: { globalQuickFill: string; globalOpenApp: string; globalLockAll: string }) => Promise<{ ok: boolean; failed: string[] }>;
      bioStatus?: () => Promise<{ available: boolean; enrolled: boolean; platform: string }>;
      bioEnable?: (email: string, secret: string) => Promise<boolean>;
      bioUnlock?: (email: string, reason: string) => Promise<string>;
      bioClear?: (email: string) => Promise<boolean>;
      bioStoreSave?: (email: string, secret: string) => Promise<boolean>;
      bioStoreRead?: (email: string) => Promise<string | null>;
      startGoogleSignIn?: () => Promise<{ idToken: string; accessToken: string }>;
      cancelGoogleSignIn?: () => Promise<boolean>;
      startEkipGoogleSignIn?: () => Promise<{ idToken: string; accessToken: string }>;
      cancelEkipGoogleSignIn?: () => Promise<boolean>;
      getVersion?: () => Promise<string>;
      checkUpdates?: () => Promise<UpdateManifest | null>;
      downloadUpdate?: () => Promise<{ ok: boolean; error?: string }>;
      installUpdate?: () => Promise<void>;
      onUpdateProgress?: (cb: (percent: number) => void) => void;
      reloadApp?: () => Promise<void>;
      secretKeySave?: (email: string, key: string) => Promise<boolean>;
      secretKeyRead?: (email: string) => Promise<string | null>;
      secretKeyClear?: (email: string) => Promise<boolean>;
      deviceKeySave?: (id: string, key: string) => Promise<boolean>;
      deviceKeyRead?: (id: string) => Promise<string | null>;
      deviceKeyClear?: (id: string) => Promise<boolean>;
      offlineCacheSave?: (email: string, bundleJson: string) => Promise<boolean>;
      offlineCacheRead?: (email: string) => Promise<string | null>;
      offlineCacheClear?: (email: string) => Promise<boolean>;
      getBridgeToken?: () => Promise<string>;
      rotateBridgeToken?: () => Promise<string>;
      pinAttemptStatus?: (accountKey: string) => Promise<{ count: number; max: number; remaining: number; lockedOut: boolean }>;
      pinAttemptFail?: (accountKey: string) => Promise<{ count: number; max: number; remaining: number; lockedOut: boolean }>;
      pinAttemptReset?: (accountKey: string) => Promise<{ count: number; max: number; remaining: number; lockedOut: boolean }>;
      // v1.2.59: Windows passkey manager.
      onPasskeyOp?: (cb: (msg: { id?: string; step?: string; kind?: string; request?: string; opId?: string }) => void) => void;
      onPasskeyCancel?: (cb: (msg: { id?: string }) => void) => void;
      passkeyAnswer?: (id: string, value: Record<string, unknown>) => Promise<boolean>;
      passkeySync?: (list: { credentialId: string; rpId: string; rpName: string; userHandle: string; userName: string; displayName: string }[]) => Promise<unknown>;
      passkeyStatus?: () => Promise<{ helper: boolean; supported: boolean; registered: boolean; enabled: boolean }>;
      passkeyRegister?: () => Promise<{ ok: boolean; error?: string }>;
      passkeyShow?: () => Promise<boolean>;
    };
  }
}

function safeLocal(key: string) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

export function getApiBase() {
  const fromStore = safeLocal("pm169-api-base");
  const fromWindow = typeof window !== "undefined" ? window.__PM169_CONFIG__?.apiBase || "" : "";
  const fromNext = process.env.NEXT_PUBLIC_API_BASE_URL || "";
  return (fromStore || fromWindow || fromNext).replace(/\/$/, "");
}

export function setApiBase(value: string) {
  const trimmed = value.trim().replace(/\/$/, "");
  if (!trimmed) {
    localStorage.removeItem("pm169-api-base");
    return;
  }
  const url = new URL(trimmed);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("invalid_api");
  localStorage.setItem("pm169-api-base", trimmed);
}
