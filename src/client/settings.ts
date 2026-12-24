import type { Lang, MemoTemplate } from "@/client/types";

export type DeviceSettings = {
  lang: Lang;
  theme: "dark" | "light" | "system";
  startOnBoot: boolean;
  biometricUnlock: boolean;
  autofillConfirm: "instant" | "biometric_sensitive" | "biometric_all";
  startMinimized: boolean;
  checkUpdates: boolean;
  trayClick: "open" | "lock" | "quick";
  askBeforePaste: boolean;
  clipboardSeconds: number;
  autoLoginAll: boolean;
  autofillAll: boolean;
  phoneCountry: string;
  autoLockMode: "never" | "idle" | "screensaver" | "sleep" | "until_device_restart";
  autoLockMinutes: number;
  lockOnSleep: boolean;
  showUnlockOnStartup: boolean;
  virtualKeyboard: boolean;
  vkAntiSpy: boolean;
  vkRandomize: boolean;
  planPreview: "auto" | "free" | "pro";
  syncMode: "cloud" | "wifi" | "manual" | "off";
  backupMaxMb: number;
  backupMaxDays: number;
  backupKeep: number;
  recentEnabled: boolean;
  recentCount: number;
  autoFavicon: boolean;
  scale: number;
  groupByType: boolean;
  autofill32: boolean;
  autofill64: boolean;
  ignoredApps: string[];
  ignoredSites: string[];
  trustedSites: string[];
  memoTemplates: MemoTemplate[];
  notifications: {
    copied: boolean;
    fillProblem: boolean;
    exportPlain: boolean;
    autoLock: boolean;
    clipboardCleared: boolean;
    noAuth: boolean;
  };
  browserUi: {
    historySuggest: boolean;
    identitySuggest: boolean;
    generatorSuggest: boolean;
    highlight: boolean;
    fieldIcon: boolean;
    showWhenLocked: boolean;
    suggestUser: boolean;
    autoDialog: boolean;
  };
};

export const BUILTIN_TEMPLATES: MemoTemplate[] = [
  { id: "passport", name: "passport", fields: ["fullName", "passportNo", "nationality", "birthDate", "expiry", "issuedBy"], builtIn: true },
  { id: "wifi", name: "wifi", fields: ["ssid", "password", "security", "router"], builtIn: true },
  { id: "license", name: "license", fields: ["product", "licenseKey", "seats", "expires"], builtIn: true },
  { id: "bankmemo", name: "bank", fields: ["bank", "iban", "holder"], builtIn: true },
  { id: "idcard", name: "id", fields: ["idNumber", "fullName", "issued", "expires"], builtIn: true },
  { id: "insurance", name: "insurance", fields: ["provider", "policyNo", "expires"], builtIn: true },
  { id: "membership", name: "membership", fields: ["org", "memberNo", "expires"], builtIn: true },
  { id: "ssh", name: "ssh", fields: ["host", "user", "port", "keyHint"], builtIn: true },
  { id: "server", name: "server", fields: ["host", "panel", "user"], builtIn: true },
  { id: "freeform", name: "freeform", fields: [], builtIn: true },
];

export const DEFAULT_SETTINGS: DeviceSettings = {
  lang: "tr",
  theme: "dark",
  startOnBoot: true,
  biometricUnlock: false,
  autofillConfirm: "instant",
  startMinimized: false,
  checkUpdates: true,
  trayClick: "open",
  askBeforePaste: false,
  clipboardSeconds: 30,
  autoLoginAll: true,
  autofillAll: true,
  phoneCountry: "+90",
  autoLockMode: "until_device_restart",
  autoLockMinutes: 15,
  lockOnSleep: false,
  showUnlockOnStartup: true,
  virtualKeyboard: false,
  vkAntiSpy: false,
  vkRandomize: false,
  planPreview: "auto",
  syncMode: "cloud",
  backupMaxMb: 50,
  backupMaxDays: 90,
  backupKeep: 20,
  recentEnabled: true,
  recentCount: 8,
  autoFavicon: true,
  scale: 100,
  groupByType: true,
  autofill32: true,
  autofill64: true,
  ignoredApps: [],
  ignoredSites: [],
  trustedSites: [],
  memoTemplates: BUILTIN_TEMPLATES,
  notifications: { copied: true, fillProblem: true, exportPlain: true, autoLock: true, clipboardCleared: true, noAuth: true },
  browserUi: { historySuggest: true, identitySuggest: true, generatorSuggest: true, highlight: true, fieldIcon: true, showWhenLocked: false, suggestUser: true, autoDialog: true },
};

const KEY = "pm169-device";

/** v1.2.55: a plain browser tab (not the desktop app, not the phone app, not a home-screen web app). */
export function isPlainWebTab() {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { desktopBridge?: unknown; pm169Desktop?: unknown; Capacitor?: { isNativePlatform?: () => boolean }; navigator: Navigator & { standalone?: boolean } };
  if (w.desktopBridge || w.pm169Desktop || w.Capacitor?.isNativePlatform?.()) return false;
  try { if (window.matchMedia?.("(display-mode: standalone)").matches || w.navigator.standalone) return false; } catch { /* ignore */ }
  return true;
}

const WEB_LOCK_KEY = "pm169.webLock155";
/** v1.2.55: in a browser tab the vault locks after 1 hour without use (once; a later choice in Settings stays). The
 *  desktop and phone apps keep «until the device restarts». */
function webDefaultLock(settings: DeviceSettings): DeviceSettings {
  try {
    if (!isPlainWebTab() || localStorage.getItem(WEB_LOCK_KEY) === "1") return settings;
    localStorage.setItem(WEB_LOCK_KEY, "1");
    if (settings.autoLockMode !== "until_device_restart") return settings;
    const next = { ...settings, autoLockMode: "idle" as const, autoLockMinutes: 60, lockOnSleep: false };
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return settings;
  }
}

export function loadSettings(): DeviceSettings {
  return webDefaultLock(readSettings());
}

function readSettings(): DeviceSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, memoTemplates: [...BUILTIN_TEMPLATES] };
    const parsed = JSON.parse(raw) as Partial<DeviceSettings>;
    const timed = parsed.autoLockMode === "idle" || parsed.autoLockMode === "screensaver" || parsed.autoLockMode === "sleep";
    const untilRestart = !timed;
    const allowed = new Set([1, 5, 15, 30, 60, 240]);
    const minutes = allowed.has(Number(parsed.autoLockMinutes)) ? Number(parsed.autoLockMinutes) : DEFAULT_SETTINGS.autoLockMinutes;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      autoLockMode: untilRestart ? "until_device_restart" : "idle",
      autoLockMinutes: minutes,
      lockOnSleep: typeof parsed.lockOnSleep === "boolean" ? parsed.lockOnSleep : timed,
      startOnBoot: typeof parsed.startOnBoot === "boolean" ? parsed.startOnBoot : DEFAULT_SETTINGS.startOnBoot,
      biometricUnlock: parsed.biometricUnlock === true,
      autofillConfirm: parsed.autofillConfirm === "biometric_sensitive" || parsed.autofillConfirm === "biometric_all" ? parsed.autofillConfirm : "instant",
      notifications: { ...DEFAULT_SETTINGS.notifications, ...(parsed.notifications || {}) },
      browserUi: { ...DEFAULT_SETTINGS.browserUi, ...(parsed.browserUi || {}) },
      memoTemplates: parsed.memoTemplates?.length ? parsed.memoTemplates : [...BUILTIN_TEMPLATES],
      ignoredApps: parsed.ignoredApps || [],
      ignoredSites: parsed.ignoredSites || [],
      trustedSites: parsed.trustedSites || [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: DeviceSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

export type VaultSecrets = {
  totpSecret: string;
  totpEnabled: boolean;
  backupHashes: string[];
  /** v1.2.51: the owner switched «reset by e-mail» off; the next unlock must not create the recovery copy again. */
  emailResetOff?: boolean;
  masterChangedAt: string;
};

export const EMPTY_SECRETS: VaultSecrets = { totpSecret: "", totpEnabled: false, backupHashes: [], masterChangedAt: "" };
