"use client";

import { withBio } from "@/client/bioName";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "@/client/api";
import {
  aesFromRaw,
  decryptJson,
  deriveKeys,
  encryptJson,
  exportPublic,
  generateRecoveryCode,
  generateRsa,
  openItem,
  randomB64,
  sealItem,
  sha256Hex,
  totpCode,
  unwrapPrivate,
  wrapKeyFor,
  wrapPrivate,
} from "@/client/crypto";
import { clearBioWrap, hasBioWrap, storedBioKey, idbGet, idbKeys, idbSet, saveBioWrap, saveCredential, saveDeviceWrap, savePinWrap, unlockBioWrap, unlockDevice, unlockPin, wipeAccount, clearEkipRemember, saveEkipRemember, loadEkipRemember, hasEkipRemember } from "@/client/idb";
import { createVaultJob, updateVaultJobProgress, type VaultJob, type VaultJobKind } from "@/client/bulkVault";
import { dispatchDueNotifications } from "@/client/notifications";
import { clearResetProgress, saveResetProgress } from "@/client/resetProgress";
import { chooseUnlockRoute, isConnectivityCode, isProviderMismatchCode, isSessionMissingCode, requiresTotpChallenge, verifyUnlockState } from "@/client/unlockPlan";
import { loginHost, planCaughtLogin, type CaughtLogin } from "@/client/caughtLogin";
import { createPasskeyHost, personalOpen, windowsCredentialList } from "@/ui/passkeyHost";
import { dropPhoneCaught, phoneCaughtLogins, syncPhoneAutofill } from "@/native/phoneAutofill";
import { hasPhoneBio, markBioAutoAsked, phoneBioRead, phoneBioRemove, phoneBioSave } from "@/native/phoneBio";
import { biometricAvailable, confirmPlatformBiometric, enrollBiometric, verifyBiometric } from "@/native/bridge";
import { BM_BY, BM_FIELD } from "@/client/bookmarkCats";
import { sampleVault } from "@/client/seed";
import { DEFAULT_SETTINGS, EMPTY_SECRETS, loadSettings, saveSettings, type DeviceSettings, type VaultSecrets } from "@/client/settings";
import { emptyEntry, normalizeEntry, primaryLogin, sanitizeOpenItem, type Category, type EntryData, type Folder, type OpenItem, type PublicUser, type RemoteItem, type Team } from "@/client/types";
import { clearClipboardIfMatch, copyText } from "@/native/bridge";
import { phoneEkipGoogleOpen } from "@/native/ekipGoogle";
import { errorText, translate, type Msg } from "@/i18n";
import { appendPasswordHistory,  masterAllowed  } from "@/client/passwords";
import { exactFingerprint, importFingerprint } from "@/client/stickyImport";
import { accountPresent, addedBesideExisting, upsertPendingTotpAccount } from "@/client/accountShell";
import { resetPendingEkip, siblingIdsToUnlock, unlockSiblingsSettled } from "@/client/unifiedUnlock";
import { forgetAccount, readRememberedAccounts, rememberAccount, type RememberedAccount } from "@/client/rememberedAccounts";
import { openOfflineBackupForUnlock, readOfflineBackup } from "@/client/offlineBackup";
import { importAes256Key } from "@/client/cryptoV2";
import { readLocalSecretKey } from "@/client/secretKey";
import {
  deleteEkipItem,
  ekipSession,
  lockEkip,
  restoreEkipVault,
  signOutEkip,
  readEkipItems,
  saveEkipItem,
  signInEkip,
  unlockEkipVault,
  addEkipCatsToMany,
  syncEkipCats,
  ekipVaultExists,
  setupEkipVault,
  addOfficeToAllRecords,
  watchEkip,
  listEkipEmployees,
} from "@/ekip/bridge";

// v1.2.2 Trusted-device 2FA: the 6-digit Authenticator code is only asked on a brand-new / untrusted device.
// Once this device has completed 2FA (or unlocked with Windows Hello, or created the vault), it is marked trusted
// and later Master PIN / Windows Hello unlocks open the vault in one step.

// v1.2.6: surface the real Firebase / API error code instead of collapsing everything to "generic".
export function vaultErrorCode(error: unknown, fallback = "generic") {
  if (error instanceof ApiError) return error.code || fallback;
  if (error instanceof Error && error.message === "weak") return "weak";
  if (error instanceof Error && error.message === "mismatch") return "mismatch";
  if (error && typeof error === "object" && "code" in error && typeof (error as { code: unknown }).code === "string") {
    return String((error as { code: string }).code) || fallback;
  }
  if (error instanceof Error && error.message && /^[a-z0-9_/-]+$/i.test(error.message)) return error.message;
  return fallback;
}

const TRUSTED_2FA_PREFIX = "pm169.trusted2fa.";
function trusted2faKey(email: string) {
  return `${TRUSTED_2FA_PREFIX}${String(email || "").trim().toLowerCase()}`;
}
function isTrusted2faDevice(email: string) {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(trusted2faKey(email)) === "1";
  } catch {
    return false;
  }
}
function markTrusted2faDevice(email: string) {
  try {
    if (typeof localStorage !== "undefined" && email) localStorage.setItem(trusted2faKey(email), "1");
  } catch {
    /* storage unavailable */
  }
}
function clearTrusted2faDevice(email: string) {
  try {
    if (typeof localStorage !== "undefined" && email) localStorage.removeItem(trusted2faKey(email));
  } catch {
    /* storage unavailable */
  }
}
import { ekipAccountId } from "@/ekip/config";
import { isAllowlistAdmin } from "@/lib/vaultFirebase";
import { EKIP_CLOUD_BLOB, openEkipKey, sealEkipKey } from "@/client/ekipCloudKey";
import { describeDevice, deviceId } from "@/client/devices";
import { MASTER_KEYED_BLOBS, nextVkEscrow, olderKeys, openVkEscrow, sealVkEscrow, VK_ESCROW_BLOB, type VkEscrow } from "@/client/vaultKeyEscrow";
import { NAV_BLOB, exportNavState, importNavState } from "@/client/navOrder";
import { setPendingInvite } from "@/client/inviteCode";
import { ekipEmployeeHasVault, isOfficeCopy, mayKeepOfficeRecords, officeFingerprints, planOfficeCleanup, readOfficeFp, rememberOfficeFp } from "@/client/officeGuard";

export type Account = {
  accountId: string;
  source: "local" | "ekip" | "demo";
  sealedItems?: OpenItem[];
  user: PublicUser;
  token: string | null;
  locked: boolean;
  vaultRaw: string | null;
  privateKey: CryptoKey | null;
  items: OpenItem[];
  folders: Folder[];
  cats: Category[];
  secrets: VaultSecrets;
  itemCount: number;
  sync: "idle" | "syncing" | "offline" | "error";
  pendingTotp: boolean;
};

type Toast = { text: string; until?: number; tone?: "ok" | "error" } | null;

/** fromLink: opened from the e-mail page; verified: the e-mail is already proven. */
export type ResetOffer = { email: string; oobCode: string; fromLink?: boolean; verified?: boolean; waitUntil?: number; undo?: boolean; saved?: boolean };
type Ctx = {
  ready: boolean;
  settings: DeviceSettings;
  setSettings: (next: DeviceSettings) => void;
  t: (key: Msg, vars?: Record<string, string | number>) => string;
  accounts: Account[];
  active: string | null;
  setActive: (email: string) => void;
  view: string;
  setView: (view: string) => void;
  query: string;
  setQuery: (q: string) => void;
  busy: string;
  toast: Toast;
  setToast: (toast: Toast) => void;
  recovery: string;
  clearRecovery: () => void;
  registerOffer: string | null;
  clearRegisterOffer: () => void;
  paywall: string | null;
  setPaywall: (v: string | null) => void;
  /** v1.2.22: focus = which login the Security Dashboard sent the user to (shown framed, with the reason). */
  editor: { email: string; item: OpenItem | null; draft: EntryData; focus?: { loginId: string; user: string; reason: string } } | null;
  setEditor: (v: Ctx["editor"]) => void;
  expiryEditor: { email: string; item: OpenItem | null } | null;
  setExpiryEditor: (v: Ctx["expiryEditor"]) => void;
  login: (email: string, password: string) => Promise<void>;
  loginGoogle: () => Promise<void>;
  cancelGoogle: () => Promise<void>;
  googleWaiting: boolean;
  unlockGoogle: (password: string, bio?: boolean) => Promise<void>;
  onboarding: { email: string; step: "create" | "unlock"; google: boolean } | null;
  createVault: (password: string, confirm: string, bio: boolean) => Promise<void>;
  clearOnboarding: () => void;
  register: (email: string, password: string, label?: string, color?: string) => Promise<string>;
  recover: (email: string, code: string, nextPassword: string) => Promise<void>;
  resetOffer: ResetOffer | null;
  /** v1.2.31: this account's Ekip Merkezi key is in the cloud but this device has no Ekip sign-in yet (one Google step). */
  ekipCloudOffer: string | null;
  connectEkipFromCloud: () => Promise<void>;
  dismissEkipCloudOffer: () => void;
  openReset: (email?: string, fromLink?: boolean) => void;
  clearReset: () => void;
  sendResetLink: (email: string) => Promise<void>;
  verifyResetGoogle: (email: string) => Promise<string>;
  verifyResetLink: (email: string, linkPassword: string) => Promise<string>;
  finishEmailReset: (email: string, password: string, confirm: string, oobCode?: string) => Promise<void>;
  openUndoReset: (email: string) => void;
  undoEmailReset: (email: string, oldPassword: string) => Promise<void>;
  cancelPendingReset: (email: string) => Promise<void>;
  connectEkip: (opts: { email?: string; password?: string; google?: boolean }) => Promise<string>;
  unlockEkip: (accountId: string, vaultPassword: string) => Promise<void>;
  ekipNeedsSetup: (accountId: string) => Promise<boolean>;
  setupEkip: (accountId: string, vaultPassword: string) => Promise<string>;
  ekipAddOfficeAll: (accountId: string) => Promise<{ updated: number; total: number }>;
  pendingEkip: string | null;
  cancelPendingEkip: () => void;
  importEntries: (accountId: string, entries: EntryData[], onProgress?: (done: number, total: number) => void) => Promise<{ saved: number; skipped: number }>;
  duplicateCount: (accountId: string) => number;
  removeDuplicates: (accountId: string, onProgress?: (done: number, total: number) => void) => Promise<number>;
  clearVaultItems: (accountId: string, onProgress?: (done: number, total: number) => void) => Promise<number>;
  vaultJob: VaultJob | null;
  unlockPassword: (email: string, password: string) => Promise<void>;
  quickCheckMaster: (accountId: string, password: string) => Promise<boolean>;
  unlockPin: (email: string, pin: string) => Promise<void>;
  unlockDevice: (email: string) => Promise<void>;
  unlockBiometric: (email: string, auto?: boolean) => Promise<void>;
  enableBiometric: (email: string, auto?: boolean) => Promise<void>;
  disableBiometric: (email: string) => Promise<void>;
  confirmTotp: (email: string, code: string) => Promise<void>;
  turnOffTwoFactor: (email: string, password: string) => Promise<void>;
  changeMasterPassword: (email: string, oldPassword: string, nextPassword: string, confirm: string) => Promise<void>;
  renewRecoveryCode: (email: string) => Promise<string>;
  turnOnTwoStep: (email: string, secret: string, code: string) => Promise<string[]>;
  renewBackupCodes: (email: string) => Promise<string[]>;
  setEmailReset: (email: string, enabled: boolean) => Promise<void>;
  lock: (email: string) => void;
  lockAll: () => void;
  logout: (email: string) => Promise<void>;
  deleteAccount: (accountId: string, password: string) => Promise<void>;
  refresh: (email: string) => Promise<void>;
  saveItem: (email: string, draft: EntryData, existing?: OpenItem | null) => Promise<boolean>;
  trashItem: (item: OpenItem) => Promise<void>;
  restoreItem: (item: OpenItem) => Promise<void>;
  copyMove: (item: OpenItem, target: string, move: boolean) => Promise<void>;
  shareItem: (item: OpenItem, email: string, permission: "view" | "edit") => Promise<void>;
  revokeShare: (item: OpenItem, email: string) => Promise<void>;
  copySecret: (value: string, customToast?: string) => Promise<void>;
  saveCategories: (accountId: string, cats: Category[]) => Promise<void>;
  /** v1.2.41: invite sign-up with any e-mail (verification link first). */
  signupEmail: (email: string, password: string, inviteCode: string) => Promise<"verify" | "done">;
  finishEmailSignup: (email: string, password: string) => Promise<boolean>;
  resendSignupEmail: (email: string) => Promise<void>;
  cancelSignup: (email: string) => Promise<void>;
  /** v1.2.40: bumps when the sidebar order arrived from the account (another device). */
  navVersion: number;
  /** v1.2.40: send this device's sidebar order to the account (encrypted), so every device shows it. */
  pushNavOrder: () => void;
  bulkSetCategory: (accountId: string, itemIds: string[], categoryName: string, onProgress?: (done: number, total: number) => void) => Promise<number>;
  bulkRename: (accountId: string, renames: { id: string; name: string }[], onProgress?: (done: number, total: number) => void) => Promise<number>;
  purgeTrash: (accountId: string, ids?: string[], onProgress?: (done: number, total: number) => void) => Promise<number>;
  confirmOwner: (email: string, password?: string) => Promise<void>;
  bulkSetFields: (accountId: string, changes: { id: string; fields: Record<string, string> }[], onProgress?: (done: number, total: number) => void) => Promise<number>;
  bulkAssignCategories: (accountId: string, plan: { name: string; ids: string[] }[], onProgress?: (done: number, total: number) => void, by?: "auto" | "user") => Promise<number>;
  deleteCategory: (accountId: string, categoryId: string) => Promise<void>;
  isPro: () => boolean;
  requirePro: (feature: string) => boolean;
  teams: Team[];
  reloadTeams: () => Promise<void>;
  genHistory: string[];
  pushHistory: (password: string) => void;
  setPin: (email: string, pin: string) => Promise<void>;
};

const VaultCtx = createContext<Ctx | null>(null);

function loadCachedCategories(accountId: string): Category[] {
  try {
    const raw = localStorage.getItem(`pm169-cats-${accountId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((c): c is Category => Boolean(c && typeof c.id === "string" && typeof c.name === "string"))
      : [];
  } catch {
    return [];
  }
}

function saveCachedCategories(accountId: string, cats: Category[]) {
  try {
    localStorage.setItem(`pm169-cats-${accountId}`, JSON.stringify(cats));
  } catch {
    /* ignore storage quota */
  }
}

function applyEkipStars(accountId: string, items: OpenItem[]) {
  try {
    const raw = window.localStorage.getItem(`pm169.ekipStars.${accountId}`);
    const ids = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    for (const item of items) {
      if (ids.has(item.id)) {
        item.data.favorite = true;
        item.data.quickAccess = true;
      }
    }
  } catch {
    /* local star overlay is optional */
  }
}

function writeEkipStar(accountId: string, itemId: string, on: boolean) {
  try {
    const key = `pm169.ekipStars.${accountId}`;
    const raw = window.localStorage.getItem(key);
    const ids = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    if (on) ids.add(itemId);
    else ids.delete(itemId);
    window.localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

function lockedCopy(account: Account): Account {
  return { ...account, locked: true, vaultRaw: null, privateKey: null, items: [], pendingTotp: false };
}

async function sealDemoItem(email: string, publicKey: string, privateKey: CryptoKey, draft: EntryData, existing?: OpenItem | null): Promise<OpenItem> {
  const data = normalizeEntry(draft);
  const sealed = await sealItem(data, [{ email, publicKey }], existing?.aesKey);
  const opened = await openItem(sealed.iv, sealed.ct, sealed.wraps, email, privateKey);
  return {
    id: existing?.id || crypto.randomUUID(),
    teamId: null,
    iv: sealed.iv,
    ct: sealed.ct,
    wraps: sealed.wraps,
    expiresOn: data.logins[0] && !data.logins[0].neverExpires ? data.logins[0].expiresOn : data.fields.membership || null,
    createdBy: email,
    updatedBy: email,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    deletedAt: existing?.deletedAt || null,
    revision: (existing?.revision || 0) + 1,
    acl: [{ email, permission: "edit", source: "owner" }],
    data: opened.data,
    aesKey: opened.aesKey,
    ownerEmail: email,
    via: [email],
  };
}

function lockedFromRemembered(row: RememberedAccount): Account {
  return {
    accountId: row.accountId,
    source: row.source,
    user: {
      id: "",
      email: row.email,
      plan: "pro",
      isDemo: false,
      source: row.source,
      displayLabel: row.label || row.email,
      avatarColor: row.color || "emerald",
      alternateEmail: "",
      publicKey: "",
      encPriv: { iv: "", ct: "" },
      recPriv: { iv: "", ct: "" },
      kdfSalt: "",
      devUnlock: true,
    },
    token: null,
    locked: true,
    vaultRaw: null,
    privateKey: null,
    items: [],
    folders: [],
    cats: [],
    secrets: EMPTY_SECRETS,
    itemCount: row.count || 0,
    sync: "idle",
    pendingTotp: false,
  };
}

export function VaultProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettingsState] = useState<DeviceSettings>(DEFAULT_SETTINGS);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [view, setView] = useState("quick");
  const [query, setQuery] = useState("");
  // v1.2.11: remember the last selected profile on this device (only its id, no secrets).
  const lastActiveRestored = useRef(false);
  useEffect(() => {
    if (lastActiveRestored.current || !accounts.length) return;
    lastActiveRestored.current = true;
    try {
      const last = window.localStorage.getItem("pm169.lastActive");
      if (last && accounts.some((a) => a.accountId === last)) setActive(last);
      // v1.2.13: reopen the category that was selected last time (same profile only).
      const lastCat = window.localStorage.getItem("pm169.lastCatView");
      if (lastCat && last && lastCat.startsWith(`${last}|`)) setView(lastCat.slice(last.length + 1));
    } catch { /* storage unavailable */ }
  }, [accounts]);
  // v1.2.12: switching profile drops a category view that belongs to another account (it would show an empty list).
  useEffect(() => {
    if (!active) return;
    setView((current) => {
      if (!current.startsWith("cat:") && !current.startsWith("catg:")) return current;
      const acc = accounts.find((a) => a.accountId === active);
      if (!acc) return "all";
      if (current.startsWith("cat:")) return acc.cats.some((c) => c.id === current.slice(4)) ? current : "all";
      const g = current.slice(5);
      return acc.cats.some((c) => c.name === g || c.name.startsWith(g + " › ")) ? current : "all";
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  useEffect(() => {
    if (!active || !lastActiveRestored.current) return;
    try {
      if (view.startsWith("cat:") || view.startsWith("catg:")) window.localStorage.setItem("pm169.lastCatView", `${active}|${view}`);
      else window.localStorage.removeItem("pm169.lastCatView");
    } catch { /* storage unavailable */ }
  }, [active, view]);
  useEffect(() => {
    if (!active || !lastActiveRestored.current) return;
    try { window.localStorage.setItem("pm169.lastActive", active); } catch { /* storage unavailable */ }
  }, [active]);
  const [busy, setBusy] = useState("");
  const [googleWaiting, setGoogleWaiting] = useState(false);
  const [vaultJob, setVaultJob] = useState<VaultJob | null>(null);
  const vaultJobRef = useRef<VaultJob | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [navVersion, setNavVersion] = useState(0);
  const toastSeq = useRef(0);
  const [toastKey, setToastKey] = useState(0);
  const pushToast = (next: Toast) => {
    if (next && typeof next.text === "string") next = { ...next, text: withBio(next.text) };
    toastSeq.current += 1;
    setToastKey(toastSeq.current);
    setToast(next);
  };

  useEffect(() => {
    if (!toast) return;
    const ms = toast.tone === "error" ? 3000 : 2000;
    const timer = window.setTimeout(() => setToast(null), ms);
    return () => window.clearTimeout(timer);
    // toastKey changes for every new toast, so the timer restarts even for identical text.
  }, [toast, toastKey]);
  const [recovery, setRecovery] = useState("");
  const [registerOffer, setRegisterOffer] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState<Ctx["onboarding"]>(null);
  const [resetOffer, setResetOffer] = useState<Ctx["resetOffer"]>(null);
  const [ekipCloudOffer, setEkipCloudOffer] = useState<string | null>(null);
  const ekipCloudKeyRef = useRef<{ email: string; pkcs8: Uint8Array } | null>(null);
  const [paywall, setPaywall] = useState<string | null>(null);
  const [editor, setEditor] = useState<Ctx["editor"]>(null);
  const [expiryEditor, setExpiryEditor] = useState<Ctx["expiryEditor"]>(null);
  const [pendingEkip, setPendingEkip] = useState<string | null>(null);
  // E2E-only hook (localhost + ?e2e=1): lets headless tests open the Ekip vault-password modal to verify it can be dismissed.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!/^(127\.0\.0\.1|localhost)$/.test(window.location.hostname)) return;
    if (new URLSearchParams(window.location.search).get("e2e") !== "1") return;
    (window as unknown as { __pm169E2E?: unknown }).__pm169E2E = {
      showEkipVault: (id: string) => setPendingEkip(id),
      pendingEkipAuthSet: () => Boolean(pendingEkipAuth.current),
      showOnboarding: (email: string, step: "create" | "unlock") => setOnboarding({ email, step, google: true }),
    };
  }, []);
  const pendingEkipAuth = useRef<{ email: string; app: import("firebase/app").FirebaseApp; auth: import("firebase/auth").Auth; db: import("firebase/firestore").Firestore } | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [genHistory, setGenHistory] = useState<string[]>([]);
  const lastActive = useRef(Date.now());
  const clipTimer = useRef<number | null>(null);
  const accountsRef = useRef(accounts);
  const lastRefreshAt = useRef(0);
  const bulkSaving = useRef(0); // v1.2.58: many records are being written; the live watcher waits
  const refreshRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  // v1.2.15: live sync of the personal vault — changes made on another computer arrive within seconds.
  const watchKey = accounts.filter((a) => a.source === "local" && !a.locked && a.token && !a.pendingTotp).map((a) => `${a.accountId}|${a.token}`).join(",");
  useEffect(() => {
    if (!watchKey) return;
    let stopped = false;
    const stops: (() => void)[] = [];
    void (async () => {
      const { watchVaultChanges } = await import("@/lib/firebaseVault");
      for (const pair of watchKey.split(",")) {
        const [accountId, token] = [pair.slice(0, pair.lastIndexOf("|")), pair.slice(pair.lastIndexOf("|") + 1)];
        try {
          const stop = await watchVaultChanges(token, () => {
            if (bulkSaving.current) return; // one refresh follows at the end
            if (Date.now() - lastRefreshAt.current < 4000) return; // our own save is already on screen
            void refreshRef.current(accountId);
          });
          if (stopped) stop(); else stops.push(stop);
        } catch { /* offline or old session: the vault still syncs at the next unlock */ }
      }
    })();
    return () => { stopped = true; stops.forEach((stop) => stop()); };
  }, [watchKey]);
  accountsRef.current = accounts;
  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingBioEmailRef = useRef<string | null>(null);

  const t = (key: Msg, vars?: Record<string, string | number>) => translate(settings.lang, key, vars);

  function setSettings(next: DeviceSettings) {
    setSettingsState(next);
    saveSettings(next);
    document.documentElement.lang = next.lang;
    const dark = next.theme === "dark" || (next.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.style.setProperty("--scale", String(next.scale / 100));
  }

  function accountKey(account: Account) {
    return account.accountId || account.user.email;
  }

  function findAccount(id: string) {
    return accountsRef.current.find((account) => account.accountId === id)
      || accountsRef.current.find((account) => account.source !== "ekip" && account.user.email === id);
  }

  function patch(id: string, fn: (account: Account) => Account) {
    setAccounts((prev) => prev.map((account) => (account.accountId === id || (account.source !== "ekip" && account.user.email === id) ? fn(account) : account)));
  }

  async function officeRecipients(account: Account) {
    const recipients = [{ email: account.user.email, publicKey: account.user.publicKey }];
    if (account.user.accountKind !== "office" || !account.token) return recipients;
    const data = await api<{ peers: { email: string; publicKey: string }[] }>("office/peers", { token: account.token }).catch(() => ({ peers: [] }));
    for (const peer of data.peers) {
      if (peer.email !== account.user.email && peer.publicKey) recipients.push({ email: peer.email, publicKey: peer.publicKey });
    }
    return recipients;
  }

  async function shareOfficeItems(account: Account, items: OpenItem[]) {
    if (account.user.accountKind !== "office" || !account.token || !account.privateKey) return items;
    const recipients = await officeRecipients(account);
    if (recipients.length < 2) return items;
    for (const item of items) {
      if (item.deletedAt) continue;
      const missing = recipients.filter((peer) => !item.wraps[peer.email]);
      if (!missing.length) continue;
      const wraps = { ...item.wraps };
      for (const peer of missing) wraps[peer.email] = await wrapKeyFor(item.aesKey, peer.publicKey);
      const acl = [
        ...item.acl.map((row) => ({ email: row.email, permission: row.permission })),
        ...missing.map((peer) => ({ email: peer.email, permission: "edit" as const })),
      ];
      await api(`vault/items/${item.id}/acl`, { token: account.token, body: { wraps, acl } }).catch(() => undefined);
      item.wraps = wraps;
    }
    return items;
  }

  /** v1.2.55: opens the master-keyed account documents; falls back to escrowed older keys and, in finish(), writes the
   *  escrow for the current key and re-encrypts what was opened with an older one. */
  function masterBlobOpener(user: PublicUser, token: string, vaultRaw: string, vaultKey: CryptoKey, privateKey: CryptoKey) {
    let escrowP: Promise<VkEscrow | null> | null = null;
    const escrow = () => (escrowP ||= api<{ blob: { iv: string; ct: string } | null }>("blobs/" + VK_ESCROW_BLOB, { token })
      .then((res) => (res.blob ? openVkEscrow(res.blob, privateKey, user.email) : null))
      .catch(() => null));
    const stale = new Map<string, unknown>();
    return {
      async open<T>(kind: string, box: { iv: string; ct: string }): Promise<T | null> {
        try { return await decryptJson<T>(vaultKey, box); } catch { /* maybe an older master password */ }
        for (const raw of olderKeys(await escrow(), vaultRaw)) {
          try {
            const value = await decryptJson<T>(await aesFromRaw(raw), box);
            stale.set(kind, value);
            return value;
          } catch { /* next */ }
        }
        return null;
      },
      async finish(skip: Record<string, unknown>) {
        for (const [kind, value] of stale) {
          if (kind in skip) continue;
          await api(`blobs/${kind}`, { method: "PUT", token, body: await encryptJson(vaultKey, value) }).catch(() => undefined);
        }
        const current = await escrow();
        if (current?.cur === vaultRaw || !user.publicKey) return;
        const sealed = await sealVkEscrow(nextVkEscrow(current, vaultRaw), user.publicKey, user.email);
        await api("blobs/" + VK_ESCROW_BLOB, { method: "PUT", token, body: sealed });
      },
    };
  }

  async function decryptAccount(user: PublicUser, token: string, vaultRaw: string, privateKey: CryptoKey, skipTotp = false, opts: { background?: boolean } = {}) {
    const [secretsBox, vaultKey] = await Promise.all([
      api<{ blob: { iv: string; ct: string } | null }>("blobs/settings", { token }).catch(() => ({ blob: null })),
      aesFromRaw(vaultRaw),
    ]);
    // v1.2.55: documents still encrypted with the key of an earlier master password (after a reset) open with the
    // escrowed older key and are re-encrypted with the current one below (vaultKeyEscrow.ts).
    const blobs = masterBlobOpener(user, token, vaultRaw, vaultKey, privateKey);
    let secrets = EMPTY_SECRETS;
    if (secretsBox.blob) secrets = (await blobs.open<VaultSecrets>("settings", secretsBox.blob)) || EMPTY_SECRETS;
    // v1.2.2: devices that already fully opened this vault before this update are trusted too (no extra 2FA prompt after upgrading).
    if (!skipTotp && !isTrusted2faDevice(user.email)) {
      const priorMeta = await idbGet("meta", user.email).catch(() => null);
      if (priorMeta) markTrusted2faDevice(user.email);
    }
    if (requiresTotpChallenge(secrets, skipTotp || isTrusted2faDevice(user.email))) {
      // Upsert: on a fresh first-run device accounts is [] and patch() would drop the account.
      const pendingList = upsertPendingTotpAccount<Account>(
        accountsRef.current,
        user.email,
        (account) => ({ ...account, user, token, vaultRaw, privateKey, locked: true, pendingTotp: true, secrets }),
        () => ({
          accountId: user.email,
          source: "local",
          user: { ...user, source: "local" },
          token,
          locked: true,
          vaultRaw,
          privateKey,
          items: [],
          folders: [],
          cats: [],
          secrets,
          itemCount: 0,
          sync: "idle",
          pendingTotp: true,
        }),
      );
      accountsRef.current = pendingList;
      setAccounts(() => pendingList);
      setActive(user.email);
      rememberAccount({ accountId: user.email, email: user.email, label: user.displayLabel || user.email, color: user.avatarColor || "emerald", source: "local", count: 0 });
      return;
    }
    const remote = settings.syncMode === "off" ? { items: ((await idbGet<RemoteItem[]>("cache", user.email)) || []) } : await api<{ items: RemoteItem[] }>("vault/items", { token });
    if (settings.syncMode !== "off") await idbSet("cache", user.email, remote.items);
    // v1.2.13: faster unlock — folders / categories download while the records are being opened, and records open
    // 48 at a time in parallel (WebCrypto runs them on its own threads) instead of one after another; order is kept.
    const foldersP = api<{ blob: { iv: string; ct: string } | null }>("blobs/folders", { token }).catch(() => ({ blob: null }));
    const catsP = api<{ blob: { iv: string; ct: string } | null }>("blobs/cats", { token }).catch(() => ({ blob: null }));
    const navP = api<{ blob: { iv: string; ct: string } | null }>("blobs/" + NAV_BLOB, { token }).catch(() => ({ blob: null }));
    const items: OpenItem[] = [];
    for (let i = 0; i < remote.items.length; i += 48) {
      const chunk = remote.items.slice(i, i + 48);
      const opened = await Promise.all(chunk.map((row) => openItem(row.iv, row.ct, row.wraps, user.email, privateKey).catch(() => null)));
      chunk.forEach((row, j) => {
        const o = opened[j];
        if (o) items.push({ ...row, data: o.data, aesKey: o.aesKey, ownerEmail: row.createdBy, via: [user.email] });
      });
    }
    const [foldersBlob, catsBlob, navBlob] = await Promise.all([foldersP, catsP, navP]);
    if (navBlob.blob) {
      const navState = await blobs.open<unknown>(NAV_BLOB, navBlob.blob);
      if (importNavState(navState)) setNavVersion((n) => n + 1);
    }
    const folders = foldersBlob.blob ? (await blobs.open<Folder[]>("folders", foldersBlob.blob)) || [] : [];
    const remoteCats = catsBlob.blob ? (await blobs.open<Category[]>("cats", catsBlob.blob)) || [] : [];
    // v1.2.53: a category list written from a device that did not know all categories dropped names that records still use
    // (records fell into «Kategorisiz»). Categories still referenced by a record and remembered on this device come back.
    const cached = loadCachedCategories(user.email);
    const usedCats = new Set(items.filter((it) => !it.deletedAt && it.data.categoryId).map((it) => it.data.categoryId as string));
    const healed = remoteCats.length ? cached.filter((c) => usedCats.has(c.id) && !remoteCats.some((r) => r.id === c.id)) : [];
    const cats = remoteCats.length ? [...remoteCats, ...healed] : cached;
    if (cats.length) saveCachedCategories(user.email, cats);
    const next: Account = {
      accountId: user.email,
      source: "local",
      user: { ...user, source: "local" },
      token,
      locked: false,
      vaultRaw,
      privateKey,
      items,
      folders,
      cats,
      secrets,
      itemCount: items.filter((item) => !item.deletedAt).length,
      sync: "idle",
      pendingTotp: false,
    };
    await shareOfficeItems(next, items);
    const unlockedList = [...accountsRef.current.filter((account) => account.accountId !== user.email), next];
    accountsRef.current = unlockedList;
    setAccounts((prev) => [...prev.filter((account) => account.accountId !== user.email), next]);
    if (!opts.background) setActive(user.email);
    void refreshBioWrap(user.email, vaultRaw, token);
    void blobs.finish(healed.length ? { cats } : {}).catch(() => undefined);
    if (healed.length) void persistBlob(next, "cats", cats).catch(() => undefined);
    await idbSet("meta", user.email, { label: user.displayLabel, color: user.avatarColor, count: next.itemCount });
    rememberAccount({ accountId: user.email, email: user.email, label: user.displayLabel || user.email, color: user.avatarColor || "emerald", source: "local", count: next.itemCount });
    await api("session/lock", { token, body: { locked: false } }).catch(() => undefined);
    await saveDeviceWrap(user.email, vaultRaw, token).catch(() => undefined);
    markTrusted2faDevice(user.email);
    if (!opts.background) void unlockSiblings(user.email);
    if (user.secretKeyVersion !== 2 && !secrets.emailResetOff) void ensureEmailRecovery(user.email, privateKey);
    void syncEkipCloudKey(user, token, privateKey).catch(() => undefined);
    if (!mayKeepOfficeRecords(user.email)) void guardPersonalVault(user.email).catch(() => undefined);
  }

  async function ensureEmailRecovery(email: string, privateKey: CryptoKey, rotate = false) {
    try {
      // v1.2.55: the key copy itself is readable only in a reset window; the flag says whether it is there.
      const { readEmailRecoveryOn, writeEmailRecovery } = await import("@/lib/firebaseVault");
      const existing = rotate ? false : await readEmailRecoveryOn(email);
      if (existing) return;
      const recoveryKeyB64 = randomB64(32);
      const encPrivForEmailRecovery = await wrapPrivate(privateKey, recoveryKeyB64);
      await writeEmailRecovery(email, { encPrivForEmailRecovery, recoveryKeyB64 });
    } catch {
      /* backup is retried on the next unlock */
    }
  }

  /**
   * v1.2.67: opens the vault key with the typed master password. When the vault refuses it but the sign-in accepts it, this
   * is the new password of a reset that is not finished yet (or of a change cut off half way): finish it instead of «wrong
   * password». `keys` must be derived with `salt`.
   */
  async function openVaultKey(user: PublicUser, password: string, keys: { auth: string; vault: string }, salt: string) {
    try {
      return { user, token: user.email, vault: keys.vault, privateKey: await unwrapPrivate(user.encPriv, keys.vault) };
    } catch { /* not the key of the vault: look at the sign-in below */ }
    const { kdfSaltFor, vaultLoginAccepts } = await import("@/lib/firebaseVault");
    const loginSalt = await kdfSaltFor(user.email);
    const next = loginSalt === salt ? keys : await deriveKeys(password, loginSalt);
    if (!(await vaultLoginAccepts(user.email, next.auth).catch(() => false))) throw new ApiError(401, "wrong_master");
    const waitUntil = await resetGate(user.email);
    if (waitUntil) throw new ApiError(409, "reset_waiting");
    return completeReset(user.email, next);
  }

  /** The vault opened with `authVerifier`'s password: keep the sign-in on the same password. Never blocks the unlock. */
  function keepLoginInStep(email: string, authVerifier: string) {
    clearResetProgress(email, "mail");
    void import("@/lib/firebaseVault").then(({ syncVaultLogin }) => syncVaultLogin(email, authVerifier)).catch(() => undefined);
  }

  async function openWithPassword(email: string, password: string, existing?: PublicUser) {
    const prep = await api<{ iterations: number; kdf: string; kdfSalt: string }>("auth/prepare", { body: { email } });
    if (prep.iterations !== 600000 || prep.kdf !== "pbkdf2-sha256") throw new Error("kdf_downgrade");
    const keys = await deriveKeys(password, prep.kdfSalt);
    const session = existing
      ? { token: accountsRef.current.find((a) => a.user.email === email)?.token || "", user: existing }
      : await api<{ token: string; user: PublicUser }>("auth/login", { body: { email, authVerifier: keys.auth } });
    if (!session.token) {
      const logged = await api<{ token: string; user: PublicUser }>("auth/login", { body: { email, authVerifier: keys.auth } });
      session.token = logged.token;
      session.user = logged.user;
    }
    // v1.2.27: a wrong master password makes AES-GCM fail («OperationError») — say so instead of «İşlem tamamlanamadı».
    const opened = await openVaultKey(session.user, password, keys, prep.kdfSalt);
    await decryptAccount(opened.user, session.token, opened.vault, opened.privateKey);
    clearResetProgress(email, "mail");
  }

  async function login(email: string, password: string) {
    setBusy(t("auth.working"));
    try {
      await openWithPassword(email.trim().toLowerCase(), password);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "generic";
      pushToast({ text: errorText(settings.lang, code), tone: "error" });
      if (code === "account_missing") {
        setRegisterOffer(email.trim().toLowerCase());
        setOnboarding({ email: email.trim().toLowerCase(), step: "create", google: false });
      }
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function register(email: string, password: string, label?: string, color?: string) {
    if (!(await masterAllowed(password))) {
      pushToast({ text: t("err.weak") });
      throw new Error("weak");
    }
    const normalized = email.trim().toLowerCase();
    const { kdfSaltFor } = await import("@/lib/firebaseVault");
    const salt = await kdfSaltFor(normalized);
    const keys = await deriveKeys(password, salt);
    const rsa = await generateRsa();
    const publicKey = await exportPublic(rsa.publicKey);
    const encPriv = await wrapPrivate(rsa.privateKey, keys.vault);
    const code = generateRecoveryCode();
    const rec = await deriveKeys(code, salt, "recovery");
    const recPriv = await wrapPrivate(rsa.privateKey, rec.vault);
    let session: { token: string; user: PublicUser };
    try {
      session = await api<{ token: string; user: PublicUser }>("auth/register", {
      body: {
        email: normalized,
        kdfSalt: salt,
        authVerifier: keys.auth,
        recoveryVerifier: rec.auth,
        publicKey,
        encPriv,
        recPriv,
        displayLabel: label,
        avatarColor: color,
      },
    });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "generic";
      pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw error;
    }
    setRecovery(code);
    await decryptAccount(session.user, session.token, keys.vault, rsa.privateKey, true);
    await ensureEmailRecovery(normalized, rsa.privateKey, true);
    return code;
  }

  // v1.2.41 — invite sign-up with any e-mail provider: create the login, send the verification link, and once the
  // link is clicked redeem the code and create the vault (same keys as the e-mail sign-in, derived on this device).
  async function signupEmail(email: string, password: string, inviteCode: string): Promise<"verify" | "done"> {
    if (!(await masterAllowed(password))) throw new ApiError(400, "weak");
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new ApiError(400, "invalid-email");
    setBusy(t("auth.working"));
    try {
      setPendingInvite(inviteCode);
      const { kdfSaltFor, startEmailSignup } = await import("@/lib/firebaseVault");
      const keys = await deriveKeys(password, await kdfSaltFor(normalized));
      const started = await startEmailSignup(normalized, keys.auth, settings.lang).catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "email_in_use") throw new ApiError(409, "signup_in_use");
        throw error;
      });
      if (!started.verified) return "verify";
    } finally {
      setBusy("");
    }
    return (await finishEmailSignup(normalized, password)) ? "done" : "verify";
  }

  async function finishEmailSignup(email: string, password: string): Promise<boolean> {
    const { emailVerifiedNow } = await import("@/lib/firebaseVault");
    if (!(await emailVerifiedNow(email))) return false;
    setBusy(t("auth.working"));
    try {
      await register(email, password);
      assertAccountAdded(email);
      markTrusted2faDevice(email);
      setOnboarding(null);
      announceAddedAccount(email);
      return true;
    } finally {
      setBusy("");
    }
  }

  async function resendSignupEmail(email: string) {
    const { resendEmailVerification } = await import("@/lib/firebaseVault");
    await resendEmailVerification(email, settings.lang);
  }

  async function cancelSignup(email: string) {
    const { cancelEmailSignup } = await import("@/lib/firebaseVault");
    await cancelEmailSignup(email);
  }

  async function applyEkipAccount(email: string, privateKey: CryptoKey, live = false, opts: { background?: boolean } = {}) {
    const previousActive = activeRef.current;
    const session = ekipSession(email);
    if (!session) throw new Error("locked");
    const loaded = await readEkipItems(session);
    applyEkipStars(ekipAccountId(email), loaded.items);
    const accountId = ekipAccountId(email);
    const next: Account = {
      accountId,
      source: "ekip",
      user: {
        id: accountId,
        email,
        plan: "pro",
        isDemo: false,
        displayLabel: "Ekip Merkezi",
        avatarColor: "teal",
        alternateEmail: "",
        publicKey: session.pubs[email] || "",
        encPriv: { iv: "", ct: "" },
        recPriv: { iv: "", ct: "" },
        kdfSalt: "",
        role: session.isAdmin ? "admin" : "member",
        accountKind: "office",
        source: "ekip",
        devUnlock: true,
      },
      token: null,
      locked: false,
      vaultRaw: null,
      privateKey,
      items: loaded.items,
      folders: [],
      cats: loaded.cats,
      secrets: EMPTY_SECRETS,
      itemCount: loaded.items.length,
      sync: "idle",
      pendingTotp: false,
    };
    const mergedEkip = [...accountsRef.current.filter((account) => account.accountId !== accountId), next];
    accountsRef.current = mergedEkip;
    setAccounts((prev) => [...prev.filter((account) => account.accountId !== accountId), next]);
    if (opts.background) {
      if (previousActive) setActive((current) => current || previousActive);
    } else {
      setActive(accountId);
    }
    setPendingEkip(null);
    pendingEkipAuth.current = null;
    await idbSet("meta", accountId, { label: next.user.displayLabel, color: "teal", count: next.itemCount });
    rememberAccount({ accountId, email, label: next.user.displayLabel, color: "teal", source: "ekip", count: next.itemCount });
    void afterEkipLoaded(email, session.isAdmin, loaded.items).catch(() => undefined);
    if (live) {
      watchEkip(session, () => {
        void refresh(accountId);
      });
    }
  }

  async function connectEkip(opts: { email?: string; password?: string; google?: boolean }) {
    setBusy(t("auth.working"));
    try {
      const signed = await signInEkip(opts);
      if (await openEkipWithCloudKey(signed.email)) return signed.email;
      pendingEkipAuth.current = signed;
      setPendingEkip(ekipAccountId(signed.email));
      return signed.email;
    } catch (error) {
      const raw = error && typeof error === "object" && "code" in error && String((error as { code?: unknown }).code || "").startsWith("auth/")
        ? String((error as { code?: unknown }).code)
        : error instanceof Error ? error.message : "generic";
      let code = raw;
      if (raw.includes("google_cancelled")) code = "google_cancelled";
      else if (raw.includes("google_timeout")) code = "google_timeout";
      else if (raw.includes("google_failed")) code = "google_failed";
      else if (raw.includes("ekip_google_")) code = raw.slice(raw.indexOf("ekip_google_")).split(/[^a-z_]/)[0];
      else if (raw.includes("auth/unauthorized-domain")) code = "ekip_google_web";
      else if (raw.includes("auth/popup-closed-by-user") || raw.includes("auth/cancelled-popup-request")) code = "google_cancelled";
      else if (raw.includes("auth/popup-blocked")) code = "ekip_google_popup";
      else if (raw.includes("auth/invalid-credential") || raw.includes("auth/invalid-idp-response")) code = "ekip_auth";
      else if (raw.startsWith("auth/") || raw.startsWith("ekip_")) code = raw.startsWith("ekip_") ? raw : "ekip_auth";
      const message = errorText(settings.lang, code);
      pushToast({ text: message, tone: "error" });
      const wrapped = new Error(message);
      (wrapped as Error & { code?: string }).code = code;
      throw wrapped;
    } finally {
      setBusy("");
    }
  }

  async function unlockEkip(accountId: string, vaultPassword: string) {
    setBusy(t("auth.working"));
    try {
      const pending = pendingEkipAuth.current;
      const email = pending?.email || accountId.replace(/^ekip:/, "");
      if (!pending) throw new Error("ekip_auth");
      const session = await unlockEkipVault(email, vaultPassword, pending.db, pending.app, pending.auth);
      // v1.2.5: remember the Ekip private key (encrypted, IndexedDB) so the next app unlock opens Ekip too.
      const pkcs8 = (session as { pkcs8?: Uint8Array }).pkcs8;
      if (pkcs8 && pkcs8.length) {
        await saveEkipRemember(ekipAccountId(email), pkcs8).catch(() => undefined);
        await backupEkipKeyToCloud(email, pkcs8, true).catch(() => undefined);
        pkcs8.fill(0);
      }
      await applyEkipAccount(email, session.privateKey, true);
      void unlockSiblings(ekipAccountId(email));
    } catch (error) {
      pushToast({ text: errorText(settings.lang, error instanceof Error ? error.message : "generic") });
      throw error;
    } finally {
      setBusy("");
    }
  }

  // v1.2.9: Ekip vault setup from 169 PM (office accounts need no visit to Ekip Merkezi).
  async function ekipNeedsSetup(accountId: string) {
    const pending = pendingEkipAuth.current;
    const email = pending?.email || accountId.replace(/^ekip:/, "");
    if (!pending) return false;
    try { return !(await ekipVaultExists(pending.db, email)); } catch { return false; }
  }

  async function setupEkip(accountId: string, vaultPassword: string) {
    setBusy(t("auth.working"));
    try {
      const pending = pendingEkipAuth.current;
      const email = pending?.email || accountId.replace(/^ekip:/, "");
      if (!pending) throw new Error("ekip_auth");
      const { session, recoveryCode } = await setupEkipVault(email, vaultPassword, pending.db, pending.app, pending.auth);
      const pkcs8 = (session as { pkcs8?: Uint8Array }).pkcs8;
      if (pkcs8 && pkcs8.length) {
        await saveEkipRemember(ekipAccountId(email), pkcs8).catch(() => undefined);
        await backupEkipKeyToCloud(email, pkcs8, true).catch(() => undefined);
        pkcs8.fill(0);
      }
      await applyEkipAccount(email, session.privateKey, true);
      void unlockSiblings(ekipAccountId(email));
      return recoveryCode;
    } catch (error) {
      pushToast({ text: errorText(settings.lang, error instanceof Error ? error.message : "generic"), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function ekipAddOfficeAll(accountId: string) {
    const email = accountId.replace(/^ekip:/, "");
    const result = await addOfficeToAllRecords(email);
    pushToast({ text: settings.lang === "en" ? `Office accounts added to ${result.updated} records.` : `Ofis hesapları ${result.updated} kayda eklendi.` });
    return result;
  }

  async function withImportTimeout<T>(work: Promise<T>) {
    return Promise.race([
      work,
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new ApiError(504, "unavailable")), 30000)),
    ]);
  }

  function liveItems(account: Account) {
    return account.items.filter((item) => !item.deletedAt);
  }

  function duplicateCount(accountId: string) {
    const account = findAccount(accountId);
    if (!account) return 0;
    const seen = new Set<string>();
    let extra = 0;
    for (const item of liveItems(account)) {
      const key = exactFingerprint(item.data);
      if (seen.has(key)) extra++;
      else seen.add(key);
    }
    return extra;
  }

  async function purgeItem(account: Account, item: OpenItem) {
    if (account.source === "ekip") {
      await deleteEkipItem(account.user.email, item.id);
      return;
    }
    if (account.source === "demo") {
      patch(account.accountId, (row) => {
        const items = row.items.filter((entry) => entry.id !== item.id);
        return { ...row, items, sealedItems: items, itemCount: items.filter((entry) => !entry.deletedAt).length };
      });
      return;
    }
    if (!account.token) throw new ApiError(401, "locked");
    await withImportTimeout(api(`vault/items/${item.id}/purge`, { method: "DELETE", token: account.token }));
  }

  function startVaultJob(kind: VaultJobKind, accountId: string, total: number, label: string): VaultJob {
    if (vaultJobRef.current && vaultJobRef.current.accountId === accountId) {
      throw new ApiError(409, "job_in_progress");
    }
    const job = createVaultJob(kind, accountId, total, label);
    vaultJobRef.current = job;
    setVaultJob(job);
    return job;
  }

  function progressVaultJob(jobId: string, done: number, total: number, label?: string) {
    const next = updateVaultJobProgress(vaultJobRef.current, jobId, done, total, label);
    vaultJobRef.current = next;
    setVaultJob(next);
  }

  function endVaultJob(jobId: string) {
    if (vaultJobRef.current?.id === jobId) {
      vaultJobRef.current = null;
      setVaultJob(null);
    }
  }

  async function removeDuplicates(accountId: string, onProgress?: (done: number, total: number) => void) {
    const account = findAccount(accountId);
    if (!account || account.locked) throw new ApiError(423, "locked");
    const seen = new Set<string>();
    const extras: OpenItem[] = [];
    for (const item of liveItems(account)) {
      const key = exactFingerprint(item.data);
      if (seen.has(key)) extras.push(item);
      else seen.add(key);
    }
    const total = extras.length;
    if (!total) {
      onProgress?.(0, 0);
      return 0;
    }
    const labelFor = (done: number, n: number) => t("import.dupesProgress", { done, total: n });
    const job = startVaultJob("dedupe", account.accountId, total, labelFor(0, total));
    try {
      const report = (done: number, n: number) => {
        progressVaultJob(job.id, done, n, labelFor(done, n));
        onProgress?.(done, n);
      };
      if (account.source === "demo") {
        const dropIds = new Set(extras.map((item) => item.id));
        patch(account.accountId, (row) => {
          const remaining = row.items.filter((entry) => !dropIds.has(entry.id));
          return { ...row, items: remaining, sealedItems: remaining, itemCount: remaining.filter((entry) => !entry.deletedAt).length };
        });
        report(total, total);
        return total;
      }
      if (account.source === "ekip") {
        let done = 0;
        for (const item of extras) {
          await deleteEkipItem(account.user.email, item.id);
          done++;
          report(done, total);
        }
        await refresh(account.accountId);
        return total;
      }
      const { bulkDeleteItems } = await import("@/lib/firebaseVault");
      await bulkDeleteItems(
        account.user.email,
        extras.map((item) => ({ id: item.id, teamId: item.teamId })),
        report,
      );
      await refresh(account.accountId);
      return total;
    } finally {
      endVaultJob(job.id);
    }
  }

  // v1.2.17: delete records from the trash for good (selected ones, «empty trash», or the automatic clean-up).
  async function purgeTrash(accountId: string, ids?: string[], onProgress?: (done: number, total: number) => void) {
    const account = findAccount(accountId);
    if (!account || account.locked) return 0;
    const want = ids ? new Set(ids) : null;
    const targets = account.items.filter((item) => item.deletedAt && (!want || want.has(item.id)));
    const total = targets.length;
    if (!total) return 0;
    if (account.source === "demo" || account.source === "ekip") {
      let done = 0;
      for (const item of targets) { await purgeItem(account, item).catch(() => undefined); done++; onProgress?.(done, total); }
      if (account.source === "ekip") await refresh(account.accountId);
      return total;
    }
    const { bulkDeleteItems } = await import("@/lib/firebaseVault");
    await bulkDeleteItems(account.user.email, targets.map((item) => ({ id: item.id, teamId: item.teamId })), (d, n) => onProgress?.(d, n));
    await refresh(account.accountId);
    return total;
  }

  async function clearVaultItems(accountId: string, onProgress?: (done: number, total: number) => void) {
    const account = findAccount(accountId);
    if (!account || account.locked) throw new ApiError(423, "locked");
    const items = [...account.items];
    const total = items.length;
    if (!total) {
      onProgress?.(0, 0);
      return 0;
    }
    const labelFor = (done: number, n: number) => t("import.clearProgress", { done, total: n });
    const job = startVaultJob("clear", account.accountId, total, labelFor(0, total));
    try {
      const report = (done: number, n: number) => {
        progressVaultJob(job.id, done, n, labelFor(done, n));
        onProgress?.(done, n);
      };
      if (account.source === "demo") {
        let done = 0;
        const step = Math.max(1, Math.ceil(total / 4));
        for (let i = 0; i < total; i += step) {
          const drop = new Set(items.slice(i, i + step).map((item) => item.id));
          patch(account.accountId, (row) => {
            const remaining = row.items.filter((entry) => !drop.has(entry.id));
            return { ...row, items: remaining, sealedItems: remaining, itemCount: remaining.filter((entry) => !entry.deletedAt).length };
          });
          done = Math.min(total, i + step);
          report(done, total);
          if (done < total) await new Promise<void>((resolve) => window.setTimeout(resolve, 60));
        }
        return total;
      }
      if (account.source === "ekip") {
        let done = 0;
        for (const item of items) {
          await deleteEkipItem(account.user.email, item.id);
          done++;
          report(done, total);
        }
        await refresh(account.accountId);
        return total;
      }
      const { bulkDeleteItems } = await import("@/lib/firebaseVault");
      await bulkDeleteItems(
        account.user.email,
        items.map((item) => ({ id: item.id, teamId: item.teamId })),
        report,
      );
      await refresh(account.accountId);
      return total;
    } finally {
      endVaultJob(job.id);
    }
  }

  async function importEntries(accountId: string, entries: EntryData[], onProgress?: (done: number, total: number) => void) {
    const account = findAccount(accountId);
    if (!account || account.locked) throw new ApiError(423, "locked");
    const existing = new Set(liveItems(account).map((item) => importFingerprint(item.data)));
    const fresh: EntryData[] = [];
    let skipped = 0;
    for (const raw of entries) {
      const entry = normalizeEntry(raw);
      const key = importFingerprint(entry);
      if (existing.has(key)) {
        skipped++;
        continue;
      }
      existing.add(key);
      fresh.push(entry);
    }
    const total = fresh.length;
    if (!total) {
      onProgress?.(0, 0);
      return { saved: 0, skipped };
    }
    const labelFor = (done: number, n: number) => t("import.progress", { done, total: n });
    const job = startVaultJob("import", account.accountId, total, labelFor(0, total));
    try {
      const report = (done: number, n: number) => {
        progressVaultJob(job.id, done, n, labelFor(done, n));
        onProgress?.(done, n);
      };
      if (account.source === "ekip") {
        let saved = 0;
        for (const entry of fresh) {
          await saveEkipItem(account.user.email, entry);
          saved++;
          report(saved, total);
        }
        await refresh(account.accountId);
        return { saved, skipped };
      }
      if (account.source === "demo") {
        if (!account.privateKey) throw new ApiError(423, "locked");
        const items = [...account.items];
        let saved = 0;
        for (const entry of fresh) {
          items.push(await sealDemoItem(account.user.email, account.user.publicKey, account.privateKey, entry));
          saved++;
          report(saved, total);
          if (saved % 10 === 0 && saved < total) await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
        }
        patch(account.accountId, (row) => ({ ...row, items, sealedItems: items, itemCount: items.filter((item) => !item.deletedAt).length }));
        return { saved, skipped };
      }
      if (!account.token || !account.privateKey) throw new ApiError(423, "locked");
      const folders = [...account.folders];
      const recipients = await officeRecipients(account);
      const acl = recipients.map((peer) => ({ email: peer.email, permission: "edit" as const }));
      const encryptedItems: { iv: string; ct: string; wraps: Record<string, string>; expiresOn: string | null; acl: { email: string; permission: "edit" }[] }[] = [];
      for (let i = 0; i < fresh.length; i++) {
        const entry = fresh[i];
        const folderName = entry.fields.importedFolder;
        if (folderName) {
          let folder = folders.find((row) => row.name === folderName);
          if (!folder) {
            folder = { id: crypto.randomUUID(), name: folderName, parentId: null, icon: "folder", imported: true };
            folders.push(folder);
          }
          entry.folderId = folder.id;
        }
        const sealed = await sealItem(entry, recipients);
        encryptedItems.push({
          iv: sealed.iv,
          ct: sealed.ct,
          wraps: sealed.wraps,
          expiresOn: entry.fields.membership || null,
          acl,
        });
        if (i % 25 === 24) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      const { bulkUpsertItems } = await import("@/lib/firebaseVault");
      await bulkUpsertItems(account.user.email, encryptedItems, report);
      if (folders.length !== account.folders.length) await persistBlob({ ...account, folders }, "folders", folders);
      await refresh(account.accountId);
      return { saved: encryptedItems.length, skipped };
    } finally {
      endVaultJob(job.id);
    }
  }

  async function loginGoogle() {
    const desktop = Boolean(window.desktopBridge?.startGoogleSignIn);
    setGoogleWaiting(desktop);
    setBusy(desktop ? t("auth.googleWait") : t("auth.googleWorking"));
    let desktopTokens: { idToken: string; accessToken: string } | null = null;
    try {
      const { signInVaultGoogle, completeGoogleTokens } = await import("@/lib/firebaseVault");
      desktopTokens = window.desktopBridge?.startGoogleSignIn ? await window.desktopBridge.startGoogleSignIn() : null;
      setGoogleWaiting(false);
      setBusy(t("auth.googleWorking"));
      const google = desktopTokens
        ? await Promise.race([
            completeGoogleTokens(desktopTokens.idToken, desktopTokens.accessToken),
            new Promise<never>((_, reject) => window.setTimeout(() => reject(new ApiError(504, "google_step_timeout")), 12000)),
          ])
        : await Promise.race([
            signInVaultGoogle(),
            new Promise<never>((_, reject) => window.setTimeout(() => reject(new ApiError(504, "google_timeout")), 180000)),
          ]);
      setOnboarding({ email: google.email, step: google.needsSetup ? "create" : "unlock", google: true });
    } catch (error) {
      const raw = error instanceof ApiError ? error.code : error instanceof Error ? error.message : error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "generic";
      const code = raw.includes("google_cancelled")
        ? "google_cancelled"
        : raw.includes("google_step_")
          ? raw.slice(raw.indexOf("google_step_"))
          : raw.includes("google_timeout")
            ? "google_timeout"
            : raw.includes("google_failed")
              ? "google_failed"
              : raw.includes("permission-denied")
                ? "permission-denied"
                : ["access_requested", "access_pending", "invite_required", "invite_invalid", "invite_used", "invite_expired", "account_disabled"].includes(raw)
                  ? raw
                : desktopTokens
                  ? "google_step_credential"
                  : raw;
      // v1.2.45: the phone's own reason (e.g. "NoCredentialException") after the plain text, so a setup problem is not
      // mistaken for the user closing the sheet. Only the exception type and number: never a token or e-mail.
      const why = /\[([A-Za-z.]{3,80}(?: \d{1,6})?)\]/.exec(raw)?.[1]?.split(".").pop();
      if (code.startsWith("access_")) pushToast({ text: errorText(settings.lang, code) });
      else pushToast({ text: errorText(settings.lang, code) + (why && code.startsWith("google_") ? ` (${why})` : ""), tone: "error" });
      throw error;
    } finally {
      setGoogleWaiting(false);
      setBusy("");
    }
  }

  async function cancelGoogle() {
    await window.desktopBridge?.cancelGoogleSignIn?.();
  }

  function announceAddedAccount(email: string) {
    const beside = addedBesideExisting(
      accountsRef.current.map((row) => ({ accountId: row.accountId, email: row.user.email })),
      email,
    );
    setActive(email);
    if (beside) pushToast({ text: t("auth.accountAdded", { email }) });
  }

  function assertAccountAdded(email: string) {
    if (accountPresent(accountsRef.current, email)) return;
    const text = settings.lang === "en"
      ? "The vault could not be added on this device. Please try again."
      : "Kasa bu cihaza eklenemedi. Lütfen tekrar dene.";
    pushToast({ text, tone: "error" });
    throw new ApiError(500, "account_not_added");
  }

  async function unlockGoogle(password: string, bio = false) {
    if (!onboarding || onboarding.step !== "unlock") return;
    const email = onboarding.email;
    setBusy(t("auth.working"));
    try {
      if (!onboarding.google) {
        await openWithPassword(email, password);
      } else {
        const prep = await api<{ iterations: number; kdf: string; kdfSalt: string }>("auth/prepare", { body: { email } });
        if (prep.iterations !== 600000 || prep.kdf !== "pbkdf2-sha256") throw new Error("kdf_downgrade");
        const keys = await deriveKeys(password, prep.kdfSalt);
        const me = await api<{ user: PublicUser }>("me", { token: email });
        const opened = await openVaultKey(me.user, password, keys, prep.kdfSalt);
        await decryptAccount(opened.user, email, opened.vault, opened.privateKey);
        if (opened.vault === keys.vault) keepLoginInStep(email, keys.auth);
      }
      // Never leave onboarding unless the account is really in the list (otherwise the
      // first-run wizard would silently come back).
      assertAccountAdded(email);
      const waitingTotp = accountsRef.current.some((row) => accountPresent([row], email) && row.pendingTotp);
      if (bio && waitingTotp) {
        pendingBioEmailRef.current = email;
      } else if (bio && !waitingTotp) {
        pendingBioEmailRef.current = null;
        await enableBiometric(email).catch(() => {
          pushToast({
            text: settings.lang === "en"
              ? "Vault unlocked, but Windows Hello could not be enabled. You can enable it later in Settings."
              : "Kasa açıldı ancak Windows Hello etkinleştirilemedi. Daha sonra Ayarlar'dan etkinleştirebilirsin.",
          });
        });
      }
      setOnboarding(null);
      announceAddedAccount(email);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : vaultErrorCode(error, "invalid_credentials");
      pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function createVault(password: string, confirm: string, bio: boolean) {
    if (!onboarding || onboarding.step !== "create") return;
    const email = onboarding.email;
    if (password !== confirm) {
      pushToast({ text: t("auth.mismatch"), tone: "error" });
      throw new Error("mismatch");
    }
    setBusy(t("auth.working"));
    try {
      if (onboarding.google) {
        if (!(await masterAllowed(password))) throw new Error("weak");
        const { finishGoogleVault, kdfSaltFor } = await import("@/lib/firebaseVault");
        const salt = await kdfSaltFor(email);
        const keys = await deriveKeys(password, salt);
        const rsa = await generateRsa();
        const publicKey = await exportPublic(rsa.publicKey);
        const encPriv = await wrapPrivate(rsa.privateKey, keys.vault);
        const code = generateRecoveryCode();
        const rec = await deriveKeys(code, salt, "recovery");
        const recPriv = await wrapPrivate(rsa.privateKey, rec.vault);
        const session = await finishGoogleVault(email, {
          authVerifier: keys.auth,
          publicKey,
          encPriv,
          recPriv,
          recoveryVerifierHash: await sha256Hex(rec.auth),
        });
        setRecovery(code);
        await decryptAccount(session.user, session.token, keys.vault, rsa.privateKey, true);
        await ensureEmailRecovery(email, rsa.privateKey, true);
      } else {
        await register(email, password);
      }
      assertAccountAdded(email);
      markTrusted2faDevice(email);
      if (bio) await enableBiometric(email).catch(() => undefined);
      setOnboarding(null);
      announceAddedAccount(email);
    } catch (error) {
      const code = vaultErrorCode(error);
      pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function recover(email: string, code: string, nextPassword: string) {
    if (!(await masterAllowed(nextPassword))) {
      pushToast({ text: t("err.weak"), tone: "error" });
      throw new Error("weak");
    }
    const normalized = email.trim().toLowerCase();
    const prep = await api<{ kdfSalt: string; iterations: number }>("auth/prepare", { body: { email: normalized } });
    if (prep.iterations !== 600000) throw new Error("kdf_downgrade");
    const rec = await deriveKeys(code.trim(), prep.kdfSalt, "recovery");
    let session: { token: string; user: PublicUser };
    try {
      session = await api<{ token: string; user: PublicUser }>("auth/recover", { body: { email: normalized, recoveryVerifier: rec.auth } });
    } catch (error) {
      pushToast({ text: errorText(settings.lang, error instanceof ApiError ? error.code : "generic") });
      throw error;
    }
    const privateKey = await unwrapPrivate(session.user.recPriv, rec.vault);
    const { kdfSaltFor } = await import("@/lib/firebaseVault");
    const nextSalt = await kdfSaltFor(normalized);
    const next = await deriveKeys(nextPassword, nextSalt);
    const encPriv = await wrapPrivate(privateKey, next.vault);
    await api("auth/change-password", {
      token: session.token,
      body: { recoveryVerifier: rec.auth, newKdfSalt: nextSalt, newAuthVerifier: next.auth, newEncPriv: encPriv, keepRecovery: true },
    });
    await decryptAccount({ ...session.user, encPriv, kdfSalt: nextSalt }, session.token, next.vault, privateKey, true);
    await ensureEmailRecovery(normalized, privateKey, true);
  }

  function openReset(email = "", fromLink = false) {
    setResetOffer({ email: email.trim().toLowerCase(), oobCode: "", fromLink });
  }

  async function sendResetLink(email: string) {
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes("@")) {
      pushToast({ text: t("err.invalid_input"), tone: "error" });
      throw new Error("invalid_input");
    }
    setBusy(t("auth.resetSending"));
    try {
      const { sendVaultPasswordReset } = await import("@/lib/firebaseVault");
      await sendVaultPasswordReset(normalized, settings.lang === "en" ? "en" : "tr");
      saveResetProgress(normalized, { stage: "mail", at: Date.now() });
      pushToast({ text: t("auth.resetSent") });
    } catch (error) {
      pushToast({ text: errorText(settings.lang, error instanceof ApiError ? error.code : "reset_send_failed"), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function googleSessionForReset(email: string) {
    const { signInVaultGoogle, completeGoogleTokens } = await import("@/lib/firebaseVault");
    const desktopTokens = window.desktopBridge?.startGoogleSignIn ? await window.desktopBridge.startGoogleSignIn() : null;
    const google = desktopTokens
      ? await Promise.race([
          completeGoogleTokens(desktopTokens.idToken, desktopTokens.accessToken),
          new Promise<never>((_, reject) => window.setTimeout(() => reject(new ApiError(504, "google_step_timeout")), 12000)),
        ])
      : await Promise.race([
          signInVaultGoogle(),
          new Promise<never>((_, reject) => window.setTimeout(() => reject(new ApiError(504, "google_timeout")), 180000)),
        ]);
    if (email && google.email !== email.trim().toLowerCase()) throw new ApiError(401, "reset_email_mismatch");
    if (google.needsSetup) throw new ApiError(404, "not_found");
    return google.email;
  }

  async function verifyResetLink(email: string, linkPassword: string) {
    setBusy(t("auth.working"));
    try {
      const { openVaultResetWithLinkPassword } = await import("@/lib/firebaseVault");
      const verified = await openVaultResetWithLinkPassword(email, linkPassword);
      // v1.2.67: the new master password is chosen right now, before the 1-hour wait (which starts when it is saved)
      setResetOffer({ email: verified, oobCode: "", verified: true, undo: resetOffer?.undo });
      pushToast({ text: t("auth.resetVerified") });
      return verified;
    } catch (error) {
      const raw = error instanceof ApiError ? error.code : "invalid_credentials";
      const wrong = /invalid-credential|wrong-password|invalid_credentials|user-not-found/.test(raw);
      pushToast({ text: wrong ? (settings.lang === "en" ? "That temporary password did not work. Type the one you chose on the email page." : "Bu geçici şifre tutmadı. E-postadaki sayfada belirlediğin şifreyi yaz.") : errorText(settings.lang, raw), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function verifyResetGoogle(email: string) {
    setGoogleWaiting(Boolean(window.desktopBridge?.startGoogleSignIn));
    setBusy(window.desktopBridge?.startGoogleSignIn ? t("auth.googleWait") : t("auth.googleWorking"));
    try {
      const verified = await googleSessionForReset(email);
      setResetOffer({ email: verified, oobCode: resetOffer?.oobCode || "", verified: true, undo: resetOffer?.undo });
      return verified;
    } catch (error) {
      const raw = error instanceof ApiError ? error.code : error instanceof Error ? error.message : "google_failed";
      pushToast({ text: errorText(settings.lang, raw.includes("google_step_") ? raw.slice(raw.indexOf("google_step_")) : raw), tone: "error" });
      throw error;
    } finally {
      setGoogleWaiting(false);
      setBusy("");
    }
  }

  async function finishEmailReset(email: string, password: string, confirm: string, oobCode = "") {
    if (password !== confirm) {
      pushToast({ text: t("auth.mismatch"), tone: "error" });
      throw new Error("mismatch");
    }
    if (!(await masterAllowed(password))) {
      pushToast({ text: t("err.weak"), tone: "error" });
      throw new Error("weak");
    }
    setBusy(t("auth.working"));
    let normalized = email.trim().toLowerCase();
    try {
      const { acceptVaultResetCode, readEmailRecoveryOn, setResetLoginPassword, kdfSaltFor } = await import("@/lib/firebaseVault");
      if (oobCode) {
        normalized = await acceptVaultResetCode(oobCode);
        setResetOffer({ email: normalized, oobCode: "", verified: true }); // the link works only once
      }
      // Without the recovery copy the reset can never finish: say so now, before the sign-in password changes, not after the wait.
      if ((await readEmailRecoveryOn(normalized)) === false) throw new ApiError(404, "email_recovery_missing");
      const next = await deriveKeys(password, await kdfSaltFor(normalized));
      await setResetLoginPassword(normalized, next.auth);
      // v1.2.55: the rules open the key copy only 1 hour after a reset request (the account's devices can cancel it).
      const waitUntil = await resetGate(normalized);
      if (waitUntil) {
        setResetOffer({ email: normalized, oobCode: "", verified: true, waitUntil, saved: true });
        return;
      }
      const done = await completeReset(normalized, next);
      await decryptAccount(done.user, done.token, done.vault, done.privateKey, true);
      setResetOffer(null);
      setOnboarding(null);
    } catch (error) {
      const code = error instanceof Error && error.message === "weak" ? "weak" : vaultErrorCode(error);
      if (code === "reset_verify_again") setResetOffer({ email: normalized, oobCode: "" });
      pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  /** The last step of an e-mail reset, once the wait is over: the vault key gets wrapped with the new master password. */
  async function completeReset(email: string, next: { auth: string; vault: string }) {
    const { readEmailRecovery, applyEmailMasterReset, cancelResetRequest } = await import("@/lib/firebaseVault");
    const backup = await readEmailRecovery(email);
    if (!backup) throw new ApiError(404, "email_recovery_missing");
    const privateKey = await unwrapPrivate(backup.encPrivForEmailRecovery, backup.recoveryKeyB64);
    const encPriv = await wrapPrivate(privateKey, next.vault);
    const session = await applyEmailMasterReset(email, next.auth, encPriv);
    await ensureEmailRecovery(email, privateKey, true);
    // v1.2.52: the account's other devices show a warning (DeviceWatch).
    await api("events", { method: "POST", token: session.token, body: { type: "master_reset", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
    // The biometric copy was made with the old master password; on the phone it is set up again right after this.
    await clearBioWrap(email);
    await phoneBioRemove(email);
    await cancelResetRequest(email).catch(() => undefined);
    clearResetProgress(email);
    return { user: session.user, token: session.token, vault: next.vault, privateKey };
  }

  /** v1.2.55: 0 = the reset may go on now; otherwise the time (ms) from which it may. Starts a request when none is open. */
  async function resetGate(email: string): Promise<number> {
    const { readResetRequest, createResetRequest, RESET_WAIT_MS, RESET_OPEN_MS } = await import("@/lib/firebaseVault");
    const now = Date.now();
    let row = await readResetRequest(email);
    if (!row || now > row.atMs + RESET_OPEN_MS - 60_000) {
      row = await createResetRequest(email, describeDevice().name, deviceId());
    }
    const ready = row.atMs + RESET_WAIT_MS + 30_000; // a little margin for the clock of this device
    if (now >= ready) return 0;
    saveResetProgress(email, { stage: "waiting", at: row.atMs, waitUntil: ready });
    return ready;
  }

  function openUndoReset(email: string) {
    setResetOffer({ email: email.trim().toLowerCase(), oobCode: "", undo: true });
  }

  /** «Geri al»: within 24 hours of an e-mail reset, the old master password opens the vault again. */
  async function undoEmailReset(email: string, oldPassword: string) {
    const normalized = email.trim().toLowerCase();
    setBusy(t("auth.working"));
    try {
      const { readPrevMaster, undoEmailMasterReset } = await import("@/lib/firebaseVault");
      const prev = await readPrevMaster(normalized);
      if (!prev) throw new ApiError(404, "undo_missing");
      const old = await deriveKeys(oldPassword, prev.kdfSalt);
      let privateKey: CryptoKey;
      try { privateKey = await unwrapPrivate(prev.encPriv, old.vault); } catch { throw new ApiError(401, "wrong_master"); }
      const session = await undoEmailMasterReset(normalized, old.auth, prev);
      await ensureEmailRecovery(normalized, privateKey, true);
      await api("events", { method: "POST", token: session.token, body: { type: "master_reset_undone", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
      await clearBioWrap(normalized);
      await phoneBioRemove(normalized);
      await decryptAccount(session.user, session.token, old.vault, privateKey, true);
      clearResetProgress(normalized);
      setResetOffer(null);
      setOnboarding(null);
      pushToast({ text: t("auth.undoDone") });
    } catch (error) {
      pushToast({ text: errorText(settings.lang, error instanceof ApiError ? error.code : "generic"), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function cancelPendingReset(email: string) {
    const account = findAccount(email);
    const { cancelResetRequest } = await import("@/lib/firebaseVault");
    await cancelResetRequest(email);
    clearResetProgress(email);
    if (account?.token) await api("events", { method: "POST", token: account.token, body: { type: "reset_cancelled", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
    pushToast({ text: t("auth.resetCancelled") });
  }

  async function seed(email: string, which: "personal" | "work") {
    let account = accountsRef.current.find((row) => row.user.email === email);
    for (let i = 0; i < 20 && (!account?.privateKey || !account.token); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      account = accountsRef.current.find((row) => row.user.email === email);
    }
    if (!account?.privateKey || !account.token) throw new Error("seed_account");
    const entries = sampleVault(which);
    const items = [];
    for (const draft of entries) {
      const sealed = await sealItem(draft, [{ email, publicKey: account.user.publicKey }]);
      items.push({
        iv: sealed.iv,
        ct: sealed.ct,
        wraps: sealed.wraps,
        expiresOn: draft.expiresOnSafe() || (draft.logins[0] && !draft.logins[0].neverExpires ? draft.logins[0].expiresOn : null),
        acl: [{ email, permission: "edit" }],
      });
    }
    await api("vault/items/batch", { token: account.token, body: { items } });
    await refresh(email);
  }

  async function openDemoAccount(email: string, password: string, label: string, color: string, which: "personal" | "work") {
    const salt = randomB64(16);
    const keys = await deriveKeys(password, salt);
    const rsa = await generateRsa();
    const publicKey = await exportPublic(rsa.publicKey);
    const encPriv = await wrapPrivate(rsa.privateKey, keys.vault);
    const items: OpenItem[] = [];
    for (const draft of sampleVault(which)) items.push(await sealDemoItem(email, publicKey, rsa.privateKey, draft));
    const account: Account = {
      accountId: email,
      source: "demo",
      user: {
        id: email,
        email,
        plan: "pro",
        isDemo: true,
        displayLabel: label,
        avatarColor: color,
        alternateEmail: "",
        publicKey,
        encPriv,
        recPriv: encPriv,
        kdfSalt: salt,
        role: "member",
        accountKind: which === "work" ? "office" : "personal",
        source: "local",
        devUnlock: false,
      },
      token: null,
      locked: false,
      vaultRaw: keys.vault,
      privateKey: rsa.privateKey,
      items,
      sealedItems: items,
      folders: [],
      cats: loadCachedCategories(email),
      secrets: EMPTY_SECRETS,
      itemCount: items.length,
      sync: "idle",
      pendingTotp: false,
    };
    setAccounts((prev) => [...prev.filter((row) => row.accountId !== email), account]);
    return account;
  }

  refreshRef.current = (id: string) => refresh(id);
  async function refresh(id: string) {
    lastRefreshAt.current = Date.now();
    const account = findAccount(id);
    if (!account || account.locked) return;
    if (account.source === "demo") return;
    if (account.source === "ekip") {
      if (!account.privateKey) return;
      patch(account.accountId, (row) => ({ ...row, sync: "syncing" }));
      try {
        await applyEkipAccount(account.user.email, account.privateKey);
      } catch {
        patch(account.accountId, (row) => ({ ...row, sync: "offline" }));
      }
      return;
    }
    if (!account.token || !account.privateKey || !account.vaultRaw) return;
    patch(account.accountId, (row) => ({ ...row, sync: "syncing" }));
    try {
      await decryptAccount(account.user, account.token, account.vaultRaw, account.privateKey, true);
    } catch {
      patch(account.accountId, (row) => ({ ...row, sync: "offline" }));
    }
  }

  // ---- v1.2.31: the Ekip Merkezi key follows the 169 account (same e-mail) to every device ----
  const ekipCloudFlag = (email: string) => `pm169.ekipCloud.${email.trim().toLowerCase()}`;

  /** Seal this device's Ekip key for the unlocked 169 account with the same e-mail (once per device unless forced). */
  async function backupEkipKeyToCloud(emailRaw: string, pkcs8: Uint8Array, force = false) {
    const email = emailRaw.trim().toLowerCase();
    const owner = accountsRef.current.find((row) => row.source !== "ekip" && !row.user.isDemo && row.user.email.toLowerCase() === email && !row.locked && row.token);
    if (!owner?.token || !owner.user.publicKey) return;
    try { if (!force && localStorage.getItem(ekipCloudFlag(email)) === "1") return; } catch { /* storage off: just write */ }
    const box = await sealEkipKey(pkcs8, owner.user.publicKey, email);
    await api("blobs/" + EKIP_CLOUD_BLOB, { method: "PUT", token: owner.token, body: box });
    try { localStorage.setItem(ekipCloudFlag(email), "1"); } catch { /* ignore */ }
  }

  /** After a 169 account opens: upload this device's Ekip key, or bring the cloud copy to a new device. */
  async function syncEkipCloudKey(user: PublicUser, token: string, privateKey: CryptoKey) {
    if (user.isDemo) return;
    const email = user.email.trim().toLowerCase();
    const ekipId = ekipAccountId(email);
    if (await hasEkipRemember(ekipId).catch(() => false)) {
      let flagged = false;
      try { flagged = localStorage.getItem(ekipCloudFlag(email)) === "1"; } catch { /* ignore */ }
      if (flagged) return;
      const pkcs8 = await loadEkipRemember(ekipId).catch(() => null);
      if (!pkcs8) return;
      try { await backupEkipKeyToCloud(email, pkcs8); } finally { pkcs8.fill(0); }
      return;
    }
    if (accountsRef.current.some((row) => row.accountId === ekipId && !row.locked)) return;
    const res = await api<{ blob: { iv: string; ct: string } | null }>("blobs/" + EKIP_CLOUD_BLOB, { token }).catch(() => ({ blob: null }));
    if (!res.blob) return;
    const pkcs8 = await openEkipKey(res.blob, privateKey, email);
    try {
      // This device may still hold an Ekip Firebase sign-in: then no step at all.
      const session = await restoreEkipVault(email, pkcs8);
      await saveEkipRemember(ekipId, pkcs8).catch(() => undefined);
      try { localStorage.setItem(ekipCloudFlag(email), "1"); } catch { /* ignore */ }
      await applyEkipAccount(email, session.privateKey, true, { background: true });
      pkcs8.fill(0);
    } catch {
      ekipCloudKeyRef.current?.pkcs8.fill(0);
      ekipCloudKeyRef.current = { email, pkcs8 };
      setEkipCloudOffer(email);
    }
  }

  /** The Ekip key already sits in this person's open 169 vault: no second vault password. */
  async function openEkipWithCloudKey(email: string) {
    const owner = accountsRef.current.find((row) => row.source !== "ekip" && !row.locked && row.token && row.privateKey && row.user.email.trim().toLowerCase() === email);
    if (!owner?.token || !owner.privateKey) return false;
    let pkcs8: Uint8Array | null = null;
    try {
      const res = await api<{ blob: { iv: string; ct: string } | null }>("blobs/" + EKIP_CLOUD_BLOB, { token: owner.token });
      if (!res.blob) return false;
      pkcs8 = await openEkipKey(res.blob, owner.privateKey, email);
      const session = await restoreEkipVault(email, pkcs8);
      await applyEkipAccount(email, session.privateKey, true);
      await saveEkipRemember(ekipAccountId(email), pkcs8).catch(() => undefined);
      try { localStorage.setItem(ekipCloudFlag(email), "1"); } catch { /* ignore */ }
      dismissEkipCloudOffer();
      return true;
    } catch {
      return false; // falls back to the Ekip vault password
    } finally {
      pkcs8?.fill(0);
    }
  }

  async function connectEkipFromCloud() {
    const held = ekipCloudKeyRef.current;
    if (!held) { setEkipCloudOffer(null); return; }
    setBusy(t("auth.working"));
    try {
      const signed = await signInEkip({ google: true, email: held.email });
      if (signed.email !== held.email) {
        await signOutEkip(signed.email).catch(() => undefined);
        throw new Error("ekip_cloud_mismatch");
      }
      const session = await restoreEkipVault(held.email, held.pkcs8);
      await saveEkipRemember(ekipAccountId(held.email), held.pkcs8).catch(() => undefined);
      try { localStorage.setItem(ekipCloudFlag(held.email), "1"); } catch { /* ignore */ }
      await applyEkipAccount(held.email, session.privateKey, true);
      held.pkcs8.fill(0);
      ekipCloudKeyRef.current = null;
      setEkipCloudOffer(null);
      pushToast({ text: settings.lang === "en" ? "Ekip Merkezi is connected on this device." : "Ekip Merkezi bu cihazda bağlandı." });
    } catch (error) {
      const raw = error instanceof Error ? error.message : String((error as { code?: unknown })?.code || "generic");
      const text = raw === "ekip_cloud_mismatch"
        ? (settings.lang === "en" ? `Choose the Google account ${held.email}.` : `Google'da ${held.email} hesabını seç.`)
        : errorText(settings.lang, raw.includes("google_cancelled") || raw.includes("popup-closed") ? "google_cancelled" : raw.includes("google_timeout") ? "google_timeout" : raw.startsWith("ekip_") ? raw : "google_failed");
      pushToast({ text, tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  function dismissEkipCloudOffer() {
    ekipCloudKeyRef.current?.pkcs8.fill(0);
    ekipCloudKeyRef.current = null;
    setEkipCloudOffer(null);
  }

  // ---- v1.2.32: Ekip employees / office records ----
  function ekipAccessRevoked(error: unknown) {
    const code = String((error as { code?: unknown })?.code || (error instanceof Error ? error.message : ""));
    return code.includes("permission-denied");
  }

  /** Ekip Merkezi refused this e-mail (left / archived / no vault access): drop the office link on this device; the personal vault stays. */
  async function dropEkipAccess(emailRaw: string) {
    const email = emailRaw.trim().toLowerCase();
    const ekipId = ekipAccountId(email);
    await signOutEkip(email).catch(() => undefined);
    await clearEkipRemember(ekipId).catch(() => undefined);
    await wipeAccount(ekipId).catch(() => undefined);
    forgetAccount(ekipId);
    try { localStorage.removeItem(ekipCloudFlag(email)); } catch { /* ignore */ }
    const owner = accountsRef.current.find((row) => row.source !== "ekip" && row.user.email.toLowerCase() === email && row.token);
    if (owner?.token) await api("blobs/" + EKIP_CLOUD_BLOB, { method: "DELETE", token: owner.token }).catch(() => undefined);
    accountsRef.current = accountsRef.current.filter((row) => row.accountId !== ekipId);
    setAccounts((prev) => prev.filter((row) => row.accountId !== ekipId));
    setActive((current) => (current === ekipId ? null : current));
    pushToast({ text: settings.lang === "en" ? "Your Ekip Merkezi access was closed; office records were removed from this device." : "Ekip Merkezi erişimin kapatıldı; ofis kayıtları bu cihazdan kaldırıldı." });
  }

  // Only an Ekip employee's OWN personal vault is checked (someone else's account on a shared computer is left alone).
  const ekipLinkedFlag = (email: string) => `pm169.ekipLinked.${email.trim().toLowerCase()}`;
  function wasEkipLinked(email: string) {
    try { return localStorage.getItem(ekipLinkedFlag(email)) === "1"; } catch { return false; }
  }

  async function afterEkipLoaded(email: string, isAdmin: boolean, items: OpenItem[]) {
    try { localStorage.setItem(ekipLinkedFlag(email), "1"); } catch { /* ignore */ }
    rememberOfficeFp(await officeFingerprints(items.filter((item) => !item.deletedAt).map((item) => item.data)));
    for (const row of accountsRef.current) {
      if (row.source !== "ekip" && row.source !== "demo" && !row.locked && !mayKeepOfficeRecords(row.user.email)) await guardPersonalVault(row.user.email).catch(() => undefined);
    }
    if (isAdmin) await syncEmployeesToAllowlist(email).catch(() => undefined);
  }

  const guardRunning = useRef(new Set<string>());
  /** Permanently delete office records an employee copied into a personal vault (decided by the owner). */
  async function guardPersonalVault(accountId: string) {
    if (guardRunning.current.has(accountId)) return;
    const account = accountsRef.current.find((row) => row.accountId === accountId);
    if (!account || account.locked || account.source === "ekip" || account.source === "demo" || mayKeepOfficeRecords(account.user.email)) return;
    if (!wasEkipLinked(account.user.email)) return;
    const fp = readOfficeFp();
    if (!fp.size) return;
    guardRunning.current.add(accountId);
    try {
      // v1.2.33: only office LOGINS go. A record that also holds the employee's own logins keeps them (and its notes,
      // fields): the office logins are stripped and the record re-saved. Whole record removed only if nothing of theirs is left.
      const copies: OpenItem[] = [];
      const strips: { item: OpenItem; data: EntryData }[] = [];
      for (const item of account.items) {
        const plan = await planOfficeCleanup(item.data, fp);
        if (plan === "delete") copies.push(item);
        else if (plan !== "keep") strips.push({ item, data: plan.strip });
      }
      if (!copies.length && !strips.length) return;
      if (copies.length) {
        const { bulkDeleteItems } = await import("@/lib/firebaseVault");
        await bulkDeleteItems(account.user.email, copies.map((item) => ({ id: item.id, teamId: item.teamId })));
      }
      let stripped = 0;
      if (account.token) {
        for (const { item, data } of strips) {
          try {
            const next = normalizeEntry({ ...data, modifiedAt: new Date().toISOString() });
            const sealed = await sealItem(next, [{ email: account.user.email, publicKey: account.user.publicKey }], item.aesKey);
            await api(`vault/items/${item.id}`, { method: "PATCH", token: account.token, body: { iv: sealed.iv, ct: sealed.ct, wraps: { ...item.wraps, ...sealed.wraps }, expiresOn: item.expiresOn, baseRevision: item.revision } });
            stripped++;
          } catch { /* conflict: next unlock tries again */ }
        }
      }
      const en = settings.lang === "en";
      const parts: string[] = [];
      if (copies.length) parts.push(en ? `${copies.length} office record(s) removed` : `${copies.length} ofis kaydı kaldırıldı`);
      if (stripped) parts.push(en ? `office logins taken out of ${stripped} record(s) (your own logins kept)` : `${stripped} kayıttan ofis girişleri çıkarıldı (kendi girişlerin duruyor)`);
      pushToast({ text: `${parts.join(", ")}. ${en ? "Office logins stay only in Ekip Merkezi." : "Ofis girişleri yalnız Ekip Merkezi'nde tutulur."}`, tone: "error" });
      await refresh(account.accountId);
    } finally {
      guardRunning.current.delete(accountId);
    }
  }

  /** Ekip admin open: every active Ekip employee with vault access may open a personal 169 vault (once a day per device). */
  async function syncEmployeesToAllowlist(ekipEmail: string) {
    const stamp = `pm169.ekipStaffSync.${new Date().toISOString().slice(0, 10)}`;
    try { if (localStorage.getItem(stamp) === "1") return; } catch { /* ignore */ }
    const admin = accountsRef.current.find((row) => row.source !== "ekip" && row.source !== "demo" && !row.locked && row.token && isAllowlistAdmin(row.user.email));
    if (!admin?.token) return;
    const staff = (await listEkipEmployees(ekipEmail)).filter(ekipEmployeeHasVault).map((emp) => String(emp.email));
    if (!staff.length) return;
    const current = await api<{ members: { email: string }[] }>("office/members", { token: admin.token });
    const known = new Set(current.members.map((row) => row.email.toLowerCase()));
    for (const email of staff) {
      if (known.has(email) || !email.includes("@")) continue;
      await api("office/members", { token: admin.token, body: { email, role: "member", accountKind: "personal" } }).catch(() => undefined);
    }
    try { localStorage.setItem(stamp, "1"); } catch { /* ignore */ }
  }

  // ---- v1.2.5: unified single unlock for all linked accounts on this device ----
  const siblingRunRef = useRef(false);

  async function unlockRememberedEkip(accountId: string): Promise<boolean> {
    const email = accountId.replace(/^ekip:/, "").toLowerCase();
    const pkcs8 = await loadEkipRemember(accountId).catch(() => null);
    if (!pkcs8) return false;
    try {
      const session = await restoreEkipVault(email, pkcs8);
      await backupEkipKeyToCloud(email, pkcs8).catch(() => undefined);
      await applyEkipAccount(email, session.privateKey, true, { background: true });
      return true;
    } catch (error) {
      if (ekipAccessRevoked(error)) await dropEkipAccess(email).catch(() => undefined);
      return false;
    } finally {
      pkcs8.fill(0);
    }
  }

  async function unlockRememberedSibling(accountId: string): Promise<boolean> {
    const account = accountsRef.current.find((row) => row.accountId === accountId);
    if (!account || !account.locked) return false;
    if (account.source === "ekip") return unlockRememberedEkip(accountId);
    if (account.source === "demo") return false;
    try {
      const remembered = await unlockDevice(accountId);
      if (!remembered) return false;
      const me = await api<{ user: PublicUser }>("me", { token: remembered.token });
      const privateKey = await unwrapPrivate(me.user.encPriv, remembered.vaultRaw);
      // Device-remembered key was created by a previous full unlock on this device: no second 2FA prompt.
      await decryptAccount(me.user, remembered.token, remembered.vaultRaw, privateKey, true, { background: true });
      const after = accountsRef.current.find((row) => row.accountId === accountId || row.user.email === me.user.email);
      return Boolean(after && !after.locked);
    } catch {
      return false;
    }
  }

  /** After any successful unlock, silently open every other locked account this device remembers. */
  async function unlockSiblings(primaryId: string) {
    if (siblingRunRef.current) return;
    siblingRunRef.current = true;
    try {
      const locked = accountsRef.current.filter((row) => row.locked && !row.pendingTotp && row.accountId !== primaryId && row.source !== "demo");
      if (!locked.length) return;
      const remembered: string[] = [];
      for (const row of locked) {
        if (row.source === "ekip") {
          if (await hasEkipRemember(row.accountId).catch(() => false)) remembered.push(row.accountId);
        } else if (await unlockDevice(row.accountId).catch(() => null)) {
          remembered.push(row.accountId);
        }
      }
      const ids = siblingIdsToUnlock(accountsRef.current, primaryId, remembered);
      if (!ids.length) return;
      const keepActive = activeRef.current;
      await unlockSiblingsSettled(ids, unlockRememberedSibling);
      if (keepActive) setActive(keepActive);
    } catch {
      /* sibling failures never break the primary unlock */
    } finally {
      siblingRunRef.current = false;
    }
  }

  function cancelPendingEkip() {
    const pending = pendingEkipAuth.current;
    resetPendingEkip(pendingEkipAuth);
    setPendingEkip(null);
    if (pending) {
      // Drop a fresh Ekip sign-in that was never unlocked, unless this device remembers that Ekip vault.
      void hasEkipRemember(ekipAccountId(pending.email)).then((remembered) => {
        if (!remembered) return signOutEkip(pending.email);
        return undefined;
      }).catch(() => undefined);
    }
  }

  function lock(id: string) {
    const account = findAccount(id);
    if (!account) return;
    if (account.source === "ekip") void lockEkip(account.user.email);
    if (account.token) void api("session/lock", { token: account.token, body: { locked: true } }).catch(() => undefined);
    patch(account.accountId, lockedCopy);
    if (settings.notifications.autoLock) pushToast({ text: t("toast.locked") });
  }

  function lockAll() {
    for (const account of accountsRef.current) lock(account.accountId);
    // v1.2.5: next unlock lands on Favoriler / Hızlı Erişim.
    setView("quick");
    setQuery("");
  }

  /** Wipes the cloud vault, keys and sign-in of one account for good. Google accounts confirm with Google once more. */
  async function deleteAccount(accountId: string, password: string) {
    const account = findAccount(accountId);
    if (!account?.token || account.source === "ekip") return;
    setBusy(t("auth.working"));
    try {
      const keys = await deriveKeys(password, account.user.kdfSalt);
      await unwrapPrivate(account.user.encPriv, keys.vault).catch(() => { throw new ApiError(401, "wrong_master"); });
      const wipe = () => api("account", { method: "DELETE", token: account.token!, body: { authVerifier: keys.auth } });
      try {
        await wipe();
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "reauth_google") throw error;
        await googleSessionForReset(account.user.email);
        await wipe();
      }
      await logout(account.accountId);
      pushToast({ text: t("set.deleted") });
    } catch (error) {
      const raw = error instanceof ApiError ? error.code : error instanceof Error ? error.message : "generic";
      pushToast({ text: errorText(settings.lang, raw.includes("google_cancelled") ? "google_cancelled" : raw), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function logout(id: string) {
    const account = findAccount(id);
    if (!account) return;
    if (account.source === "ekip") await signOutEkip(account.user.email);
    if (account.token) await api("auth/logout", { token: account.token, body: {} }).catch(() => undefined);
    await wipeAccount(account.accountId);
    forgetAccount(account.accountId);
    clearTrusted2faDevice(account.user.email || account.accountId);
    clearTrusted2faDevice(account.accountId);
    setAccounts((prev) => prev.filter((row) => row.accountId !== account.accountId));
    setActive((current) => (current === account.accountId ? null : current));
  }

  // v1.2.24: «open as soon as the right password is typed». A quiet check that only uses the account's own wrapped key:
  // no sign-in attempt, nothing counted as a failed try (the 5-try limit is untouched), nothing changed on failure.
  // The wrapped key is read once (from memory, or with the still-valid saved session) and kept for this lock screen.
  const quickKeyRef = useRef(new Map<string, { salt: string; encPriv: PublicUser["encPriv"] }>());
  async function quickCheckMaster(accountId: string, password: string): Promise<boolean> {
    const account = findAccount(accountId);
    if (!account || account.source === "ekip" || password.length < 4) return false;
    let k = quickKeyRef.current.get(account.accountId);
    if (!k && account.user.encPriv?.ct && account.user.kdfSalt) k = { salt: account.user.kdfSalt, encPriv: account.user.encPriv };
    if (!k && account.source !== "demo") {
      try {
        const me = await api<{ user: PublicUser }>("me", { token: account.user.email.trim().toLowerCase() });
        if (me?.user?.encPriv?.ct && me.user.kdfSalt) k = { salt: me.user.kdfSalt, encPriv: me.user.encPriv };
      } catch { return false; }
    }
    if (!k) return false;
    quickKeyRef.current.set(account.accountId, k);
    const keys = await deriveKeys(password, k.salt).catch(() => null);
    if (!keys) return false;
    if (await unwrapPrivate(k.encPriv, keys.vault).then(() => true, () => false)) return true;
    // v1.2.67: the master password may have changed on another device since this copy was taken (unlockPassword asks the server too)
    if (account.source === "demo") return false;
    const fresh = await api<{ user: PublicUser }>("me", { token: account.user.email.trim().toLowerCase() }).catch(() => null);
    if (!fresh?.user?.encPriv?.ct || !fresh.user.kdfSalt || fresh.user.encPriv.iv === k.encPriv.iv) return false;
    quickKeyRef.current.set(account.accountId, { salt: fresh.user.kdfSalt, encPriv: fresh.user.encPriv });
    const again = fresh.user.kdfSalt === k.salt ? keys : await deriveKeys(password, fresh.user.kdfSalt);
    return unwrapPrivate(fresh.user.encPriv, again.vault).then(() => true, () => false);
  }

  async function unlockPassword(email: string, password: string) {
    setBusy(t("auth.working"));
    try {
      const account = findAccount(email);
      if (account?.source === "ekip") {
        await unlockEkip(account.accountId, password);
        return;
      }
      if (account?.source === "demo") {
        const keys = await deriveKeys(password, account.user.kdfSalt);
        const privateKey = await unwrapPrivate(account.user.encPriv, keys.vault).catch(() => { throw new ApiError(401, "wrong_master"); });
        const items: OpenItem[] = [];
        for (const row of account.sealedItems || []) {
          const opened = await openItem(row.iv, row.ct, row.wraps, account.user.email, privateKey);
          items.push({ ...row, data: opened.data, aesKey: opened.aesKey, ownerEmail: account.user.email, via: [account.user.email] });
        }
        patch(account.accountId, (row) => ({ ...row, locked: false, vaultRaw: keys.vault, privateKey, items, itemCount: items.filter((item) => !item.deletedAt).length }));
        return;
      }
      const memoryReady = Boolean(account?.token && account.user.encPriv?.ct);
      if (memoryReady && account) {
        // v1.2.67: the copy in memory is from the last unlock. If the master password was changed or reset on another device
        // meanwhile, that copy refused the new password (and still took the old one) until the app was restarted. Ask the
        // server first; the copy in memory counts only when the server cannot be reached.
        let user: PublicUser | null = null;
        try {
          user = (await api<{ user: PublicUser }>("me", { token: account.token || account.user.email })).user;
        } catch (error) {
          const code = error instanceof ApiError ? error.code : vaultErrorCode(error);
          if (isConnectivityCode(code, typeof navigator === "undefined" ? true : navigator.onLine)) user = account.user;
          // anything else (signed out, closed account) is answered by the paths below
        }
        if (user?.encPriv?.ct) {
          const salt = user.kdfSalt || account.user.kdfSalt;
          const keys = await deriveKeys(password, salt);
          const opened = await openVaultKey(user, password, keys, salt);
          await decryptAccount(opened.user, account.token || account.user.email, opened.vault, opened.privateKey);
          if (verifyUnlockState(findAccount(account.user.email) || findAccount(email)) === "failed") {
            throw new ApiError(500, "unlock_state_failed");
          }
          if (opened.vault === keys.vault) keepLoginInStep(user.email, keys.auth);
          return;
        }
      }
      // After restart the remembered account has no token/encPriv in memory.
      // Reuse the persisted Firebase session (Google sign-in accounts have no
      // email/password credential, so auth/login can never succeed for them).
      const sessionEmail = (account?.user.email || email).trim().toLowerCase();
      // v1.2.50: shared by every unlock path that cannot reach the server (with or without a saved session).
      let needsCode = false;
      let offlineSays = "offline_no_copy";
      const openFromOfflineBackup = async (): Promise<boolean> => {
        const localBackup = await readOfflineBackup(sessionEmail).catch(() => null);
        const localSecretKey = await readLocalSecretKey(sessionEmail).catch(() => null);
        if (localBackup && localSecretKey) {
          try {
            // v1.2.48: new backups open with the master password (+ this device's Secret Key)
            // v1.2.64: a copy is here but this password does not open it → say so instead of «no network»
            offlineSays = "offline_wrong_master";
            const opened = await openOfflineBackupForUnlock<{ twoFactor?: boolean; items?: { id: string; data: EntryData }[] }>(localBackup, password, localSecretKey);
            offlineSays = "";
            // v1.2.52: going offline must not skip the 6-digit code on a device that never passed it.
            if (opened.payload?.twoFactor && !isTrusted2faDevice(sessionEmail)) { needsCode = true; return false; }
            const offlineAesKey = await importAes256Key(opened.vaultKeyRaw32);
            const offlineItems: OpenItem[] = (opened.payload?.items || []).map((row) => ({
              aesKey: offlineAesKey,
              id: row.id,
              iv: "",
              ct: "",
              wraps: {},
              acl: [],
              expiresOn: null,
              teamId: null,
              createdBy: sessionEmail,
              updatedBy: sessionEmail,
              revision: 1,
              deletedAt: null,
              createdAt: localBackup.savedAt,
              updatedAt: localBackup.savedAt,
              data: row.data,
              ownerEmail: sessionEmail,
              via: [sessionEmail],
            }));
            if (account) {
              patch(account.accountId, (row) => ({
                ...row,
                locked: false,
                sync: "offline",
                items: offlineItems,
                itemCount: offlineItems.length,
              }));
              setActive(account.accountId);
              return true;
            }
          } catch {
            /* wrong password or no usable backup */
          }
        }
        return false;
      };
      let me: { user: PublicUser } | null = null;
      try {
        me = await api<{ user: PublicUser }>("me", { token: sessionEmail });
      } catch (error) {
        const code = error instanceof ApiError ? error.code : error instanceof Error ? error.message : "generic";
        // v1.2.50: a saved session but no internet: open this device's encrypted backup instead of failing.
        if (isConnectivityCode(code, typeof navigator === "undefined" ? true : navigator.onLine)) {
          if (await openFromOfflineBackup()) return;
          if (needsCode) throw new ApiError(401, "offline_2fa");
          if (offlineSays) throw new ApiError(401, offlineSays);
          throw error;
        }
        if (!isSessionMissingCode(code) && code !== "not_found") throw error;
        me = null;
      }
      const route = chooseUnlockRoute({ token: account?.token, encPrivCt: account?.user.encPriv?.ct }, Boolean(me?.user?.encPriv?.ct));
      if (route === "persisted_session" && me) {
        let prep: { iterations: number; kdf: string; kdfSalt: string };
        try {
          prep = await api<{ iterations: number; kdf: string; kdfSalt: string }>("auth/prepare", { body: { email: sessionEmail } });
        } catch (error) {
          // v1.2.50: the profile came from the local cache but the server is out of reach
          const code = error instanceof ApiError ? error.code : error instanceof Error ? error.message : "generic";
          const unreachable = isConnectivityCode(code, typeof navigator === "undefined" ? true : navigator.onLine);
          if (unreachable && (await openFromOfflineBackup())) return;
          if (needsCode) throw new ApiError(401, "offline_2fa");
          if (unreachable && offlineSays) throw new ApiError(401, offlineSays);
          throw error;
        }
        if (prep.iterations !== 600000 || prep.kdf !== "pbkdf2-sha256") throw new Error("kdf_downgrade");
        const salt = me.user.kdfSalt || prep.kdfSalt;
        const keys = await deriveKeys(password, salt);
        const opened = await openVaultKey(me.user, password, keys, salt);
        await decryptAccount(opened.user, sessionEmail, opened.vault, opened.privateKey);
        if (opened.vault === keys.vault) keepLoginInStep(sessionEmail, keys.auth);
        if (verifyUnlockState(findAccount(sessionEmail) || findAccount(email)) === "failed") {
          throw new ApiError(500, "unlock_state_failed");
        }
        return;
      }
      try {
        await openWithPassword(sessionEmail, password);
        if (verifyUnlockState(findAccount(sessionEmail) || findAccount(email)) === "failed") {
          throw new ApiError(500, "unlock_state_failed");
        }
      } catch (error) {
        const code = vaultErrorCode(error);
        // 100% Offline Unlock fallback: this device's encrypted backup, opened with the master password + Secret Key.
        // v1.2.52: only when the server cannot be reached. A refusal (closed account, changed password) stays a refusal.
        const unreachable = isConnectivityCode(code, typeof navigator === "undefined" ? true : navigator.onLine);
        if (unreachable && (await openFromOfflineBackup())) return;
        if (needsCode) throw new ApiError(401, "offline_2fa");
        if (unreachable && offlineSays) throw new ApiError(401, offlineSays);
        if (isProviderMismatchCode(code)) throw new ApiError(401, "google_session_expired");
        throw error;
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : error instanceof Error && error.message === "kdf_downgrade" ? "kdf_downgrade" : "generic";
      pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw new ApiError(error instanceof ApiError ? error.status : 400, code);
    } finally {
      setBusy("");
    }
  }

  async function unlockPinFn(email: string, pin: string) {
    try {
      const vaultRaw = await unlockPin(email, pin);
      const remembered = await unlockDevice(email);
      if (!remembered) throw new Error("pin_failed");
      const me = await api<{ user: PublicUser }>("me", { token: remembered.token });
      const privateKey = await unwrapPrivate(me.user.encPriv, vaultRaw);
      await decryptAccount(me.user, remembered.token, vaultRaw, privateKey);
    } catch (error) {
      const code = error instanceof Error ? error.message : "pin_failed";
      pushToast({ text: errorText(settings.lang, code === "pin_failed" ? "pin_failed" : code), tone: "error" });
    }
  }

  async function unlockDeviceFn(email: string) {
    const remembered = await unlockDevice(email);
    if (!remembered) return;
    const me = await api<{ user: PublicUser }>("me", { token: remembered.token });
    const privateKey = await unwrapPrivate(me.user.encPriv, remembered.vaultRaw);
    await decryptAccount(me.user, remembered.token, remembered.vaultRaw, privateKey);
  }

  // v1.1.7: On Windows the desktop shell no longer runs PowerShell for Windows Hello.
  // Chromium's native WebAuthn platform authenticator shows the Windows Hello dialog,
  // and the wrap secret is kept in the DPAPI-protected store (safeStorage) when available.
  function windowsDesktop() {
    const bridge = typeof window !== "undefined" ? window.desktopBridge : undefined;
    return Boolean(bridge && (bridge.platform ? bridge.platform === "win32" : /Windows/i.test(navigator.userAgent)));
  }

  function bioErrorCode(error: unknown) {
    const name = error && typeof error === "object" && "name" in error ? String((error as { name?: unknown }).name || "") : "";
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("biometric_") || message === "locked") return message;
    if (name === "NotAllowedError" || name === "AbortError") return "biometric_cancelled";
    if (name === "NotSupportedError" || name === "SecurityError") return "biometric_unavailable";
    if (/biometric_unenrolled/.test(message)) return "biometric_unenrolled";
    return "biometric_failed";
  }

  /** v1.2.53: keep the Windows Hello / Touch ID record in step with the current master password and session, silently:
   *  only the encrypted copy kept on this device is rewritten with the secret that is already stored, no prompt is shown.
   *  (After a master password change Hello works again after one unlock with the new password.) */
  async function refreshBioWrap(email: string, vaultRaw: string, token: string) {
    try {
      if (hasPhoneBio() === true) return; // phones renew through their own Face ID / fingerprint step
      const bridge = window.desktopBridge;
      if (bridge?.bioUnlock && bridge?.platform === "darwin") return; // old Mac path keeps its own secret
      const secret = windowsDesktop() ? await readDesktopBioSecret(email) : "";
      // 1.2.53 deleted the record on this device after a password change; the Windows secret is still stored,
      // so the record comes back here (the next Hello unlock re-registers the face / PIN once).
      // Turning Hello off (disableBiometric) and signing out (wipeAccount) delete the Windows secret too, so neither comes back here.
      if (!(await hasBioWrap(email)) && !secret) return;
      const kept = await storedBioKey(email); // v1.2.57: may be locked to the browser session
      if (secret) await saveBioWrap(email, vaultRaw, token, secret);
      else if (kept) await saveBioWrap(email, vaultRaw, token, kept, true);
    } catch {
      /* Hello stays as it was; it can still be turned on in Settings */
    }
  }

  /** Phones and the Mac: the secret is behind Face ID / Touch ID, so refreshBioWrap cannot renew the copy silently. The old
   *  copy goes; a phone turns it on again by itself after the next sign-in (PhoneBioAuto), on a Mac it is a switch in Settings. */
  async function dropStaleBio(email: string, legacyMac: boolean) {
    if (!hasPhoneBio() && !legacyMac) return;
    await clearBioWrap(email);
    await phoneBioRemove(email);
    if (legacyMac) throw new Error("biometric_stale_mac");
  }

  async function readDesktopBioSecret(email: string) {
    const bridge = window.desktopBridge;
    if (!bridge?.bioStoreRead) return "";
    try {
      return (await bridge.bioStoreRead(email)) || "";
    } catch {
      return "";
    }
  }

  async function enableBiometric(email: string, auto = false) {
    const account = findAccount(email);
    if (!account?.vaultRaw || !account.token) throw new Error("locked");
    const bridge = window.desktopBridge;
    const legacyMac = Boolean(bridge?.bioEnable) && !windowsDesktop() && bridge?.platform === "darwin";
    try {
      if (hasPhoneBio()) {
        const deviceSecret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
        await phoneBioSave(email, deviceSecret, withBio(t("auth.bio")));
        // The secret lives only in the iPhone Keychain / Android Keystore; IndexedDB keeps just the encrypted wrap.
        await saveBioWrap(email, account.vaultRaw, account.token, deviceSecret);
      } else if (legacyMac && bridge?.bioEnable) {
        const secret = await saveBioWrap(email, account.vaultRaw, account.token);
        await bridge.bioEnable(email, secret);
      } else {
        if (!(await biometricAvailable())) throw new Error("biometric_unavailable");
        const credentialId = await enrollBiometric(account.user.email || email, account.user.displayLabel || email);
        await saveCredential(email, credentialId);
        if (windowsDesktop() && bridge?.bioStoreSave) {
          const deviceSecret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
          try {
            await bridge.bioStoreSave(email, deviceSecret);
            // Secret lives only in the DPAPI store; IndexedDB keeps just the encrypted wrap.
            await saveBioWrap(email, account.vaultRaw, account.token, deviceSecret);
          } catch {
            await saveBioWrap(email, account.vaultRaw, account.token);
          }
        } else {
          await saveBioWrap(email, account.vaultRaw, account.token);
        }
      }
    } catch (error) {
      const code = bioErrorCode(error);
      if (auto && code === "biometric_cancelled") {
        markBioAutoAsked(email);
        pushToast({ text: t("bio.autoLater") });
      } else if (!auto) pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw new Error(code);
    }
    markBioAutoAsked(email);
    setSettings({ ...settings, biometricUnlock: true });
    pushToast({ text: settings.lang === "en" ? "Windows Hello / biometric unlock enabled." : "Windows Hello / biyometrik açılış etkinleştirildi." });
  }

  async function disableBiometric(email: string) {
    await clearBioWrap(email);
    await phoneBioRemove(email);
    markBioAutoAsked(email); // turned off on purpose: do not turn it on again by itself
    await window.desktopBridge?.bioClear?.(email).catch(() => undefined);
    setSettings({ ...settings, biometricUnlock: false });
    pushToast({ text: settings.lang === "en" ? "Windows Hello / biometric unlock disabled." : "Windows Hello / biyometrik açılış devre dışı bırakıldı." });
  }

  // v1.2.18: «Is it really you?» before showing a secret (e.g. the Secret Key) on an open vault — Windows Hello when it
  // is set up, otherwise the master password (checked by opening the wrapped private key; nothing is sent but the usual login check).
  async function confirmOwner(email: string, password?: string) {
    if (password !== undefined) {
      const account = findAccount(email);
      if (!account) throw new Error("account_missing");
      const prep = await api<{ iterations: number; kdf: string; kdfSalt: string }>("auth/prepare", { body: { email } });
      if (prep.iterations !== 600000 || prep.kdf !== "pbkdf2-sha256") throw new Error("kdf_downgrade");
      const keys = await deriveKeys(password, prep.kdfSalt);
      try { await unwrapPrivate(account.user.encPriv, keys.vault); } catch { throw new Error("bad_password"); }
      return;
    }
    if (hasPhoneBio()) {
      if (!(await hasBioWrap(email))) throw new Error("biometric_unenrolled");
      await phoneBioRead(email, withBio(t("auth.bio")));
      return;
    }
    const row = await idbGet<{ credentialId?: string }>("remember", email);
    if (!row?.credentialId) throw new Error("biometric_unenrolled");
    await verifyBiometric(row.credentialId);
  }

  async function unlockBiometric(email: string, auto = false) {
    try {
      const bridge = window.desktopBridge;
      if (!(await hasBioWrap(email))) throw new Error("biometric_unenrolled");
      let opened = null as { vaultRaw: string; token: string } | null;
      const legacyMac = Boolean(bridge?.bioUnlock) && bridge?.platform === "darwin";
      if (hasPhoneBio()) {
        opened = await unlockBioWrap(email, await phoneBioRead(email, withBio(t("auth.bio"))));
      } else if (legacyMac && bridge?.bioUnlock) {
        const secret = await bridge.bioUnlock(email, t("auth.bio"));
        opened = await unlockBioWrap(email, secret);
      } else {
        const row = await idbGet<{ credentialId?: string; bioKey?: string }>("remember", email);
        const desktopSecret = windowsDesktop() ? await readDesktopBioSecret(email) : "";
        // v1.2.57: in a browser tab the Hello key lasts until the browser closes; afterwards the master password opens once.
        if (!desktopSecret && !(await storedBioKey(email))) throw new Error("biometric_session_ended");
        if (!row?.credentialId) {
          // Enrolled by an older desktop build (DPAPI secret saved, but no WebAuthn credential yet):
          // create the platform credential now, which shows the Windows Hello prompt once.
          if (!desktopSecret && !(await storedBioKey(email))) throw new Error("biometric_unenrolled");
          if (!(await biometricAvailable())) throw new Error("biometric_unavailable");
          const account = findAccount(email);
          const credentialId = await enrollBiometric(account?.user.email || email, account?.user.displayLabel || email);
          await saveCredential(email, credentialId);
        } else {
          await verifyBiometric(row.credentialId);
        }
        if (desktopSecret) {
          opened = await unlockBioWrap(email, desktopSecret).catch(() => null);
        }
        if (!opened) opened = await unlockBioWrap(email, "").catch(() => null);
      }
      if (!opened) throw new Error("biometric_failed");
      const me = await api<{ user: PublicUser }>("me", { token: opened.token });
      const privateKey = await unwrapPrivate(me.user.encPriv, opened.vaultRaw).catch(async () => {
        // v1.2.53: the master password was changed or reset since. The Hello / Face ID record is NOT deleted:
        // the next unlock with the master password refreshes it by itself (refreshBioWrap), no need to turn it on again.
        await dropStaleBio(email, legacyMac);
        throw new Error("biometric_stale");
      });
      // v1.2.2: Windows Hello / platform biometric already proves user presence on this device — skip the 6-digit 2FA challenge.
      await decryptAccount(me.user, opened.token, opened.vaultRaw, privateKey, true);
      markTrusted2faDevice(me.user.email || email);
      if (onboarding?.email === email) {
        setOnboarding(null);
        announceAddedAccount(email);
      }
    } catch (error) {
      const code = bioErrorCode(error);
      if (!(auto && code === "biometric_cancelled")) pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw new Error(code);
    }
  }

  async function saveSecrets(account: Account, change: Partial<VaultSecrets>) {
    if (!account.vaultRaw || !account.token || account.locked) throw new Error("vault_locked");
    // Read the stored copy again: another device may have changed it since this vault was opened.
    const key = await aesFromRaw(account.vaultRaw);
    const stored = await api<{ blob: { iv: string; ct: string } | null }>("blobs/settings", { token: account.token });
    const current = stored.blob ? await decryptJson<VaultSecrets>(key, stored.blob) : account.secrets;
    const secrets = { ...current, ...change };
    await api("blobs/settings", { method: "PUT", token: account.token, body: await encryptJson(key, secrets) });
    patch(account.accountId, (row) => ({ ...row, secrets }));
  }

  // v1.2.51: a vault whose two-step sign-in was turned on in an early version had no way to turn it off again.
  async function turnOffTwoFactor(email: string, password: string) {
    const account = findAccount(email);
    if (!account || account.source !== "local") throw new Error("account_missing");
    await confirmOwner(account.user.email, password);
    await saveSecrets(account, { totpEnabled: false, totpSecret: "", backupHashes: [] });
    if (account.token) await api("events", { method: "POST", token: account.token, body: { type: "two_step_off", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
  }

  async function setEmailReset(email: string, enabled: boolean) {
    const account = findAccount(email);
    if (!account || account.source !== "local" || !account.privateKey) throw new Error("account_missing");
    const { getCurrentFirebaseUid, readEmailRecoveryOn, setEmailRecoveryPreferenceV2 } = await import("@/lib/firebaseVault");
    const uid = await getCurrentFirebaseUid(account.user.email);
    if (!uid) throw new Error("session");
    // The choice is saved first: if the next step fails, no unlock can bring a switched-off copy back.
    await saveSecrets(account, { emailResetOff: !enabled });
    await setEmailRecoveryPreferenceV2(uid, account.user.email, enabled, account.privateKey);
    if (Boolean(await readEmailRecoveryOn(account.user.email)) !== enabled) throw new Error("not_saved");
  }

  // v1.2.55 — the password section of Settings: change the master password (the old one is known), a new recovery code,
  // and two-step sign-in (turn on with an authenticator app, new backup codes).
  function unlockedLocal(email: string) {
    const account = findAccount(email);
    if (!account || account.source !== "local" || account.locked || !account.privateKey || !account.token || !account.vaultRaw) throw new ApiError(401, "vault_locked");
    return account as Account & { privateKey: CryptoKey; token: string; vaultRaw: string };
  }

  async function changeMasterPassword(email: string, oldPassword: string, nextPassword: string, confirm: string) {
    if (nextPassword !== confirm) { pushToast({ text: t("auth.mismatch"), tone: "error" }); throw new Error("mismatch"); }
    if (!(await masterAllowed(nextPassword))) { pushToast({ text: t("err.weak"), tone: "error" }); throw new Error("weak"); }
    setBusy(t("auth.working"));
    try {
      const account = unlockedLocal(email);
      const normalized = account.user.email;
      const { kdfSaltFor } = await import("@/lib/firebaseVault");
      const old = await deriveKeys(oldPassword, account.user.kdfSalt || (await kdfSaltFor(normalized)));
      try { await unwrapPrivate(account.user.encPriv, old.vault); } catch { throw new ApiError(401, "wrong_master"); }
      if (nextPassword === oldPassword) throw new ApiError(400, "same_master");
      // The documents encrypted with the old key move to the new one, and the old key stays escrowed (vaultKeyEscrow.ts).
      const oldKey = await aesFromRaw(account.vaultRaw);
      const moved: { kind: string; value: unknown }[] = [];
      for (const kind of MASTER_KEYED_BLOBS) {
        const res = await api<{ blob: { iv: string; ct: string } | null }>(`blobs/${kind}`, { token: account.token }).catch(() => ({ blob: null }));
        if (!res.blob) continue;
        const value = await decryptJson<unknown>(oldKey, res.blob).catch(() => undefined);
        if (value !== undefined) moved.push({ kind, value });
      }
      const escrowRes = await api<{ blob: { iv: string; ct: string } | null }>("blobs/" + VK_ESCROW_BLOB, { token: account.token }).catch(() => ({ blob: null }));
      const escrow = escrowRes.blob ? await openVkEscrow(escrowRes.blob, account.privateKey, normalized).catch(() => null) : null;
      const salt = await kdfSaltFor(normalized);
      const next = await deriveKeys(nextPassword, salt);
      const encPriv = await wrapPrivate(account.privateKey, next.vault);
      if (account.user.publicKey) {
        const sealed = await sealVkEscrow(nextVkEscrow(nextVkEscrow(escrow, account.vaultRaw), next.vault), account.user.publicKey, normalized);
        await api("blobs/" + VK_ESCROW_BLOB, { method: "PUT", token: account.token, body: sealed });
      }
      await api("auth/change-password", { token: account.token, body: { authVerifier: old.auth, newKdfSalt: salt, newAuthVerifier: next.auth, newEncPriv: encPriv, keepRecovery: true } });
      const newKey = await aesFromRaw(next.vault);
      for (const row of moved) await api(`blobs/${row.kind}`, { method: "PUT", token: account.token, body: await encryptJson(newKey, row.value) }).catch(() => undefined);
      await api("events", { method: "POST", token: account.token, body: { type: "master_changed", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
      await decryptAccount({ ...account.user, encPriv, kdfSalt: salt }, account.token, next.vault, account.privateKey, true);
      pushToast({ text: t("set.masterChanged") });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : error instanceof Error ? error.message : "generic";
      if (code !== "mismatch" && code !== "weak") pushToast({ text: errorText(settings.lang, code), tone: "error" });
      throw error;
    } finally {
      setBusy("");
    }
  }

  async function renewRecoveryCode(email: string) {
    const account = unlockedLocal(email);
    const { kdfSaltFor, saveRecoveryCode } = await import("@/lib/firebaseVault");
    const code = generateRecoveryCode();
    const rec = await deriveKeys(code, account.user.kdfSalt || (await kdfSaltFor(account.user.email)), "recovery");
    const recPriv = await wrapPrivate(account.privateKey, rec.vault);
    await saveRecoveryCode(account.user.email, recPriv, rec.auth);
    patch(account.accountId, (row) => ({ ...row, user: { ...row.user, recPriv } }));
    await api("events", { method: "POST", token: account.token, body: { type: "recovery_renewed", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
    return code;
  }

  function newBackupCodes() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 8 }, () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => alphabet[b % alphabet.length]).join(""));
  }

  async function turnOnTwoStep(email: string, secret: string, code: string) {
    const account = unlockedLocal(email);
    const clean = code.replace(/\s+/g, "");
    const now = Date.now();
    const ok = (await Promise.all([now, now - 30000, now + 30000].map((at) => totpCode(secret, at)))).some((c) => c?.code === clean);
    if (!ok) { pushToast({ text: errorText(settings.lang, "invalid_totp"), tone: "error" }); throw new ApiError(401, "invalid_totp"); }
    const codes = newBackupCodes();
    const backupHashes = await Promise.all(codes.map((c) => sha256Hex(c)));
    await saveSecrets(account, { totpEnabled: true, totpSecret: secret, backupHashes });
    markTrusted2faDevice(account.user.email);
    await api("events", { method: "POST", token: account.token, body: { type: "two_step_on", detail: "", device: describeDevice().name, deviceId: deviceId() } }).catch(() => undefined);
    return codes;
  }

  async function renewBackupCodes(email: string) {
    const account = unlockedLocal(email);
    if (!account.secrets.totpEnabled) throw new ApiError(400, "invalid_input");
    const codes = newBackupCodes();
    await saveSecrets(account, { backupHashes: await Promise.all(codes.map((c) => sha256Hex(c))) });
    return codes;
  }

  async function confirmTotp(email: string, code: string) {
    const account = accountsRef.current.find((row) => row.accountId === email || row.user.email === email);
    if (!account?.vaultRaw || !account.privateKey || !account.token) {
      pushToast({ text: errorText(settings.lang, "unlock_state_failed"), tone: "error" });
      throw new ApiError(401, "unlock_state_failed");
    }
    const clean = code.replace(/\s+/g, "").trim();
    if (!clean) {
      pushToast({ text: errorText(settings.lang, "invalid_totp"), tone: "error" });
      throw new ApiError(401, "invalid_totp");
    }
    const now = Date.now();
    const candidates = account.secrets.totpSecret
      ? await Promise.all([
          totpCode(account.secrets.totpSecret, now),
          totpCode(account.secrets.totpSecret, now - 30000),
          totpCode(account.secrets.totpSecret, now + 30000),
        ])
      : [];
    const liveOk = candidates.some((c) => c?.code === clean);
    const hash = await sha256Hex(clean.toUpperCase());
    const backupOk = account.secrets.backupHashes.includes(hash);
    if (!liveOk && !backupOk) {
      pushToast({ text: errorText(settings.lang, "invalid_totp"), tone: "error" });
      throw new ApiError(401, "invalid_totp");
    }
    if (backupOk) {
      const secrets = { ...account.secrets, backupHashes: account.secrets.backupHashes.filter((item) => item !== hash) };
      const key = await aesFromRaw(account.vaultRaw);
      const box = await encryptJson(key, secrets);
      await api("blobs/settings", { method: "PUT", token: account.token, body: box });
    }
    await decryptAccount(account.user, account.token, account.vaultRaw, account.privateKey, true);
    if (pendingBioEmailRef.current && pendingBioEmailRef.current.toLowerCase() === account.user.email.toLowerCase()) {
      pendingBioEmailRef.current = null;
      await enableBiometric(account.user.email).catch(() => {
        pushToast({
          text: settings.lang === "en"
            ? "Vault unlocked, but Windows Hello could not be enabled. You can enable it later in Settings."
            : "Kasa açıldı ancak Windows Hello etkinleştirilemedi. Daha sonra Ayarlar'dan etkinleştirebilirsin.",
        });
      });
    }
  }

  function pushNavOrder() {
    const state = exportNavState();
    for (const account of accountsRef.current) {
      if (account.source !== "local" || account.locked) continue;
      void persistBlob(account, NAV_BLOB, state).catch(() => undefined);
    }
  }

  async function persistBlob(account: Account, kind: string, value: unknown) {
    if (account.source === "demo" || !account.vaultRaw || !account.token) return;
    const key = await aesFromRaw(account.vaultRaw);
    const box = await encryptJson(key, value);
    await api(`blobs/${kind}`, { method: "PUT", token: account.token, body: box });
  }

  async function saveCategories(accountId: string, cats: Category[], dropIds: string[] = []) {
    const account = findAccount(accountId);
    if (!account) return;
    if (account.source === "ekip") {
      // v1.2.11: office categories live in Ekip Merkezi (vaultCats) → rename / add / delete there too.
      const prev = account.cats;
      const renames: [string, string][] = [];
      const deletes: string[] = [];
      for (const old of prev) {
        const now = cats.find((c) => c.id === old.id);
        if (!now) deletes.push(old.name);
        else if (now.name.trim() && now.name.trim() !== old.name) renames.push([old.name, now.name.trim()]);
      }
      const adds = cats.filter((c) => !prev.some((p) => p.id === c.id)).map((c) => c.name.trim()).filter(Boolean);
      try {
        await syncEkipCats(account.user.email, { renames, adds, deletes });
      } catch (error) {
        pushToast({ text: errorText(settings.lang, error instanceof Error ? error.message : "generic"), tone: "error" });
        return;
      }
      await refresh(account.accountId);
      return;
    }
    // v1.2.53: never drop a category that a record still uses, unless it is being deleted on purpose (dropIds).
    // Known categories come from this account and this device's cache, so a device with a short list cannot erase names.
    const known = [...account.cats, ...loadCachedCategories(accountId).filter((c) => !account.cats.some((a) => a.id === c.id))];
    const used = new Set(account.items.filter((it) => !it.deletedAt && it.data.categoryId).map((it) => it.data.categoryId as string));
    const kept = known.filter((c) => used.has(c.id) && !dropIds.includes(c.id) && !cats.some((x) => x.id === c.id));
    const finalCats = [...cats, ...kept];
    saveCachedCategories(accountId, finalCats);
    patch(accountId, (row) => ({ ...row, cats: finalCats }));
    await persistBlob({ ...account, cats: finalCats }, "cats", finalCats).catch(() => undefined);
  }

  // v1.2.58: one way to save new contents for many records of a personal vault. Encrypts 48 at a time, writes in groups,
  // refreshes once at the end; the live watcher waits meanwhile (it downloaded the whole vault again every few seconds).
  // Returns how many records were really saved.
  async function patchMany(account: Account, targets: OpenItem[], next: (item: OpenItem) => EntryData, onProgress?: (done: number, total: number) => void) {
    if (!targets.length) return 0;
    const me = [{ email: account.user.email, publicKey: account.user.publicKey }];
    const seal = async (item: OpenItem) => {
      const sealed = await sealItem(next(item), me, item.aesKey);
      return { id: item.id, iv: sealed.iv, ct: sealed.ct, wraps: { ...item.wraps, ...sealed.wraps }, baseRevision: item.revision };
    };
    const office = targets.filter((item) => item.teamId === "office-vault");
    const personal = targets.filter((item) => item.teamId !== "office-vault");
    let saved = 0;
    bulkSaving.current += 1;
    try {
      const { bulkPatchItems } = await import("@/lib/firebaseVault");
      const rows: Awaited<ReturnType<typeof seal>>[] = [];
      for (let i = 0; i < personal.length; i += 48) rows.push(...(await Promise.all(personal.slice(i, i + 48).map((item) => seal(item).catch(() => null)))).filter((row) => row !== null));
      saved += await bulkPatchItems(account.user.email, rows, (done) => onProgress?.(done, targets.length));
      for (let i = 0; i < office.length; i += 6) {
        const done = await Promise.all(office.slice(i, i + 6).map(async (item) => {
          try {
            const { id, ...body } = await seal(item);
            await api(`vault/items/${id}`, { method: "PATCH", token: account.token || undefined, body });
            return 1;
          } catch { return 0; /* changed meanwhile */ }
        }));
        saved += done.reduce((a: number, b) => a + b, 0);
        onProgress?.(personal.length + Math.min(i + 6, office.length), targets.length);
      }
    } catch {
      // The connection dropped: what was written stays, the rest can be run again.
      pushToast({ text: settings.lang === "en" ? "The connection dropped: not every record was saved. Run it again to finish." : "Bağlantı koptu: kayıtların hepsi kaydedilemedi. Yeniden çalıştırınca kalanlar tamamlanır.", tone: "error" });
    } finally {
      bulkSaving.current -= 1;
    }
    await refresh(account.accountId);
    return saved;
  }

  // v1.2.11: give many records categories in one pass (auto-categorize / multi-select).
  // All missing categories are created in ONE saveCategories call (no stale-list overwrite), one refresh at the end.
  async function bulkAssignCategories(accountId: string, plan: { name: string; ids: string[] }[], onProgress?: (done: number, total: number) => void, by: "auto" | "user" = "user"): Promise<number> {
    const account = findAccount(accountId);
    if (!account || account.locked) return 0;
    const clean = plan.map((p) => ({ name: p.name.replace(/\s+/g, " ").trim().slice(0, 60), ids: p.ids })).filter((p) => p.name && p.ids.length);
    const total = clean.reduce((n, p) => n + p.ids.length, 0);
    if (!total) return 0;
    if (account.source === "ekip") {
      await addEkipCatsToMany(account.user.email, clean);
      onProgress?.(total, total);
      await refresh(account.accountId);
      return total;
    }
    // v1.2.69: bookmarks keep their OWN categories («bmCat»), also when they are picked together with passwords.
    const bookmarkIds = new Set(account.items.filter((item) => item.data.kind === "bookmark").map((item) => item.id));
    const bmChanges = clean.flatMap((p) => p.ids.filter((id) => bookmarkIds.has(id)).map((id) => ({ id, fields: { [BM_FIELD]: p.name, [BM_BY]: by } })));
    if (bmChanges.length) {
      const sorted = await bulkSetFields(accountId, bmChanges, onProgress);
      const rest = clean.map((p) => ({ name: p.name, ids: p.ids.filter((id) => !bookmarkIds.has(id)) })).filter((p) => p.ids.length);
      return sorted + (rest.length ? await bulkAssignCategories(accountId, rest, onProgress, by) : 0);
    }
    const cats = [...account.cats];
    const idOf = new Map<string, string>();
    for (const p of clean) {
      let cat = cats.find((c) => c.name.toLocaleLowerCase("tr") === p.name.toLocaleLowerCase("tr"));
      if (!cat) { cat = { id: crypto.randomUUID(), name: p.name, color: "emerald" } as Category; cats.push(cat); }
      idOf.set(p.name, cat.id);
    }
    if (cats.length !== account.cats.length) await saveCategories(accountId, cats);
    const want = new Map<string, string>();
    for (const p of clean) for (const id of p.ids) want.set(id, idOf.get(p.name)!);
    const targets = account.items.filter((item) => want.has(item.id) && !item.deletedAt);
    if (account.source === "demo") {
      patch(accountId, (row) => {
        const items = row.items.map((item) => (want.has(item.id) ? { ...item, data: { ...item.data, categoryId: want.get(item.id)!, fields: { ...item.data.fields, catBy: by } } } : item));
        return { ...row, items, sealedItems: items };
      });
      onProgress?.(targets.length, targets.length);
      return targets.length;
    }
    if (!account.token || !account.privateKey) return 0;
    const me = [{ email: account.user.email, publicKey: account.user.publicKey }];
    // v1.2.53: «catBy» remembers who chose it; the automatic tools never change a category the owner picked.
    return patchMany(account, targets, (item) => normalizeEntry({ ...item.data, categoryId: want.get(item.id)!, fields: { ...item.data.fields, catBy: by }, modifiedAt: new Date().toISOString() }), onProgress);
  }

  // v1.2.12: give many records a cleaner title in one pass; one refresh at the end.
  async function bulkRename(accountId: string, renames: { id: string; name: string }[], onProgress?: (done: number, total: number) => void) {
    const account = findAccount(accountId);
    if (!account || account.locked) return 0;
    const want = new Map(renames.filter((r) => r.name.trim()).map((r) => [r.id, r.name.trim().slice(0, 120)]));
    const targets = account.items.filter((item) => want.has(item.id) && !item.deletedAt);
    if (account.source === "demo") {
      patch(accountId, (row) => {
        const items = row.items.map((item) => (want.has(item.id) ? { ...item, data: { ...item.data, name: want.get(item.id)! } } : item));
        return { ...row, items, sealedItems: items };
      });
      onProgress?.(targets.length, targets.length);
      return targets.length;
    }
    let done = 0;
    if (account.source === "ekip") {
      for (const item of targets) {
        try { await saveItem(accountId, { ...item.data, name: want.get(item.id)! }, item); } catch { /* skip */ }
        done += 1; onProgress?.(done, targets.length);
      }
      return done;
    }
    if (!account.token || !account.privateKey) return 0;
    const me = [{ email: account.user.email, publicKey: account.user.publicKey }];
    return patchMany(account, targets, (item) => normalizeEntry({ ...item.data, name: want.get(item.id)!, modifiedAt: new Date().toISOString() }), onProgress);
  }

  // v1.2.17: set a few fields on many records at once (bookmark categories). Same path as bulkRename.
  async function bulkSetFields(accountId: string, changes: { id: string; fields: Record<string, string> }[], onProgress?: (done: number, total: number) => void) {
    const account = findAccount(accountId);
    if (!account || account.locked) return 0;
    const want = new Map(changes.map((c) => [c.id, c.fields]));
    const targets = account.items.filter((item) => want.has(item.id) && !item.deletedAt);
    const next = (item: (typeof targets)[number]) => ({ ...item.data, fields: { ...item.data.fields, ...want.get(item.id)! } });
    if (account.source === "demo") {
      patch(accountId, (row) => {
        const items = row.items.map((item) => (want.has(item.id) ? { ...item, data: next(item) } : item));
        return { ...row, items, sealedItems: items };
      });
      onProgress?.(targets.length, targets.length);
      return targets.length;
    }
    let done = 0;
    if (account.source === "ekip") {
      for (const item of targets) {
        try { await saveItem(accountId, next(item), item); } catch { /* skip */ }
        done += 1; onProgress?.(done, targets.length);
      }
      return done;
    }
    if (!account.token || !account.privateKey) return 0;
    const me = [{ email: account.user.email, publicKey: account.user.publicKey }];
    return patchMany(account, targets, (item) => normalizeEntry({ ...next(item), modifiedAt: new Date().toISOString() }), onProgress);
  }

  async function bulkSetCategory(accountId: string, itemIds: string[], categoryName: string, onProgress?: (done: number, total: number) => void) {
    return bulkAssignCategories(accountId, [{ name: categoryName, ids: itemIds }], onProgress, "user");
  }
  async function deleteCategory(accountId: string, categoryId: string) {
    const account = findAccount(accountId);
    if (!account) return;
    const nextCats = account.cats.filter((c) => c.id !== categoryId);
    await saveCategories(accountId, nextCats, [categoryId]);
    const affected = account.items.filter((item) => !item.deletedAt && item.data.categoryId === categoryId);
    if (!affected.length) return;
    if (account.source !== "local" || !account.token || !account.privateKey) {
      for (const item of affected) {
        await saveItem(accountId, { ...item.data, categoryId: null, fields: { ...item.data.fields, catBy: "freed" } }, item).catch(() => undefined);
      }
      return;
    }
    // v1.2.64: hundreds of records are emptied in one go instead of one after another.
    await patchMany(findAccount(accountId) || account, affected, (item) => normalizeEntry({ ...item.data, categoryId: null, fields: { ...item.data.fields, catBy: "" }, modifiedAt: new Date().toISOString() }));
  }

  /** v1.2.32: employees cannot keep office records in a personal vault (site + user name of an Ekip record). */
  async function refuseOfficeCopy(account: Account | undefined | null, data: EntryData) {
    if (!account || account.source === "ekip" || account.source === "demo" || mayKeepOfficeRecords(account.user.email)) return;
    if (!wasEkipLinked(account.user.email)) return;
    if (!(await isOfficeCopy(data, readOfficeFp()))) return;
    const text = settings.lang === "en" ? "This record holds an office login: office logins are kept only in Ekip Merkezi. Remove that login to save the rest." : "Bu kayıtta bir ofis girişi var: ofis girişleri yalnız Ekip Merkezi'nde tutulur. O girişi çıkarınca kaydın geri kalanı kaydedilir.";
    pushToast({ text, tone: "error" });
    throw new Error("office_record_personal");
  }

  // v1.2.59: «quiet» = saved by the Windows passkey manager: an open editor stays open and a failure is thrown
  // (Windows must not tell the site a passkey exists that was never stored).
  // v1.2.64: the answer says whether the record is really stored, so a window never closes over unsaved text.
  // «keepEditor»: a password caught by the extension must not close a window the user is typing in.
  async function saveItem(id: string, draftIn: EntryData, existing?: OpenItem | null, quiet = false, keepEditor = quiet): Promise<boolean> {
    const account = findAccount(id);
    // v1.2.53: a category chosen by hand (editor, row menu) stays: the automatic tools skip it from now on.
    // A deleted category empties its records without making that an owner choice («catBy: "freed"»).
    const freed = draftIn.fields?.catBy === "freed";
    const draft: EntryData = freed
      ? { ...draftIn, fields: { ...draftIn.fields, catBy: "" } }
      : (existing ? (draftIn.categoryId || null) !== (existing.data.categoryId || null) : Boolean(draftIn.categoryId))
        ? { ...draftIn, fields: { ...draftIn.fields, catBy: "user" } }
        : draftIn;
    await refuseOfficeCopy(account, draft);
    if (quiet && (!account || account.source !== "local" || account.locked || !account.token || !account.privateKey)) throw new Error("passkey_vault_closed");
    if (account?.source === "ekip") {
      // v1.2.5: Ekip Merkezi records have no favorite field server-side; keep stars locally on this device.
      if (existing) writeEkipStar(account.accountId, existing.id, Boolean(draft.favorite || draft.quickAccess));
      const wasStarred = existing ? Boolean(existing.data.favorite || existing.data.quickAccess) : false;
      if (existing && Boolean(draft.favorite || draft.quickAccess) !== wasStarred && draft.name === existing.data.name && (draft.logins[0]?.pass || "") === (existing.data.logins[0]?.pass || "") && draft.note === existing.data.note && draft.url === existing.data.url) {
        const starred = Boolean(draft.favorite || draft.quickAccess);
        patch(account.accountId, (row) => ({ ...row, items: row.items.map((item) => (item.id === existing.id ? { ...item, data: { ...item.data, favorite: starred, quickAccess: starred } } : item)) }));
        if (!keepEditor) setEditor(null);
        return true;
      }
      await saveEkipItem(account.user.email, normalizeEntry({ ...draft, modifiedAt: new Date().toISOString() }), existing);
      await refresh(account.accountId);
      if (!keepEditor) setEditor(null);
      return true;
    }
    if (account?.source === "demo") {
      if (!account.privateKey) return false;
      const demoData = normalizeEntry({ ...draft, modifiedAt: new Date().toISOString() });
      const prevDemo = existing ? primaryLogin(existing.data)?.pass || "" : "";
      const nextDemo = primaryLogin(demoData)?.pass || "";
      if (existing && nextDemo && nextDemo !== prevDemo && demoData.logins[0]) {
        demoData.logins[0].history = appendPasswordHistory(demoData.logins[0].history, prevDemo, nextDemo);
        demoData.logins[0].passwordChangedAt = new Date().toISOString();
      }
      const saved = await sealDemoItem(account.user.email, account.user.publicKey, account.privateKey, demoData, existing);
      patch(account.accountId, (row) => {
        const items = existing ? row.items.map((item) => (item.id === existing.id ? saved : item)) : [...row.items, saved];
        return { ...row, items, sealedItems: items, itemCount: items.filter((item) => !item.deletedAt).length };
      });
      if (!keepEditor) setEditor(null);
      return true;
    }
    if (!account?.token || !account.privateKey) {
      // v1.2.64: this used to end without a word, and the window closed as if the record had been saved.
      pushToast({ text: settings.lang === "en" ? "Not saved: this vault is locked. Unlock it and save again." : "Kaydedilemedi: bu kasa kilitli. Kilidi açıp yeniden kaydet.", tone: "error" });
      return false;
    }
    try {
      const email = account.user.email;
      const data = normalizeEntry({ ...draft, modifiedAt: new Date().toISOString() });
      const previous = existing ? primaryLogin(existing.data)?.pass : "";
      const nextPass = primaryLogin(data)?.pass || "";
      if (existing && nextPass && nextPass !== previous) {
        const login = data.logins[0];
        if (login) {
          login.history = appendPasswordHistory(login.history, previous || "", nextPass);
          login.passwordChangedAt = new Date().toISOString();
        }
      }
      const recipients = existing ? [{ email, publicKey: account.user.publicKey }] : await officeRecipients(account);
      const sealed = await sealItem(data, recipients, existing?.aesKey);
      const expiresOn = data.logins[0] && !data.logins[0].neverExpires ? data.logins[0].expiresOn : data.fields.membership || null;
      if (existing) {
        await api(`vault/items/${existing.id}`, {
          method: "PATCH",
          token: account.token,
          body: { iv: sealed.iv, ct: sealed.ct, wraps: { ...existing.wraps, ...sealed.wraps }, expiresOn, baseRevision: existing.revision },
        });
      } else {
        await api("vault/items", {
          token: account.token,
          body: { iv: sealed.iv, ct: sealed.ct, wraps: sealed.wraps, expiresOn, acl: recipients.map((peer) => ({ email: peer.email, permission: "edit" })) },
        });
      }
      const linked = data.logins[0]?.linkedGroupId;
      if (linked && nextPass && nextPass !== previous) {
        for (const item of account.items) {
          if (item.id === existing?.id) continue;
          let changed = false;
          const copy = normalizeEntry(item.data);
          for (const login of copy.logins) {
            if (login.linkedGroupId === linked && login.pass !== nextPass) {
              login.history = appendPasswordHistory(login.history, login.pass, nextPass);
              login.pass = nextPass;
              login.passwordChangedAt = new Date().toISOString();
              changed = true;
            }
          }
          if (changed) {
            const again = await sealItem(copy, recipients, item.aesKey);
            await api(`vault/items/${item.id}`, {
              method: "PATCH",
              token: account.token,
              body: { iv: again.iv, ct: again.ct, wraps: { ...item.wraps, ...again.wraps }, baseRevision: item.revision, force: true },
            });
          }
        }
      }
      await refresh(email);
      if (!keepEditor) setEditor(null);
      return true;
    } catch (error) {
      if (quiet) throw error;
      pushToast({ text: errorText(settings.lang, error instanceof ApiError ? error.code : "generic"), tone: "error" });
      return false;
    }
  }

  async function trashItem(item: OpenItem) {
    const account = accountsRef.current.find((row) => row.items.some((entry) => entry.id === item.id)) || findAccount(item.via[0]);
    if (account?.source === "ekip") {
      await deleteEkipItem(account.user.email, item.id);
      await refresh(account.accountId);
      return;
    }
    if (account?.source === "demo") {
      patch(account.accountId, (row) => {
        const items = row.items.map((entry) => (entry.id === item.id ? { ...entry, deletedAt: new Date().toISOString() } : entry));
        return { ...row, items, sealedItems: items, itemCount: items.filter((entry) => !entry.deletedAt).length };
      });
      return;
    }
    if (!account?.token) return;
    await api(`vault/items/${item.id}`, { method: "DELETE", token: account.token });
    await refresh(account.accountId);
  }

  async function restoreItem(item: OpenItem) {
    const account = accountsRef.current.find((row) => row.items.some((entry) => entry.id === item.id)) || accountsRef.current.find((row) => row.user.email === item.via[0]);
    if (account?.source === "demo") {
      patch(account.accountId, (row) => {
        const items = row.items.map((entry) => (entry.id === item.id ? { ...entry, deletedAt: null } : entry));
        return { ...row, items, sealedItems: items, itemCount: items.filter((entry) => !entry.deletedAt).length };
      });
      return;
    }
    if (!account?.token) return;
    await api(`vault/items/${item.id}/restore`, { token: account.token, body: {} });
    await refresh(account.user.email);
  }

  async function copyMove(item: OpenItem, target: string, move: boolean) {
    const dest = accountsRef.current.find((row) => row.user.email === target);
    const source = accountsRef.current.find((row) => row.user.email === item.via[0]);
    if (!dest || dest.locked) return;
    await refuseOfficeCopy(dest, item.data);
    if (dest.source === "demo") {
      if (!dest.privateKey) return;
      const saved = await sealDemoItem(target, dest.user.publicKey, dest.privateKey, item.data);
      patch(dest.accountId, (row) => {
        const items = [...row.items, saved];
        return { ...row, items, sealedItems: items, itemCount: items.filter((entry) => !entry.deletedAt).length };
      });
      if (move && source?.source === "demo") await trashItem(item);
      return;
    }
    if (!dest.token) return;
    const sealed = await sealItem(item.data, [{ email: target, publicKey: dest.user.publicKey }]);
    await api("vault/items", {
      token: dest.token,
      body: { iv: sealed.iv, ct: sealed.ct, wraps: sealed.wraps, expiresOn: item.expiresOn, acl: [{ email: target, permission: "edit" }] },
    });
    if (move && source?.token) await api(`vault/items/${item.id}`, { method: "DELETE", token: source.token });
    await refresh(target);
    if (source) await refresh(source.user.email);
  }

  async function shareItem(item: OpenItem, email: string, permission: "view" | "edit") {
    if (!requirePro("share")) return;
    const account = accountsRef.current.find((row) => row.user.email === item.via[0]);
    if (!account?.token) return;
    const key = await api<{ publicKey: string }>(`keys?email=${encodeURIComponent(email)}`, { token: account.token });
    const wrapped = await wrapKeyFor(item.aesKey, key.publicKey);
    const acl = [...item.acl.filter((row) => row.email !== email), { email, permission, source: "share" }];
    await api(`vault/items/${item.id}/acl`, {
      token: account.token,
      body: { wraps: { ...item.wraps, [email]: wrapped }, acl: acl.map((row) => ({ email: row.email, permission: row.permission })) },
    });
    await refresh(account.user.email);
  }

  async function revokeShare(item: OpenItem, email: string) {
    const account = accountsRef.current.find((row) => row.user.email === item.via[0]);
    if (!account?.token) return;
    const wraps = { ...item.wraps };
    delete wraps[email];
    const acl = item.acl.filter((row) => row.email !== email).map((row) => ({ email: row.email, permission: row.permission }));
    await api(`vault/items/${item.id}/acl`, { token: account.token, body: { wraps, acl } });
    await refresh(account.user.email);
  }

  async function copySecret(value: string, customToast?: string) {
    if (settings.askBeforePaste && !window.confirm(settings.lang === "tr" ? "Panoya kopyalansın mı?" : "Copy to clipboard?")) return;
    await copyText(value);
    const seconds = settings.clipboardSeconds;
    if (settings.notifications.copied) {
      const msg = customToast
        ? customToast
        : seconds > 0 ? t("toast.copied", { n: seconds }) : (settings.lang === "tr" ? "Panoya kopyalandı" : "Copied to clipboard");
      pushToast({ text: msg });
    }
    if (clipTimer.current) {
      window.clearTimeout(clipTimer.current);
      clipTimer.current = null;
    }
    if (seconds > 0) {
      clipTimer.current = window.setTimeout(() => {
        clipTimer.current = null;
        void clearClipboardIfMatch(value).then(() => {
          if (settings.notifications.clipboardCleared) pushToast({ text: t("toast.cleared") });
        });
      }, seconds * 1000);
    }
  }

  function isPro() {
    return true;
  }

  function requirePro(_feature: string) {
    return true;
  }

  async function reloadTeams() {
    const account = accountsRef.current.find((row) => row.user.email === active && !row.locked);
    if (!account?.token) return;
    const data = await api<{ teams: Team[] }>("teams", { token: account.token });
    setTeams(data.teams);
  }

  async function setPin(email: string, pin: string) {
    const account = accountsRef.current.find((row) => row.user.email === email);
    if (!account?.vaultRaw) return;
    await savePinWrap(email, pin, account.vaultRaw);
  }

  useEffect(() => {
    const readyTimer = window.setTimeout(() => setReady(true), 2000);
    try {
      const loaded = loadSettings();
      setSettingsState(loaded);
      document.documentElement.lang = loaded.lang;
      const dark = loaded.theme === "dark" || (loaded.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    } catch (err) {
      console.error(err);
    }
    // Synchronously restore remembered accounts (localStorage) before the first real paint.
    const rememberedNow = readRememberedAccounts();
    if (rememberedNow.length) {
      setAccounts((prev) => (prev.length ? prev : rememberedNow.map(lockedFromRemembered)));
      setActive((current) => current || rememberedNow[0].accountId);
    }
    void (async () => {
      const restore = async () => {
        const metaKeys: IDBValidKey[] = await idbKeys("meta").catch(() => []);
        const rememberKeys: IDBValidKey[] = await idbKeys("remember").catch(() => []);
        const keys = [...metaKeys, ...rememberKeys.filter((key) => !metaKeys.includes(key))];
        const restored: Account[] = [];
        const rememberedRows = readRememberedAccounts();
        for (const key of keys) {
          const email = String(key);
          if (email.endsWith("@demo.169.local")) {
            await wipeAccount(email).catch(() => undefined);
            continue;
          }
          const meta = await idbGet<{ label: string; color: string; count: number }>("meta", email).catch(() => null);
          restored.push({
            accountId: email,
            source: email.startsWith("ekip:") ? "ekip" : "local",
            user: {
              id: "",
              email: email.startsWith("ekip:") ? email.slice(5) : email,
              plan: "pro",
              isDemo: email.endsWith("@demo.169.local"),
              source: email.startsWith("ekip:") ? "ekip" : "local",
              displayLabel: meta?.label || email,
              avatarColor: meta?.color || "emerald",
              alternateEmail: "",
              publicKey: "",
              encPriv: { iv: "", ct: "" },
              recPriv: { iv: "", ct: "" },
              kdfSalt: "",
              devUnlock: true,
            },
            token: null,
            locked: true,
            vaultRaw: null,
            privateKey: null,
            items: [],
            folders: [],
            cats: [],
            secrets: EMPTY_SECRETS,
            itemCount: meta?.count || 0,
            sync: "idle",
            pendingTotp: false,
          });
        }
        for (const row of rememberedRows) {
          if (!restored.some((account) => account.accountId === row.accountId)) restored.push(lockedFromRemembered(row));
        }
        for (const account of restored) {
          rememberAccount({
            accountId: account.accountId,
            email: account.user.email,
            label: account.user.displayLabel || account.user.email,
            color: account.user.avatarColor || "emerald",
            source: account.source === "ekip" ? "ekip" : "local",
            count: account.itemCount,
          });
        }
        if (restored.length) {
          setAccounts((prev) => {
            // Keep accounts the user already unlocked while startup restore was running.
            const merged = restored.map((account) => {
              const live = prev.find((row) => row.accountId === account.accountId);
              return live && !live.locked ? live : account;
            });
            for (const live of prev) if (!merged.some((row) => row.accountId === live.accountId)) merged.push(live);
            return merged;
          });
          setActive((current) => current || restored[0].accountId);
        }
      };
      try {
        await Promise.race([
          restore(),
          new Promise((resolve) => window.setTimeout(resolve, 2000)),
        ]);
      } catch (err) {
        console.error(err);
      } finally {
        window.clearTimeout(readyTimer);
        setReady(true);
      }
      try {
        const params = new URLSearchParams(window.location.search);
        const oobCode = params.get("oobCode") || "";
        const email = (params.get("email") || "").trim().toLowerCase();
        if (params.get("emailReset") === "1" || params.get("mode") === "resetPassword" || oobCode) {
          // v1.2.52: back from the e-mail page → go on with the temporary password, do not offer to send another link.
          setResetOffer({ email, oobCode, fromLink: !oobCode });
          window.history.replaceState(null, "", window.location.pathname);
        }
        if (
          params.get("demo") === "1" &&
          (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
        ) {
          const demoAcc = await openDemoAccount("demo@demo.169.local", "Demo1234!", "Demo", "emerald", "personal");
          setActive(demoAcc.accountId);
        }
      } catch {
        /* reset links are optional */
      }
    })();
    const electron = Boolean(window.desktopBridge || window.pm169Desktop) || /Electron/i.test(navigator.userAgent);
    if ("serviceWorker" in navigator) {
      if (electron) {
        void navigator.serviceWorker.getRegistrations().then((rows) => rows.forEach((row) => row.unregister())).catch(() => undefined);
        if (window.caches) void caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))).catch(() => undefined);
      } else {
        void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      }
    }
    return () => window.clearTimeout(readyTimer);
  }, []);

  useEffect(() => {
    const bump = () => {
      lastActive.current = Date.now();
    };
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    const timer = window.setInterval(() => {
      if (settings.autoLockMode === "never" || settings.autoLockMode === "until_device_restart") return;
      if (Date.now() - lastActive.current > settings.autoLockMinutes * 60000) lockAll();
    }, 4000);
    const onHide = () => {
      if (document.hidden && settings.lockOnSleep && !phoneEkipGoogleOpen()) lockAll();
    };
    document.addEventListener("visibilitychange", onHide);
    window.pm169Desktop?.onLock(() => lockAll());
    window.desktopBridge?.onSleep?.(() => {
      if (settings.lockOnSleep) lockAll();
    });
    try {
      localStorage.setItem("pm169-lock-prefs", JSON.stringify({
        mode: settings.autoLockMode === "until_device_restart" || settings.autoLockMode === "never" ? "until_device_restart" : "idle",
        minutes: settings.autoLockMinutes,
        lockOnSleep: settings.lockOnSleep,
      }));
      localStorage.setItem("pm169-fill-prefs", JSON.stringify({
        autofillConfirm: settings.autofillConfirm,
        autofillAll: settings.autofillAll,
        fieldIcon: settings.browserUi.fieldIcon,
      }));
    } catch {
      /* ignore */
    }
    void window.desktopBridge?.setStartup?.(settings.startOnBoot);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [settings.autoLockMode, settings.autoLockMinutes, settings.lockOnSleep, settings.notifications.autoLock, settings.autofillConfirm, settings.autofillAll, settings.browserUi.fieldIcon, settings.startOnBoot]);

  useEffect(() => {
    const unlocked = accounts.some((a) => !a.locked);
    // v1.2.58: the vault names (never a record) so the extension's save panel can offer «save into…».
    const vaults = accounts.map((a) => ({
      id: a.accountId,
      label: a.source === "ekip" ? "Ekip Merkezi" : `${a.user.accountKind === "office" ? (settings.lang === "en" ? "Office" : "Ofis") : (settings.lang === "en" ? "Personal" : "Kişisel")} · ${a.user.displayLabel || a.user.email}`,
      kind: a.source === "ekip" ? "ekip" : a.user.accountKind === "office" ? "office" : "personal",
      locked: Boolean(a.locked),
    }));
    void window.desktopBridge?.setVaultState?.({ unlocked, accountCount: accounts.length, lang: settings.lang, vaults, clipboardSeconds: settings.clipboardSeconds });
    const bridgeEntries = unlocked
      ? accounts
          .filter((a) => !a.locked)
          .flatMap((a) =>
            a.items
              .filter((i) => !i.deletedAt && (i.data.kind === "web" || i.data.kind === "app"))
              .map((i) => {
                const lg = primaryLogin(i.data);
                return {
                  id: i.id,
                  account: a.accountId,
                  name: i.data.name || "",
                  url: i.data.url || "",
                  user: lg?.user || "",
                  pass: lg?.pass || "",
                  totp: lg?.totp || "",
                };
              }),
          )
      : [];
    void window.desktopBridge?.syncBridgeEntries?.(bridgeEntries);
  }, [accounts, settings.lang]);

  // v1.2.37: one rule for passwords caught by the browser extension and by phone autofill: every open account is searched.
  const saveCaughtRef = useRef<(caught: CaughtLogin, hold?: boolean) => Promise<boolean>>(async () => false);
  // v1.2.58: a changed OFFICE password caught while the office vault is locked. Memory only, one per site + user, until
  // that vault opens: it used to become a new personal record and the office kept the old password.
  const officeHeld = useRef(new Map<string, CaughtLogin>());
  const officeAsked = useRef(new Set<string>());
  saveCaughtRef.current = async (caught, hold = false) => {
    let plan = planCaughtLogin(accountsRef.current, caught);
    // v1.2.58: the user picked the vault in the extension's save panel. A locked pick waits for that vault, like an office one.
    const picked = caught.into ? accountsRef.current.find((row) => row.accountId === caught.into) : undefined;
    if (plan.kind === "create" && picked?.locked) {
      const key = `${loginHost(caught.host)}|${caught.user.trim().toLowerCase()}|${picked.accountId}`;
      const opened = picked.source === "ekip" && !officeAsked.current.has(key) && await unlockRememberedEkip(picked.accountId);
      if (opened) plan = planCaughtLogin(accountsRef.current, caught);
      else {
        if (hold) officeHeld.current.set(key, caught);
        window.dispatchEvent(new CustomEvent("pm169:unlock", { detail: picked.accountId }));
        pushToast({ text: settings.lang === "en" ? "Open the chosen vault; the login is saved there as soon as it opens." : "Seçtiğin kasayı aç; kasa açılınca giriş oraya kaydedilir.", tone: "error" });
        officeAsked.current.add(key);
        return false;
      }
    }
    const office = plan.kind === "create" && !picked ? accountsRef.current.find((row) => row.source === "ekip" && row.locked) : undefined;
    if (office && plan.kind === "create" && await isOfficeCopy(plan.data, readOfficeFp())) {
      const key = `${loginHost(caught.host)}|${caught.user.trim().toLowerCase()}`;
      const opened = !officeAsked.current.has(key) && await unlockRememberedEkip(office.accountId);
      if (opened) plan = planCaughtLogin(accountsRef.current, caught);
      else {
        if (hold) officeHeld.current.set(key, caught);
        if (hold || !officeAsked.current.has(key)) {
          window.dispatchEvent(new CustomEvent("pm169:unlock", { detail: office.accountId }));
          pushToast({ text: settings.lang === "en" ? "This is an office password. Open the Ekip Merkezi vault first; it is saved there as soon as the vault opens." : "Bu bir ofis şifresi. Önce Ekip Merkezi kasasını aç; kasa açılınca oraya kaydedilir.", tone: "error" });
        }
        officeAsked.current.add(key);
        return false;
      }
    }
    if (plan.kind === "same") return true;
    if (plan.kind === "none") return false;
    if (!(await saveItem(plan.accountId, plan.data, plan.kind === "update" ? plan.item : null, false, true))) return false;
    const name = plan.data.name;
    pushToast({ text: plan.kind === "update"
      ? (settings.lang === "en" ? `Updated password for ${name}.` : `${name} şifresi güncellendi.`)
      : (settings.lang === "en" ? `Saved new login for ${name}.` : `${name} için yeni şifre kaydedildi.`), tone: "ok" });
    return true;
  };

  // v1.2.58: the office vault is open now: write what waited for it.
  // A vault picked in the save panel waits the same way, and is written as soon as that vault opens.
  const openIds = accounts.filter((row) => !row.locked).map((row) => row.accountId).sort().join("|");
  useEffect(() => {
    const isOpen = (id: string) => accountsRef.current.some((row) => row.accountId === id && !row.locked);
    const officeOpen = accountsRef.current.some((row) => row.source === "ekip" && !row.locked);
    const waiting = [...officeHeld.current.entries()].filter(([, caught]) => caught.into ? isOpen(caught.into) : officeOpen);
    if (!waiting.length) return;
    officeAsked.current.clear();
    void (async () => {
      for (const [key, caught] of waiting) {
        if (await saveCaughtRef.current(caught).catch(() => false)) officeHeld.current.delete(key);
        else pushToast({ text: settings.lang === "en" ? "The office password could not be saved." : "Ofis şifresi kaydedilemedi.", tone: "error" });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openIds]);

  // v1.2.37: phone autofill — bring in passwords caught by other apps first, then hand over the current logins.
  const phoneFillBusy = useRef(false);
  useEffect(() => {
    if (!hasPhoneBio() || !ready) return;
    const run = async () => {
      if (phoneFillBusy.current || document.hidden) return;
      phoneFillBusy.current = true;
      try {
        if (accountsRef.current.some((row) => !row.locked)) {
          for (const caught of await phoneCaughtLogins()) {
            // The record sits in an account that is still locked: keep it waiting.
            if (caught.account && accountsRef.current.some((row) => row.accountId === caught.account && row.locked)) continue;
            if (await saveCaughtRef.current(caught).catch(() => false)) await dropPhoneCaught([caught.id]);
          }
        }
        await syncPhoneAutofill(accountsRef.current);
      } catch { /* tried again at the next change */ } finally { phoneFillBusy.current = false; }
    };
    const timer = window.setTimeout(() => void run(), 1500);
    const onShow = () => { if (!document.hidden) void run(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onShow); };
  }, [accounts, ready]);

  // v1.2.59: Windows passkey manager — requests from desktop/passkeyProvider.cjs.
  const saveItemRef = useRef(saveItem);
  saveItemRef.current = saveItem;
  const langRef = useRef(settings.lang);
  langRef.current = settings.lang;
  useEffect(() => {
    const bridge = window.desktopBridge;
    if (!bridge?.onPasskeyOp || !bridge.passkeyAnswer) return;
    const until = (test: () => boolean, signal: AbortSignal, ms: number) =>
      new Promise<boolean>((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (test()) return resolve(true);
          if (signal.aborted || Date.now() - started > ms) return resolve(false);
          window.setTimeout(tick, 300);
        };
        tick();
      });
    const host = createPasskeyHost({
      accounts: () => accountsRef.current,
      activeId: () => activeRef.current || "",
      lang: () => (langRef.current === "en" ? "en" : "tr"),
      toast: (text, tone) => pushToast({ text, tone }),
      save: async (accountId, data) => { if (!(await saveItemRef.current(accountId, data, null, true))) throw new Error("not_saved"); },
      waitForUnlock: async (signal) => {
        void bridge.passkeyShow?.();
        const locked = accountsRef.current.find((row) => row.source === "local" && row.locked);
        if (locked) window.dispatchEvent(new CustomEvent("pm169:unlock", { detail: locked.accountId }));
        return until(() => personalOpen(accountsRef.current).length > 0, signal, 150_000);
      },
      pick: (choices, signal) =>
        new Promise((resolve) => {
          void bridge.passkeyShow?.();
          let done = false;
          const finish = (id: string | null) => { if (!done) { done = true; resolve(id); } };
          signal.addEventListener("abort", () => { finish(null); window.dispatchEvent(new CustomEvent("pm169:passkey-pick", { detail: null })); });
          window.dispatchEvent(new CustomEvent("pm169:passkey-pick", { detail: { choices, resolve: finish } }));
        }),
    });
    bridge.onPasskeyOp((msg) => {
      void host.handle(msg).then((value) => bridge.passkeyAnswer?.(String(msg.id || ""), value as Record<string, unknown>));
    });
    bridge.onPasskeyCancel?.((msg) => host.abort(String(msg.id || "")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Windows lists the passkeys by name before it asks 169 (no keys leave the app).
  const passkeyList = useMemo(() => JSON.stringify(windowsCredentialList(accounts)), [accounts]);
  useEffect(() => {
    if (!window.desktopBridge?.passkeySync || !accounts.some((row) => !row.locked)) return;
    void window.desktopBridge.passkeySync(JSON.parse(passkeyList)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passkeyList]);

  // v1.2.60: «Ekle → Not» in the browser extension — a secure note, into the chosen (or first open personal) vault.
  const accountsRef2 = useRef(accounts);
  accountsRef2.current = accounts;
  useEffect(() => {
    window.desktopBridge?.onBridgeSaveNote?.((payload) => {
      const list = accountsRef2.current.filter((a) => !a.locked);
      const target = list.find((a) => a.accountId === payload?.account) || list.find((a) => a.source !== "ekip") || list[0];
      if (!target || !(payload?.title || payload?.text)) return;
      const draft = emptyEntry("memo");
      draft.name = payload.title || (settings.lang === "en" ? "Note" : "Not");
      draft.body = payload.text || "";
      if (payload.url) draft.url = payload.url;
      void saveItemRef.current(target.accountId, draft, null, true)
        .then((ok) => ok && pushToast({ text: settings.lang === "en" ? "Note saved from the browser." : "Tarayıcıdan not kaydedildi.", tone: "ok" }))
        .catch(() => pushToast({ text: settings.lang === "en" ? "The note could not be saved." : "Not kaydedilemedi.", tone: "error" }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.desktopBridge?.onBridgeSaveCredential?.((payload) => {
      if (!payload?.password) return;
      const caught = { host: payload.url || payload.origin, url: payload.url || payload.origin, title: payload.title, user: payload.username || "", pass: payload.password, into: payload.account || undefined };
      void saveCaughtRef.current(caught, true).catch(() => pushToast({ text: settings.lang === "en" ? "The password could not be saved." : "Şifre kaydedilemedi.", tone: "error" }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unlockedItems = accounts.flatMap((account) =>
      account.locked ? [] : account.items.map((item) => ({ item, accountId: account.accountId })),
    );
    if (!unlockedItems.length) return;
    void dispatchDueNotifications(unlockedItems, settings.lang);
    const timer = window.setInterval(() => {
      void dispatchDueNotifications(unlockedItems, settings.lang);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [accounts, settings.lang]);

  const safeAccounts = useMemo(
    () => accounts.map((account) => ({
      ...account,
      items: (Array.isArray(account.items) ? account.items : []).filter((item) => item && typeof item === "object").map(sanitizeOpenItem),
    })),
    [accounts],
  );

  const value = useMemo<Ctx>(
    () => ({
      ready, settings, setSettings, t, accounts: safeAccounts, active, setActive, view, setView, query, setQuery, busy, googleWaiting, toast, setToast: pushToast,
      recovery, clearRecovery: () => setRecovery(""), registerOffer, clearRegisterOffer: () => setRegisterOffer(null), onboarding, createVault, unlockGoogle, clearOnboarding: () => setOnboarding(null), paywall, setPaywall, editor, setEditor, expiryEditor, setExpiryEditor, login, loginGoogle, cancelGoogle, register, recover,
      resetOffer, openReset, clearReset: () => setResetOffer(null), deleteAccount, sendResetLink, verifyResetGoogle, verifyResetLink, finishEmailReset, openUndoReset, undoEmailReset, cancelPendingReset, ekipCloudOffer, connectEkipFromCloud, dismissEkipCloudOffer,
      connectEkip, unlockEkip, ekipNeedsSetup, setupEkip, ekipAddOfficeAll, pendingEkip, cancelPendingEkip, unlockRememberedEkip, importEntries, duplicateCount, removeDuplicates, clearVaultItems, vaultJob,
      unlockPassword, quickCheckMaster, unlockPin: unlockPinFn, unlockDevice: unlockDeviceFn, unlockBiometric, enableBiometric, disableBiometric, confirmTotp, turnOffTwoFactor, changeMasterPassword, renewRecoveryCode, turnOnTwoStep, renewBackupCodes, setEmailReset, lock, lockAll, logout, refresh,
      saveItem, bulkSetCategory, bulkAssignCategories, bulkRename, bulkSetFields, purgeTrash, confirmOwner, trashItem, restoreItem, copyMove, shareItem, revokeShare, copySecret, saveCategories, navVersion, pushNavOrder, signupEmail, finishEmailSignup, resendSignupEmail, cancelSignup, deleteCategory, isPro, requirePro, teams, reloadTeams,
      genHistory, pushHistory: (password) => setGenHistory((prev) => [password, ...prev].slice(0, 30)), setPin,
    }),
    [ready, settings, accounts, safeAccounts, active, view, query, busy, googleWaiting, toast, recovery, registerOffer, onboarding, resetOffer, paywall, editor, expiryEditor, teams, genHistory, pendingEkip, vaultJob, ekipCloudOffer, navVersion],
  );

  return <VaultCtx.Provider value={value}>{children}</VaultCtx.Provider>;
}

export function useVault() {
  const ctx = useContext(VaultCtx);
  if (!ctx) throw new Error("vault");
  return ctx;
}

