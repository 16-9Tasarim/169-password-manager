"use client";
import type React from "react";

import { backToAppUrl } from "@/client/backToApp";
import { isPhoneApp } from "@/native/googleSignIn";
import { readResetProgress } from "@/client/resetProgress";
import { Fragment, type ReactNode, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Type, Wand2, GripVertical, ChevronRight, ChevronDown, ChevronUp, ArrowDownAZ, AppWindow, ArrowLeft, Bookmark, Building2, CalendarDays, Check, Clock3, Cloud, Copy, CreditCard, Database, Download, ExternalLink, Eye, EyeOff, Fingerprint, Globe, History, KeyRound, Keyboard, Landmark, LayoutGrid, LifeBuoy, Link2, Loader2, Lock, Mail, Monitor, MonitorSmartphone, NotebookPen, Pencil, Plus, Puzzle, ScrollText, Search, Settings, Send, Share2, Shield, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Star, FileCheck2, StickyNote, Tag, CheckSquare, MoreHorizontal, Unlock, LogOut, Trash2, Upload, User, Users, Wifi, X, QrCode, Repeat, Ticket } from "lucide-react";
import { api, ApiError } from "@/client/api";
import { applyCustom, moveId, navUses, noteNavUse, readNavPrefs, resetNavPrefs, saveNavPrefs, weeklySmartOrder } from "@/client/navOrder";
import { aesFromRaw, encryptJson, randomBase32, sha256Hex, totpCode } from "@/client/crypto";
import { BreachMonitor, SecurityDashboard, useSecurityBadge } from "@/ui/SecurityDashboard";
import { IMPORT_FORMATS, IMPORT_FORMAT_LABELS, detectFormat, parseImport, type ImportFormat } from "@/client/importers";
import { hostOf, safeHttpUrl } from "@/client/match";
import { DEFAULT_GEN, generatePassword, type GenOptions } from "@/client/passwords";
import { fillMissingEnglish } from "@/client/identityLocale";
import { BUILTIN_TEMPLATES } from "@/client/settings";
import { noteUse, topUsed } from "@/client/usage";
import { wifiQrText } from "@/client/wifiQr";
import { OtherComputerGuide, SecretKeyCard } from "@/ui/SecretKeyCard";
import { PasswordSecurityCard } from "@/ui/PasswordSecurityCard";
import { addressText, CUSTOM_KEY, moveField, parseCustomFields, serializeCustomFields, type CustomField } from "@/client/customFields";
import { DevicesView, DeviceWatch, PublicLeftovers, PublicModeToggle, PublicSession, wipeThisComputer } from "@/ui/DevicesView";
import { AccountTag, ScopeBar, accountName, setAccountNick } from "@/ui/accountScope";
import { ShotFill, shotKindsFor } from "@/ui/ShotFill";
import { isPublicMode } from "@/client/devices";
import { bioName } from "@/client/bioName";
import { NoteComposer } from "@/ui/NoteComposer";
import { suggestedEndDate, shortUrl } from "@/client/noteDate";
import { generateInviteCode, inviteMessage, looksLikeInviteCode, pendingInvite, setPendingInvite } from "@/client/inviteCode";
import { collectSubs, daysUntil, subTotals } from "@/client/subscriptions";
import { sendNativeNotification } from "@/client/notifications";
import { buildDigest, digestDue, digestState, DIGEST_OFF, markDigestSent } from "@/client/weeklyDigest";
import { BANK_ACCOUNT_TYPES, BANK_CURRENCIES, emptyEntry, emptyLogin, entryPassword, EXPIRY_CATEGORIES, isExpiryReminderEntry, primaryLogin, type Category, type EntryData, type Kind, type OpenItem } from "@/client/types";
import { brand } from "@/brand";
import { applyNativeChrome } from "@/native/bridge";
import pkg from "../../package.json";
import { WEB_BUILD_ID } from "@/client/webBuild";
import { detectEmbeddedDesktop, shouldShowDesktopUpdateBanner, shouldShowWebReloadBanner } from "@/client/updatePolicy";
import { vaultSurface } from "@/client/accountShell";

import { lockedStartupScreen } from "@/client/rememberedAccounts";
import { vaultJobPercent } from "@/client/bulkVault";
import { composeSelectedAddress, normalizeTurkishAddressQuery, searchAddressSuggestions, type AddressSuggestion } from "@/client/addressLookup";
import { cleanIdentityPhones, cleanPhoneOnSave, formatTurkishPhoneInput, prefillPhoneOnFocus } from "@/client/phoneFormat";
import { generateNetscapeBookmarksHtml, parseNetscapeBookmarksHtml, type BookmarkRecord } from "@/client/bookmarks";
import { BM_BY, BM_FIELD, bmFixes, BM_SEP, bmCatOf, bmCounts, bmParent, bmSuggestions, inBmCat } from "@/client/bookmarkCats";
import { DEFAULT_SHORTCUTS, SHORTCUT_META, displayShortcut, findShortcutConflict, formatKeyEvent, loadShortcuts, matchesShortcut, resetShortcuts, saveShortcuts, toElectronAccelerator, type ShortcutAction, type ShortcutMap } from "@/client/shortcuts";
import { ErrorBoundary } from "@/ui/ErrorBoundary";
import { SaveHead, useTopEscape } from "@/ui/SaveHead";
import { draftNeedsSave, nameOrFallback } from "@/client/editorDraft";
import { useVault, VaultProvider, vaultErrorCode, type Account } from "@/ui/state";
import { hasBioWrap } from "@/client/idb";
import { bioAutoAsked, hasPhoneBio, phoneBioAvailable, phoneKind } from "@/native/phoneBio";
import { openChromeAutofillSettings, openPhoneAutofillSettings, phoneAutofillState, type PhoneAutofillState } from "@/native/phoneAutofill";
import { errorText } from "@/i18n";
import { DocumentsView } from "@/ui/DocumentsView";
import { NotesView } from "@/ui/NotesView";
import { isBook } from "@/client/books";

/** v1.2.62: a book in Favourites / search opens its own book window on the Books tab. */
function openBook(v: { setView: (view: string) => void }, id: string) {
  try { window.localStorage.setItem("pm169.notesTab", "books"); window.sessionStorage.setItem("pm169.openBook", id); } catch { /* ignore */ }
  v.setView("memo");
  window.dispatchEvent(new CustomEvent("pm169:notes-tab", { detail: "books" }));
  window.dispatchEvent(new Event("pm169:open-book"));
}
/** v1.2.65: «Kitap» in the add window → the Books tab with a new book window (the name typed so far comes along). */
function newBook(v: { setView: (view: string) => void }, name: string, account: string) {
  try { window.localStorage.setItem("pm169.notesTab", "books"); window.sessionStorage.setItem("pm169.newBook", JSON.stringify({ name: name.trim(), account })); } catch { /* ignore */ }
  v.setView("memo");
  window.dispatchEvent(new CustomEvent("pm169:notes-tab", { detail: "books" }));
  window.dispatchEvent(new Event("pm169:new-book"));
}
import { ShareLinkModal } from "@/ui/ShareLinkModal";
import { SnapshotsPanel } from "@/ui/SnapshotsPanel";
import { CalendarView } from "@/ui/CalendarView";
import { ExpiryReminderModal } from "@/ui/ExpiryReminderModal";
import { CategoryModal, CategorySidebarSection, categoryColorHex } from "@/ui/CategorySidebar";
import { ekipShareInfo, setEkipItemCats } from "@/ekip/bridge";
import { EKIP_ADMIN_EMAIL, EKIP_OFFICE_EMAILS } from "@/ekip/config";
import { ADULT_CATEGORY, AUTO_CATEGORY_NAMES, fallbackCategory, groupSuggestions, MISC_CATEGORY, planCategoryFixes, suggestCategory } from "@/client/autoCategory";
import { catTree, inGroup, leafOf, parentOf } from "@/client/catTree";
import { bookmarkTitle, cleanTitle } from "@/client/siteTitle";
import { NO_PASSWORD_CATS, sectionOf, typeSections } from "@/client/typeSections";
import { decodeSharePick, encodeSharePick } from "@/ekip/officeShare";
import { ExtensionsView } from "@/ui/ExtensionsView";
import { FirstRunWizard } from "@/ui/FirstRunWizard";
import { OfflineBackupsCard, AutoOfflineBackup } from "@/ui/OfflineBackupsCard";
import { CryptoV2SecurityCard } from "@/ui/CryptoV2SecurityCard";
import { getPinAttemptStatus, recordPinFailure, resetPinAttempts, type PinAttemptStatus } from "@/client/pinAttempts";
import { getRememberDevicePreference, isDesktopEnvironment, setRememberDevicePreference } from "@/client/secretKey";
import { AccountGlyph, BrandMark, FavoriteMark, ItemGlyph, LockMark, StrengthDot, accountTone, isWifiItem, itemSecret } from "@/ui/marks";
import type { Msg } from "@/i18n";

type NavItem = { id: string; key: Msg; icon: typeof Globe };

const VAULT_NAV: NavItem[] = [
  { id: "all", key: "nav.all", icon: LayoutGrid },
  { id: "quick", key: "nav.quick", icon: Star },
  { id: "web", key: "nav.web", icon: Globe },
  { id: "app", key: "nav.app", icon: AppWindow },
  { id: "passkey", key: "nav.passkey", icon: Fingerprint },
  { id: "identity", key: "nav.identity", icon: User },
  { id: "card", key: "nav.card", icon: CreditCard },
  { id: "bank", key: "nav.bank", icon: Landmark },
  { id: "wifi", key: "nav.wifi", icon: Wifi },
  { id: "documents", key: "nav.documents", icon: FileCheck2 },
  { id: "memo", key: "nav.notes", icon: StickyNote },
  { id: "calendar", key: "nav.calendar", icon: CalendarDays },
  { id: "bookmark", key: "nav.bookmark", icon: Bookmark },
  { id: "expiry", key: "nav.expiry", icon: Clock3 },
  { id: "trash", key: "nav.trash", icon: Trash2 },
];

const TOOL_NAV: NavItem[] = [
  { id: "security", key: "nav.security", icon: Shield },
  { id: "subs", key: "nav.subs", icon: Repeat },
  { id: "generator", key: "nav.generator", icon: KeyRound },
  { id: "import", key: "nav.import", icon: Upload },
  { id: "share", key: "nav.share", icon: Share2 },
  { id: "emergency", key: "nav.emergency", icon: LifeBuoy },
  { id: "backups", key: "nav.backups", icon: History },
  { id: "connect", key: "nav.connect", icon: Link2 },
  { id: "audit", key: "nav.audit", icon: ScrollText },
  { id: "teams", key: "nav.teams", icon: Users },
  { id: "extensions", key: "nav.extensions", icon: Puzzle },
  { id: "eco", key: "nav.eco", icon: MonitorSmartphone },
];

const MANAGE_NAV: NavItem[] = [
  { id: "admin", key: "nav.admin", icon: ShieldAlert },
  { id: "settings", key: "nav.settings", icon: Settings },
];

const VAULT_VIEWS = new Set([...VAULT_NAV.map((item) => item.id).filter((id) => id !== "memo" && id !== "calendar" && id !== "documents"), "vault"]);
const KINDS: Kind[] = ["web", "app", "identity", "card", "bank", "memo", "bookmark", "passkey"];
const MOBILE_NAV = ["all", "quick", "security", "settings"] as const;
// v1.2.61: phones have no sidebar, so «Diğer» lists every other section. Browser extensions and the platform list are for computers.
const MOBILE_MORE_HIDDEN = ["security", "extensions", "eco"];

export function VaultApp() {
  return (
    <ErrorBoundary onReset={() => window.location.reload()}>
      <VaultProvider>
        <ErrorBoundary onReset={() => window.location.reload()}>
          <Shell />
          <BreachMonitor />
          <PublicLeftovers />
        </ErrorBoundary>
      </VaultProvider>
    </ErrorBoundary>
  );
}

const KIND_LABELS: Record<Kind, { tr: string; en: string }> = {
  web: { tr: "Web", en: "Web" },
  app: { tr: "Uygulama", en: "App" },
  identity: { tr: "Kimlik", en: "Identity" },
  card: { tr: "Kredi Kartı", en: "Card" },
  bank: { tr: "Banka", en: "Bank" },
  memo: { tr: "Not", en: "Note" },
  bookmark: { tr: "Yer İmi", en: "Bookmark" },
  passkey: { tr: "Passkey", en: "Passkey" },
  document: { tr: "Belge", en: "Document" },
};

// v1.2.18: ready field sets offered for notes (Passport / Wi-Fi / Bank / ID have their own sections).
const MEMO_KITS = ["license", "server", "ssh", "insurance", "membership"];
const TEMPLATE_LABELS: Record<string, { tr: string; en: string }> = {
  freeform: { tr: "Serbest Not", en: "Freeform Note" },
  passport: { tr: "Pasaport", en: "Passport" },
  wifi: { tr: "Wi-Fi Ağı", en: "Wi-Fi Network" },
  license: { tr: "Yazılım Lisansı", en: "Software License" },
  bankmemo: { tr: "Banka Notu", en: "Bank Note" },
  idcard: { tr: "Kimlik Kartı", en: "ID Card" },
  insurance: { tr: "Sigorta Poliçesi", en: "Insurance Policy" },
  membership: { tr: "Üyelik / Abonelik", en: "Membership / Subscription" },
  ssh: { tr: "SSH Anahtarı", en: "SSH Key" },
  server: { tr: "Sunucu Bilgisi", en: "Server Credentials" },
  expiry: { tr: "Süre Hatırlatması", en: "Expiry Reminder" },
};

function kindLabel(kind: string, en: boolean): string {
  if (kind === "wifi") return "Wi-Fi";
  if (kind === "expiry") return en ? "Expiry Reminders" : "Süre Hatırlatmaları";
  if (kind === "book") return en ? "Books" : "Kitaplar";
  const found = KIND_LABELS[kind as Kind];
  return found ? (en ? found.en : found.tr) : kind;
}

function currencyBadge(code: string | undefined, en: boolean): string {
  const c = BANK_CURRENCIES.find((row) => row.code === (code || "TRY"));
  if (!c) return code || "TRY ₺";
  if (c.code === "XAU") return en ? "Gold" : "Altın";
  if (c.code === "OTHER") return en ? "Other" : "Diğer";
  return c.badge;
}

const TEMPLATE_FIELD_LABELS: Record<string, { tr: string; en: string; placeholderTr?: string; placeholderEn?: string; mono?: boolean }> = {
  ssid: { tr: "Ağ Adı (SSID)", en: "Network Name (SSID)", placeholderTr: "Örn. Ofis_5G", placeholderEn: "e.g. Office_5G" },
  password: { tr: "Wi-Fi Şifresi", en: "Wi-Fi Password", mono: true },
  security: { tr: "Güvenlik Türü", en: "Security Type", placeholderTr: "WPA3 / WPA2", placeholderEn: "WPA3 / WPA2" },
  router: { tr: "Modem / Yönlendirici IP", en: "Router IP", placeholderTr: "192.168.1.1", placeholderEn: "192.168.1.1", mono: true },
  fullName: { tr: "Ad Soyad", en: "Full Name" },
  passportNo: { tr: "Pasaport No", en: "Passport Number", mono: true },
  nationality: { tr: "Uyruk", en: "Nationality" },
  birthDate: { tr: "Doğum Tarihi", en: "Birth Date", placeholderTr: "GG.AA.YYYY", placeholderEn: "DD.MM.YYYY" },
  expiry: { tr: "Geçerlilik Tarihi", en: "Expiry Date", placeholderTr: "YYYY-AA-GG", placeholderEn: "YYYY-MM-DD" },
  issuedBy: { tr: "Veren Makam", en: "Issued By" },
  product: { tr: "Ürün / Yazılım", en: "Product / Software" },
  licenseKey: { tr: "Lisans Anahtarı", en: "License Key", mono: true },
  seats: { tr: "Kullanıcı Sayısı", en: "Seats" },
  expires: { tr: "Bitiş Tarihi", en: "Expires On" },
  bank: { tr: "Banka Adı", en: "Bank Name" },
  iban: { tr: "IBAN", en: "IBAN", mono: true },
  holder: { tr: "Hesap Sahibi", en: "Account Holder" },
  idNumber: { tr: "T.C. / Kimlik No", en: "ID Number", mono: true },
  issued: { tr: "Veriliş Tarihi", en: "Issued Date" },
  provider: { tr: "Sigorta Şirketi", en: "Provider" },
  policyNo: { tr: "Poliçe No", en: "Policy Number", mono: true },
  org: { tr: "Kurum / Kulüp", en: "Organization" },
  memberNo: { tr: "Üye Numarası", en: "Member Number", mono: true },
  host: { tr: "Sunucu Adresi (Host)", en: "Host", mono: true },
  user: { tr: "Kullanıcı Adı", en: "Username", mono: true },
  port: { tr: "Port", en: "Port", placeholderTr: "22", placeholderEn: "22", mono: true },
  keyHint: { tr: "Anahtar Notu", en: "Key Hint" },
  panel: { tr: "Yönetim Paneli URL", en: "Control Panel URL" },
};

const ON_MAC = typeof navigator !== "undefined" && /Macintosh|Mac OS X/i.test(navigator.userAgent || "") && !/iPhone|iPad/i.test(navigator.userAgent || "");

function defaultDraftForView(view: string): EntryData {
  if (view === "wifi") {
    const next = emptyEntry("memo");
    next.template = "wifi";
    return next;
  }
  if (view.startsWith("cat:")) {
    const next = emptyEntry("web");
    next.categoryId = view.slice(4);
    return next;
  }
  if (KINDS.includes(view as Kind)) return emptyEntry(view as Kind);
  return emptyEntry("web");
}

function detectCardNetwork(num: string): string {
  const digits = num.replace(/\D/g, "");
  if (!digits) return "";
  if (/^9792/.test(digits)) return "TROY";
  if (/^4/.test(digits)) return "VISA";
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(digits)) return "MASTERCARD";
  if (/^3[47]/.test(digits)) return "AMEX";
  return "";
}


function BookmarkSyncBar({ active, bookmarks }: { active?: Account; bookmarks: OpenItem[] }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [mode, setMode] = useState<"import" | "export" | null>(null);
  const [browsers, setBrowsers] = useState<{ id: string; name: string; kind: string; available: boolean; canDirectExport: boolean }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMode(null); };
    window.addEventListener("keydown", onKey);
    if (window.desktopBridge?.detectBookmarkBrowsers) {
      void window.desktopBridge.detectBookmarkBrowsers().then(setBrowsers).catch(() => setBrowsers([]));
    } else {
      setBrowsers([
        { id: "chrome", name: "Google Chrome", kind: "chromium", available: false, canDirectExport: false },
        { id: "edge", name: "Microsoft Edge", kind: "chromium", available: false, canDirectExport: false },
        { id: "opera", name: "Opera", kind: "chromium", available: false, canDirectExport: false },
        { id: "brave", name: "Brave", kind: "chromium", available: false, canDirectExport: false },
        { id: "safari", name: "Safari (HTML)", kind: "safari-html", available: false, canDirectExport: false },
      ]);
    }
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  async function importRecords(records: BookmarkRecord[], sourceLabel: string) {
    if (!active || !records.length) {
      v.setToast({ text: en ? "No bookmarks found to import." : "İçe aktarılacak yer imi bulunamadı.", tone: "error" });
      return;
    }
    const entries: EntryData[] = records.map((bm) => {
      const e = emptyEntry("bookmark");
      e.name = bm.name || bm.url;
      e.url = bm.url;
      if (bm.folder) e.fields.importedFolder = bm.folder;
      return e;
    });
    setMode(null);
    const res = await v.importEntries(active.accountId, entries);
    v.setToast({
      text: en
        ? `${res.saved} bookmark(s) imported from ${sourceLabel}.`
        : `${sourceLabel} üzerinden ${res.saved} yer imi kasaya alındı.`,
    });
  }

  async function handleDirectImport(browserId: string, name: string) {
    if (!window.desktopBridge?.importBrowserBookmarks || busy) return;
    setBusy(true);
    try {
      const res = await window.desktopBridge.importBrowserBookmarks(browserId);
      if (!res.ok) {
        v.setToast({ text: en ? `Could not read ${name} bookmarks.` : `${name} yer imleri okunamadı.`, tone: "error" });
        return;
      }
      await importRecords(res.items, name);
    } finally {
      setBusy(false);
    }
  }

  async function handleHtmlImport(file: File) {
    setBusy(true);
    try {
      const html = await file.text();
      const parsed = parseNetscapeBookmarksHtml(html);
      await importRecords(parsed, file.name);
    } finally {
      setBusy(false);
    }
  }

  function downloadHtml() {
    const records: BookmarkRecord[] = bookmarks
      .filter((item) => Boolean(item.data.url))
      .map((item) => ({ name: item.data.name, url: item.data.url, folder: item.data.fields.importedFolder || "" }));
    const html = generateNetscapeBookmarksHtml(records);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "169-bookmarks.html";
    a.click();
    URL.revokeObjectURL(url);
    setMode(null);
    v.setToast({ text: en ? "169-bookmarks.html downloaded." : "169-bookmarks.html indirildi." });
  }

  async function handleDirectExport(browserId: string, name: string) {
    if (!window.desktopBridge?.exportBrowserBookmarks || busy) return;
    setBusy(true);
    try {
      const records: BookmarkRecord[] = bookmarks
        .filter((item) => Boolean(item.data.url))
        .map((item) => ({ name: item.data.name, url: item.data.url, folder: item.data.fields.importedFolder || "" }));
      const res = await window.desktopBridge.exportBrowserBookmarks(browserId, records);
      if (!res.ok) {
        v.setToast({ text: en ? `Could not export to ${name}.` : `${name} tarayıcısına aktarılamadı.`, tone: "error" });
        return;
      }
      setMode(null);
      v.setToast({
        text: en
          ? `${res.added} bookmark(s) exported to ${name} ("169 Password Manager" folder).`
          : `${res.added} yer imi ${name} içine ("169 Password Manager" klasörü) aktarıldı.`,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="bookmark-sync-bar" data-testid="bookmark-sync-bar">
        <span className="muted" style={{ fontSize: 12.5 }}>
          {en ? "Sync bookmarks with Chrome, Edge, Opera, Brave & Safari" : "Chrome, Edge, Opera, Brave ve Safari ile yer imi aktarımı"}
        </span>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="ghost" data-testid="bookmark-pull-btn" disabled={!active} onClick={() => setMode("import")}>
            <Download size={14} />{en ? "Import from Browser" : "Tarayıcıdan Çek"}
          </button>
          <button type="button" className="ghost" data-testid="bookmark-push-btn" disabled={!active} onClick={() => setMode("export")}>
            <Upload size={14} />{en ? "Export to Browser" : "Tarayıcıya Yükle"}
          </button>
        </div>
      </div>

      {mode && (
        <div className="modal-back" onClick={() => setMode(null)}>
          <div className="modal" data-testid="bookmark-sync-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head-sticky">
              <strong>
                {mode === "import"
                  ? (en ? "Import Bookmarks from Browser" : "Tarayıcıdan Yer İmlerini Çek")
                  : (en ? "Export Bookmarks to Browser" : "Yer İmlerini Tarayıcıya Yükle")}
              </strong>
              <button type="button" className="iconbtn modal-close-btn" aria-label={en ? "Close" : "Kapat"} onClick={() => setMode(null)}>
                <X size={17} />
              </button>
            </div>

            {mode === "import" ? (
              <div className="stack">
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  {en
                    ? "Pull bookmarks directly from an installed browser or import a standard HTML bookmark file (Safari, Chrome, Edge, Opera, Brave, Firefox)."
                    : "Bilgisayarda kurulu tarayıcıdan tek tıkla çekebilir veya Safari / tüm tarayıcıların standart HTML yer imi dosyasını içe aktarabilirsin."}
                </p>
                <div className="stack" style={{ gap: 8 }}>
                  {browsers.filter((b) => b.kind !== "safari-html").map((b) => (
                    <div key={b.id} className="item">
                      <div>
                        <strong>{b.name}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {b.available
                            ? (en ? "Detected on this device" : "Bu cihazda bulundu")
                            : (en ? "Not detected locally — use HTML import below" : "Yerelde bulunamadı — aşağıdaki HTML içe aktarmayı kullan")}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="primary"
                        disabled={!b.available || busy}
                        onClick={() => void handleDirectImport(b.id, b.name)}
                      >
                        <Download size={14} />{en ? "Pull" : "Çek"}
                      </button>
                    </div>
                  ))}
                </div>
                <label className="ghost filebtn" style={{ justifyContent: "center", padding: "10px 14px" }}>
                  <Upload size={15} />
                  {en ? "Import from HTML File (Safari / All Browsers)" : "HTML Dosyasından İçe Aktar (Safari / Tümü)"}
                  <input
                    type="file"
                    accept=".html,.htm,text/html"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleHtmlImport(f);
                    }}
                  />
                </label>
              </div>
            ) : (
              <div className="stack">
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  {en
                    ? 'Export directly into a browser\'s "169 Password Manager" folder (automatic backup created first) or download 169-bookmarks.html for Safari / any browser.'
                    : 'Seçtiğin tarayıcıya doğrudan "169 Password Manager" klasörü olarak yükleyebilir (önce otomatik yedek alınır) veya Safari / tüm tarayıcılar için 169-bookmarks.html indirebilirsin.'}
                </p>
                <div className="stack" style={{ gap: 8 }}>
                  {browsers.filter((b) => b.kind === "chromium").map((b) => (
                    <div key={b.id} className="item">
                      <div>
                        <strong>{b.name}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {b.canDirectExport
                            ? (en ? 'Writes to "169 Password Manager" folder with backup' : '"169 Password Manager" klasörüne yedekli yazar')
                            : (en ? "Not detected locally" : "Bu cihazda bulunamadı")}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="primary"
                        disabled={!b.canDirectExport || busy || !bookmarks.length}
                        onClick={() => void handleDirectExport(b.id, b.name)}
                      >
                        <Upload size={14} />{en ? "Export" : "Yükle"}
                      </button>
                    </div>
                  ))}
                </div>
                <button type="button" className="primary" data-testid="bookmark-download-html-btn" onClick={downloadHtml}>
                  <Download size={15} />
                  {en ? "Download 169-bookmarks.html (Safari / All Browsers)" : "169-bookmarks.html İndir (Safari / Tümü)"}
                </button>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  {en
                    ? "Safari tip: File → Import From → Bookmarks HTML File."
                    : "Safari ipucu: Dosya → İçe Aktar → Yer İmleri HTML Dosyası yolundan tek tıkla yükleyebilirsin."}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function VaultJobBanner() {
  const v = useVault();
  const job = v.vaultJob;
  if (!job) return null;
  const pct = vaultJobPercent(job);
  const en = v.settings.lang === "en";
  return (
    <div className="vault-job-banner" data-testid="vault-job-banner" role="status" aria-live="polite">
      <div className="vault-job-row">
        <div className="vault-job-main">
          <span className="vault-job-icon" aria-hidden="true">
            <Loader2 size={15} className="spin" />
          </span>
          <strong className="vault-job-label">{job.label}</strong>
          <span className="vault-job-hint">
            {en ? "Running in background — feel free to browse" : "Arka planda sürüyor — sekmeler arasında gezebilirsin"}
          </span>
        </div>
        <div className="vault-job-meta">
          <span className="vault-job-count">{job.done} / {job.total}</span>
          <span className="vault-job-pct">{pct}%</span>
        </div>
      </div>
      <div className="vault-job-track" aria-valuemin={0} aria-valuemax={job.total || 1} aria-valuenow={job.done}>
        <span className="vault-job-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function PhoneAutofillCard({ en }: { en: boolean }) {
  const v = useVault();
  const [state, setState] = useState<PhoneAutofillState | null>(null);
  useEffect(() => {
    const read = () => { if (!document.hidden) void phoneAutofillState().then(setState); };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, []);
  const on = Boolean(state?.enabled);
  const android = phoneKind() === "android";
  const bio = bioName(undefined, en ? "en" : "tr");
  if (state?.supported === false) return null;
  return (
    <div className="set-card" data-testid="phone-autofill-card">
      <div className="set-card-head">
        <span className="badge-icon personal"><KeyRound size={16} /></span>
        <div>
          <h3>{en ? "Fill passwords in apps and sites" : "Uygulama ve sitelere şifre doldurma"}</h3>
          <p>{on
            ? (en ? `On. Passwords are filled after ${bio}.` : `Açık. Şifreler ${bio} onayından sonra doldurulur.`)
            : (en ? "Off. Pick 169 PM once in the phone settings." : "Kapalı. Telefon ayarlarında bir kez 169 PM'i seçmen gerekiyor.")}</p>
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>{state && !state.biometry
        ? (en ? `Set up ${bio} on this phone first.` : `Önce bu telefonda ${bio} kurulumunu yap.`)
        : on
          ? (state?.saves
            ? (en ? "When a password changes in another app, the phone asks to update it here. Open 169 PM once to finish saving." : "Başka bir uygulamada şifre değişince telefon burada güncellemeyi sorar. Kaydın tamamlanması için 169 PM'i bir kez aç.")
            : (en ? "Catching changed passwords needs iOS 26.2 or later." : "Değişen şifreyi yakalamak için iOS 26.2 veya üstü gerekir."))
          : (en ? `Press the button, ${android ? "pick" : "turn on"} 169 PM, then come back and unlock your vault.` : `Düğmeye bas, 169 PM'i ${android ? "seç" : "aç"}, sonra buraya dönüp kasanın kilidini aç.`)}</p>
      <button type="button" className={on ? "ghost" : "primary"} data-testid="phone-autofill-open"
        onClick={() => void openPhoneAutofillSettings().catch(() => v.setToast({ text: android ? (en ? "Open Settings and search for “autofill”." : "Ayarlar'ı aç ve “otomatik doldurma” diye ara.") : (en ? "Open Settings → General → AutoFill & Passwords." : "Ayarlar → Genel → Otomatik Doldurma ve Parolalar'ı aç."), tone: "error" }))}>
        {en ? "Open phone settings" : "Telefon ayarını aç"}
      </button>
      {on && state?.chrome === "off" && <>
        <p className="muted" style={{ margin: 0 }}>{en
          ? "One more step for sites in Chrome: press the button, choose “Autofill using another service”, then restart Chrome."
          : "Chrome'daki siteler için bir adım daha: düğmeye bas, “Başka bir hizmet kullanarak otomatik doldur” seçeneğini işaretle, Chrome'u yeniden başlat."}</p>
        <button type="button" className="primary" data-testid="phone-autofill-chrome"
          onClick={() => void openChromeAutofillSettings().catch(() => v.setToast({ text: en ? "Open Chrome → Settings → Autofill services." : "Chrome → Ayarlar → Otomatik doldurma hizmetleri'ni aç.", tone: "error" }))}>
          {en ? "Open Chrome settings" : "Chrome ayarını aç"}
        </button>
      </>}
    </div>
  );
}

function BiometricSettingsRow({ active, en }: { active?: Account; en: boolean }) {
  const v = useVault();
  const accountKey = active?.accountId || active?.user.email || "";
  const [bioActive, setBioActive] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!accountKey) {
      setBioActive(false);
      return;
    }
    void hasBioWrap(accountKey)
      .then((ok) => { if (alive) setBioActive(ok); })
      .catch(() => { if (alive) setBioActive(false); });
    return () => { alive = false; };
  }, [accountKey]);

  async function handleEnable() {
    if (!active || bioBusy) return;
    setBioBusy(true);
    try {
      await v.enableBiometric(active.user.email);
      const ok = await hasBioWrap(accountKey).catch(() => true);
      setBioActive(ok);
    } catch {
      const ok = await hasBioWrap(accountKey).catch(() => false);
      setBioActive(ok);
    } finally {
      setBioBusy(false);
    }
  }

  async function handleDisable() {
    if (!active || bioBusy) return;
    setBioBusy(true);
    try {
      await v.disableBiometric(active.user.email);
      setBioActive(false);
    } finally {
      setBioBusy(false);
    }
  }

  return (
    <div className={`set-row bio-status-row ${bioActive ? "active" : ""}`} data-testid="biometric-settings-card">
      <div className="set-row-info">
        <div className="bio-title-row">
          <strong>{en ? `${bioName()} / Biometric Unlock` : `${bioName()} / Biyometrik Açılış`}</strong>
          <span
            className={`bio-pill ${bioActive ? "on" : "off"}`}
            data-testid="biometric-status-badge"
          >
            {bioActive ? <Check size={12} /> : null}
            {bioActive ? (en ? "Active" : "Aktif") : (en ? "Off" : "Kapalı")}
          </span>
        </div>
        <span>
          {bioActive
            ? (en ? `${bioName()} / biometric unlock is active on this device.` : `Bu cihazda ${bioName()} / biyometri ile kasa açma aktif.`)
            : hasPhoneBio() ? (en ? `Open your vault with ${bioName(undefined, "en")}.` : `Kasanı ${bioName()} ile tek dokunuşla aç.`) : (en ? `Use ${bioName()} PIN, face, or fingerprint to unlock faster.` : `Kasanı ${bioName()} PIN, yüz tanıma veya parmak iziyle tek tıkla aç.`)}
        </span>
      </div>
      <div className="bio-actions">
        {bioActive ? (
          <>
            <button
              type="button"
              className="ghost"
              disabled={!active || bioBusy}
              data-testid="biometric-reenroll-btn"
              onClick={() => void handleEnable()}
            >
              <Fingerprint size={14} />
              {en ? "Re-enroll" : "Yeniden kaydet"}
            </button>
            <button
              type="button"
              className="ghost bio-disable-btn"
              disabled={!active || bioBusy}
              data-testid="biometric-disable-btn"
              onClick={() => void handleDisable()}
            >
              {en ? "Disable" : "Devre dışı bırak"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={!active || bioBusy}
            data-testid="biometric-enable-btn"
            onClick={() => void handleEnable()}
          >
            <Fingerprint size={15} />
            {en ? `Enable ${bioName()} / Biometrics` : `${bioName()} / Biyometriyi Etkinleştir`}
          </button>
        )}
      </div>
    </div>
  );
}

function Shell() {
  const mobileBreachBadge = useSecurityBadge();
  const v = useVault();
  const [authOpen, setAuthOpen] = useState(false);
  const [unlockFor, setUnlockFor] = useState<string | null>(null);
  // v1.2.58: an office password was caught while its vault is locked — same window as tapping the locked card.
  useEffect(() => {
    const ask = (e: Event) => setUnlockFor((now) => now || String((e as CustomEvent).detail || "") || null);
    window.addEventListener("pm169:unlock", ask);
    return () => window.removeEventListener("pm169:unlock", ask);
  }, []);
  const [accountMenu, setAccountMenu] = useState<string | null>(null);
  const [renameMenu, setRenameMenu] = useState(false);
  const [totpDismissed, setTotpDismissed] = useState<string | null>(null);
  const [genOpen, setGenOpen] = useState(false);
  const [palette, setPalette] = useState<null | { mode: "search" | "fill"; global: boolean }>(null);
  const setQuickOpen = (open: boolean) => setPalette(open ? { mode: "search", global: false } : null);
  const unlockedRef = useRef(false);
  unlockedRef.current = v.accounts.some((account) => !account.locked);
  // v1.2.15: global shortcuts (Ctrl+Shift+Space search, Ctrl+Shift+L fill) — listeners registered once only
  // (the old code added a new listener on every render).
  useEffect(() => {
    const w = window as Window & { __pm169PaletteHooked?: boolean };
    if (w.__pm169PaletteHooked) return;
    w.__pm169PaletteHooked = true;
    const show = (mode: "search" | "fill") => { if (unlockedRef.current) setPalette({ mode, global: true }); };
    if (window.pm169Desktop?.onPalette) window.pm169Desktop.onPalette(show);
    else window.pm169Desktop?.onAutotype(() => show("fill"));
  }, []);
  const [vkOpen, setVkOpen] = useState(false);
  const unlocked = v.accounts.some((account) => !account.locked);
  const surface = vaultSurface(unlocked, v.onboarding);
  // v1.2.37: desktop window size follows the locked screen (small Sticky-style unlock vs. taller first sign-in).
  const lockedKind = !unlocked && v.ready && !v.onboarding && lockedStartupScreen(v.accounts.length, null) === "unlock" ? "unlock" : "signin";
  useEffect(() => { void window.desktopBridge?.setLockedScreen?.(lockedKind); }, [lockedKind]);
  const pendingTotpAccount = v.accounts.find((account) => account.pendingTotp)?.accountId || null;
  const totpEmail = pendingTotpAccount && pendingTotpAccount !== totpDismissed ? pendingTotpAccount : null;
  const isAdmin = v.accounts.some((account) => !account.locked && account.user.role === "admin");

  useEffect(() => {
    void applyNativeChrome();
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inInput = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable));
      const hasMod = event.ctrlKey || event.metaKey || event.altKey;
      if (inInput && !hasMod) return;
      const sc = loadShortcuts();
      if (matchesShortcut(event, sc.appGenerator)) {
        event.preventDefault();
        setGenOpen(true);
        return;
      }
      if (matchesShortcut(event, sc.appSearch)) {
        event.preventDefault();
        const searchEl = document.querySelector<HTMLInputElement>(".search input");
        searchEl?.focus();
        searchEl?.select();
        return;
      }
      if (matchesShortcut(event, sc.appNewItem)) {
        event.preventDefault();
        const activeAcc = v.accounts.find((a) => a.accountId === v.active && !a.locked) || v.accounts.find((a) => !a.locked);
        if (activeAcc) v.setEditor({ email: activeAcc.accountId, item: null, draft: defaultDraftForView(v.view) });
        return;
      }
      if (!(event.ctrlKey && event.altKey)) return;
      const key = event.key.toLowerCase();
      if (key === "l") { event.preventDefault(); if (isPublicMode()) void wipeThisComputer(); else v.lockAll(); }
      if (key === "r") { event.preventDefault(); setQuickOpen(true); }
      if (key === "v") { event.preventDefault(); setVkOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v]);

  if (!v.ready) {
    return (
      <div className="auth">
        <div className="brand"><BrandMark /><strong>{brand.name}</strong></div>
      </div>
    );
  }
  if (!unlocked) {
    return (
      <>
        {lockedStartupScreen(v.accounts.length, surface === "onboarding" ? v.onboarding : null) === "onboarding" ? <OnboardingScreen /> : lockedStartupScreen(v.accounts.length, null) === "unlock" ? <LockedVaultScreen onAdd={() => setAuthOpen(true)} onUnlock={(email) => { setTotpDismissed(null); setUnlockFor(email); }} onBeforeUnlock={() => setTotpDismissed(null)} /> : <FirstRunWizard />}
        {lockedKind === "signin" && !v.onboarding && v.accounts.length === 0 && v.pendingEkip && <EkipVaultModal accountId={v.pendingEkip} onClose={() => v.cancelPendingEkip()} />}
        {!v.onboarding && (authOpen || v.registerOffer) && <AuthModal onClose={() => { setAuthOpen(false); v.clearRegisterOffer(); }} />}
        {(unlockFor || totpEmail) && <UnlockModal key={unlockFor || totpEmail || ""} email={(unlockFor || totpEmail)!} onClose={() => { if (!unlockFor && totpEmail) setTotpDismissed(totpEmail); setUnlockFor(null); }} />}
        {v.resetOffer && <ResetModal />}
        {v.recovery && <RecoveryModal />}
        {v.toast && <Toast text={v.toast.text} error={v.toast.tone === "error"} />}
        <UpdateBanner />
      </>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark />
          <div>
            <strong>{v.t("app.name")}</strong>
            <div className="muted">{v.t("app.zk")}</div>
          </div>
        </div>
        <div className="row">
          {v.accounts.some((a) => !a.locked && a.sync === "offline") && (
            <span className="pill lock" data-testid="offline-mode-badge">
              {v.settings.lang === "en" ? "Offline mode — local encrypted vault" : "Çevrimdışı mod — yerel şifreli kasa"}
            </span>
          )}
          <LangToggle />
          <button className="ghost" onClick={() => setGenOpen(true)}><KeyRound />{v.t("action.generate")}</button>
          {/* v1.2.11: Yönetim + Ayarlar moved from the sidebar to the top bar as icons */}
          {MANAGE_NAV.filter((item) => item.id !== "admin" || isAdmin).map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className={`iconbtn top-icon ${v.view === item.id ? "on" : ""}`} data-testid={`top-${item.id}`} title={v.t(item.key)} aria-label={v.t(item.key)} onClick={() => v.setView(item.id)}>
                <Icon />
              </button>
            );
          })}
          <button className="ghost" onClick={() => { if (isPublicMode()) void wipeThisComputer(); else v.lockAll(); }}><Lock />{v.t("action.lockAll")}</button>
        </div>
      </header>
      <div className="accountbar">
        {v.accounts.map((account) => {
          const tone = accountTone(account);
          const isActive = v.active === account.accountId;
          return (
            <div key={account.accountId} className="account-card-wrap">
              <button
                className={`account-card ${tone} ${isActive ? "active" : ""}`}
                data-testid="account-card"
                onContextMenu={(e) => { e.preventDefault(); setAccountMenu(account.accountId); }}
                onClick={() => {
                  // v1.2.9: tapping the already-selected card opens its menu (remove, lock …).
                  if (isActive && !account.locked) { setAccountMenu(accountMenu === account.accountId ? null : account.accountId); return; }
                  v.setActive(account.accountId);
                  if (account.locked) setUnlockFor(account.accountId);
                }}
              >
                <AccountGlyph account={account} />
                <span className="meta">
                  <strong className="account-name-row">{accountName(account)}
                    <span className="account-rename" role="button" tabIndex={0} data-testid="account-rename" title={v.settings.lang === "en" ? "Rename" : "Adını değiştir"} aria-label={v.settings.lang === "en" ? "Rename" : "Adını değiştir"}
                      onClick={(e) => { e.stopPropagation(); setRenameMenu(true); setAccountMenu(account.accountId); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setRenameMenu(true); setAccountMenu(account.accountId); } }}>
                      <Pencil size={12} />
                    </span>
                  </strong>
                  <span className="sub">{account.user.email}</span>
                </span>
                <span className={`pill ${account.locked ? "lock" : "open"}`}>
                  <LockMark locked={account.locked} />
                  {account.locked ? v.t("vault.locked") : account.itemCount}
                </span>
                <span
                  className="account-more"
                  role="button"
                  tabIndex={0}
                  data-testid="account-more"
                  aria-label={v.settings.lang === "en" ? "Account options" : "Hesap seçenekleri"}
                  onClick={(e) => { e.stopPropagation(); setAccountMenu(accountMenu === account.accountId ? null : account.accountId); }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setAccountMenu(account.accountId); } }}
                >
                  <MoreHorizontal size={16} />
                </span>
              </button>
              {accountMenu === account.accountId && (
                <AccountMenu account={account} startRename={renameMenu} onClose={() => { setAccountMenu(null); setRenameMenu(false); }} onUnlock={() => setUnlockFor(account.accountId)} />
              )}
            </div>
          );
        })}
        <button className="account-card account-add icon-only" onClick={() => setAuthOpen(true)} title={v.settings.lang === "en" ? "Add account" : "Hesap ekle"} aria-label={v.settings.lang === "en" ? "Add account" : "Hesap ekle"} data-testid="account-add">
          <span className="badge-icon personal"><Plus size={18} strokeWidth={1.75} /></span>
        </button>
      </div>
      <VaultJobBanner />
      <div className="shell">
        <nav className="sidebar">
          <NavGroup label={v.t("nav.vault")} items={VAULT_NAV.slice(0, 2)} />
          <CategorySidebarSection />
          <SmartNavGroup id="types" label={v.settings.lang === "en" ? "RECORD TYPES" : "KAYIT TÜRLERİ"} all={VAULT_NAV.slice(2)} mainIds={TYPE_MAIN} pinnedEnd={["trash"]} hideEmpty />
          <SmartNavGroup id="tools" label={v.t("nav.tools")} all={TOOL_NAV.filter((n) => !TOOL_HIDDEN.includes(n.id))} mainIds={TOOL_MAIN} byUse />
        </nav>
        <main className="main" style={{ minWidth: 0, minHeight: 0 }}>
          <PaneBoundary>
            <Workspace />
          </PaneBoundary>
        </main>
      </div>
      <nav className="bottomnav">
        {MOBILE_NAV.map((id) => {
          const item = [...VAULT_NAV, ...TOOL_NAV, ...MANAGE_NAV].find((row) => row.id === id)!;
          const Icon = item.icon;
          return (
            <button key={id} className={`navbtn ${v.view === id || (id === "all" && v.view === "vault") ? "active" : ""}`} onClick={() => v.setView(id)}>
              <Icon />
              {v.t(item.key)}
              {id === "security" && mobileBreachBadge > 0 && <span className="count sec-badge">{mobileBreachBadge}</span>}
            </button>
          );
        })}
        <MobileMore />
      </nav>
      {authOpen && !v.onboarding && <AuthModal onClose={() => setAuthOpen(false)} />}
      {unlockFor && <UnlockModal email={unlockFor} onClose={() => setUnlockFor(null)} />}
      {surface === "overlay" && <OnboardingScreen overlay />}
      {v.resetOffer && <ResetModal />}
      {v.editor && <EditorModal />}
      {v.expiryEditor && <ExpiryReminderModal />}
      {v.recovery && <RecoveryModal />}
      {v.pendingEkip && <EkipVaultModal accountId={v.pendingEkip} onClose={() => v.cancelPendingEkip()} />}
      {v.ekipCloudOffer && !v.pendingEkip && <EkipCloudModal email={v.ekipCloudOffer} />}
      {genOpen && <GeneratorModal onClose={() => setGenOpen(false)} />}
      <WeeklyDigest />
      <AutoOfflineBackup />
      <TrashAutoPurge />
      <DeviceWatch />
      <PhoneBioAuto />
      <EditDeepLink />
      <PublicSession />
      {palette && <QuickLaunch mode={palette.mode} fromGlobal={palette.global} onClose={() => setPalette(null)} />}
      <PasskeyPicker />
      {vkOpen && <VirtualKeyboard onClose={() => setVkOpen(false)} onType={() => undefined} />}
      {v.toast && <Toast text={v.toast.text} error={v.toast.tone === "error"} />}
      {v.busy && <Toast text={v.busy} sticky />}
      <UpdateBanner />
    </div>
  );
}

function PaneBoundary({ children }: { children: ReactNode }) {
  const v = useVault();
  return (
    <ErrorBoundary compact resetKey={v.view} onReset={() => { v.setQuery(""); v.setView("all"); }}>
      {children}
    </ErrorBoundary>
  );
}

function Toast({ text, error, sticky = false }: { text: string; error?: boolean; sticky?: boolean }) {
  const v = useVault();
  const close = () => { if (!sticky) v.setToast(null); };
  return (
    <div className={`toast${error ? " error" : ""}`} role="status" onClick={close}>
      {error ? <ShieldAlert size={16} strokeWidth={1.75} /> : <Check size={16} strokeWidth={1.75} />}
      <span className="toast-text">{text}</span>
      {!sticky && (
        <button type="button" className="toast-close" aria-label="Kapat" onClick={(event) => { event.stopPropagation(); close(); }}>×</button>
      )}
    </div>
  );
}

function LangToggle() {
  const v = useVault();
  return (
    <div className="lang-toggle" role="group" aria-label="TR EN">
      <button className={v.settings.lang === "tr" ? "on" : ""} onClick={() => v.setSettings({ ...v.settings, lang: "tr" })}>TR</button>
      <button className={v.settings.lang === "en" ? "on" : ""} onClick={() => v.setSettings({ ...v.settings, lang: "en" })}>EN</button>
    </div>
  );
}

function navCount(v: ReturnType<typeof useVault>, id: string) {
  // v1.2.9: counts follow the selected profile; «Tüm Kasalar» always counts every account.
  const scope = !v.active ? v.accounts : v.accounts.filter((account) => account.accountId === v.active);
  const items = scope.flatMap((account) => (account.locked ? [] : account.items)).filter((item) => (id === "trash" ? item.deletedAt : !item.deletedAt));
  if (id === "all") return items.filter((item) => !item.deletedAt).length;
  if (id === "quick") return items.filter((item) => item.data.favorite || item.data.quickAccess).length;
  if (id === "wifi") return items.filter(isWifiItem).length;
  // v1.2.66: books have their own row under «Notlar», so each row counts only its own records.
  if (id === "memo") return items.filter((item) => item.data.kind === "memo" && !isWifiItem(item) && !isBook(item.data)).length;
  if (id === "books") return items.filter((item) => item.data.kind === "memo" && isBook(item.data)).length;
  if (KINDS.includes(id as Kind)) return items.filter((item) => item.data.kind === id).length;
  if (id === "expiry") return items.filter((item) => item.expiresOn || item.data.fields.membership || item.data.logins[0]?.expiresOn).length;
  if (id === "trash") return items.length;
  return null;
}

// v1.2.9 — account card menu: open, lock / unlock, remove from this device.
function AccountMenu({ account, onClose, onUnlock, startRename = false }: { account: Account; onClose: () => void; onUnlock: () => void; startRename?: boolean }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const ref = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [rename, setRename] = useState<string | null>(startRename ? accountName(account) : null);
  function saveName() {
    setAccountNick(account.accountId, rename || "");
    v.setToast({ text: en ? "Name saved" : "Ad kaydedildi" });
    onClose();
  }
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    // The account bar scrolls horizontally (clips children) → anchor the menu to the viewport.
    const card = ref.current?.parentElement?.querySelector(".account-card");
    if (!card) return;
    const r = card.getBoundingClientRect();
    setPos({ top: r.bottom + 8, left: Math.max(12, Math.min(r.left, window.innerWidth - 312)) });
  }, []);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.(".account-card-wrap")) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [onClose]);
  const isEkip = account.source === "ekip";
  return (
    <div className="account-menu" ref={ref} role="menu" data-testid="account-menu" style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}>
      <div className="account-menu-head">
        <strong>{accountName(account)}</strong>
        <span className="muted small">{isEkip ? (en ? "Ekip Merkezi office vault" : "Ekip Merkezi ofis kasası") : (en ? "169 PM vault" : "169 PM kasası")} · {account.itemCount} {en ? "records" : "kayıt"}</span>
      </div>
      {rename !== null ? (
        <div className="account-menu-rename" data-testid="account-rename-box">
          <label className="muted small">{en ? "Name shown on this device" : "Bu cihazda görünen ad"}</label>
          <input autoFocus value={rename} maxLength={40} data-testid="account-rename-input" placeholder={account.user.email}
            onChange={(e) => setRename(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveName(); } }} />
          <span className="muted small">{en ? "Your e-mail and sign-in do not change. Leave empty to show the e-mail again." : "E-postan ve girişin değişmez. Boş bırakırsan yine e-posta adı görünür."}</span>
          <div className="row">
            <button type="button" className="primary small" data-testid="account-rename-save" onClick={saveName}><Check size={14} />{en ? "Save" : "Kaydet"}</button>
            <button type="button" className="ghost small" onClick={() => (startRename ? onClose() : setRename(null))}>{en ? "Cancel" : "Vazgeç"}</button>
          </div>
        </div>
      ) : !confirm ? (
        <>
          <button type="button" role="menuitem" onClick={() => setRename(accountName(account))}><Pencil size={15} />{en ? "Rename" : "Adını değiştir"}</button>
          <button type="button" role="menuitem" onClick={() => { v.setActive(account.accountId); v.setView("vault"); onClose(); }}><Eye size={15} />{en ? "Show only this account" : "Yalnız bu hesabı göster"}</button>
          {account.locked
            ? <button type="button" role="menuitem" onClick={() => { onUnlock(); onClose(); }}><Unlock size={15} />{en ? "Unlock" : "Kilidi aç"}</button>
            : <button type="button" role="menuitem" onClick={() => { v.lock(account.accountId); onClose(); }}><Lock size={15} />{en ? "Lock this account" : "Bu hesabı kilitle"}</button>}
          <button type="button" role="menuitem" className="danger" data-testid="account-remove" onClick={() => setConfirm(true)}><LogOut size={15} />{en ? "Remove from this device" : "Bu cihazdan kaldır"}</button>
        </>
      ) : (
        <div className="account-menu-confirm">
          <p>{en
            ? "The account is removed from this app on this device only. Its passwords stay safe in the cloud; you can add it again with + Add Account."
            : "Hesap yalnızca bu cihazdaki uygulamadan kaldırılır. Şifreleri bulutta güvende kalır; istediğinde + Hesap Ekle ile geri eklersin."}</p>
          <div className="row">
            <button type="button" className="danger-solid" data-testid="account-remove-confirm" onClick={() => { void v.logout(account.accountId).finally(onClose); }}>{en ? "Remove" : "Kaldır"}</button>
            <button type="button" className="ghost" onClick={() => setConfirm(false)}>{v.t("action.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// v1.2.40 — orderable sidebar group. Default «akıllı sıra» (types: record count, empty ones A→Z; tools: how often
// opened), or the user's own order after unlocking the group (lock icon, or a long press on touch screens).
function SmartNavGroup({ id, label, all, mainIds, pinnedEnd = [], hideEmpty = false, byUse = false }: { id: string; label: string; all: NavItem[]; mainIds: string[]; pinnedEnd?: string[]; hideEmpty?: boolean; byUse?: boolean }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [draftHidden, setDraftHidden] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const rowsRef = useRef<HTMLDivElement>(null);
  const pressTimer = useRef<number | null>(null);
  const swallowClick = useRef(false);
  const byId = new Map(all.map((item) => [item.id, item]));
  const sortable = all.map((item) => item.id).filter((x) => !pinnedEnd.includes(x));
  const name = (x: string) => { const item = byId.get(x); return item ? v.t(item.key) : x; };
  const uses = byUse ? navUses() : {};
  const count = (x: string) => (byUse ? uses[x] || 0 : navCount(v, x));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const smart = useMemo(() => weeklySmartOrder(id, sortable, count, name, !byUse), [id, sortable.join(","), byUse, version, v.navVersion, ...sortable.map((x) => (count(x) || 0) > 0)]);
  const prefs = useMemo(() => readNavPrefs(id), [id, version, v.navVersion]);
  let main: string[];
  let more: string[];
  if (prefs) {
    ({ main, more } = applyCustom(smart, prefs));
  } else {
    main = smart.filter((x) => mainIds.includes(x));
    more = smart.filter((x) => !mainIds.includes(x));
    // v1.2.18: record types without records move under «Daha fazla» (adding one is still possible from «Ekle»).
    if (hideEmpty) {
      const empty = main.filter((x) => navCount(v, x) === 0 && v.view !== x);
      main = main.filter((x) => !empty.includes(x));
      more = [...more, ...empty].sort((a, b) => smart.indexOf(a) - smart.indexOf(b));
    }
  }
  more = [...more, ...pinnedEnd.filter((x) => byId.has(x))];
  function startEdit() {
    setDraft([...main, ...more.filter((x) => !pinnedEnd.includes(x))]);
    setDraftHidden(more.filter((x) => !pinnedEnd.includes(x)));
    setEditing(true);
  }
  function finish() {
    saveNavPrefs(id, draft, draftHidden);
    setEditing(false);
    setVersion((n) => n + 1);
    v.pushNavOrder();
    v.setToast({ text: en ? "Menu order saved on all your devices" : "Menü sırası kaydedildi; tüm cihazlarında aynı görünecek" });
  }
  function resetDefault() {
    resetNavPrefs(id);
    setEditing(false);
    setVersion((n) => n + 1);
    v.pushNavOrder();
    v.setToast({ text: en ? "Default order restored" : "Varsayılan sıraya dönüldü" });
  }
  function dragTo(clientY: number, x: string) {
    const rows = Array.from(rowsRef.current?.querySelectorAll<HTMLElement>("[data-nav-row]") || []);
    let to = rows.length - 1;
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) { to = i; break; }
    }
    setDraft((list) => { const next = moveId(list, x, to); return next.join() === list.join() ? list : next; });
  }
  function pressStart(e: ReactPointerEvent) {
    if (e.pointerType !== "touch" || editing) return;
    pressTimer.current = window.setTimeout(() => {
      swallowClick.current = true;
      try { navigator.vibrate?.(15); } catch { /* no vibration */ }
      startEdit();
    }, 500);
  }
  function pressEnd() { if (pressTimer.current) { window.clearTimeout(pressTimer.current); pressTimer.current = null; } }
  if (editing) {
    return (
      <div className="nav-group nav-editing" data-testid={`nav-edit-${id}`}>
        <div className="nav-label nav-label-row">
          <span>{label}</span>
          <button type="button" className="nav-lock on" title={en ? "Lock the menu" : "Menüyü kilitle"} aria-label={en ? "Lock the menu" : "Menüyü kilitle"} onClick={finish}><Unlock size={13} /></button>
        </div>
        <div className="nav-edit-hint">{en ? "Drag to reorder · eye = show / move under «More»" : "Sürükleyerek sırala · göz = göster / «Daha fazla» altına al"}</div>
        <div ref={rowsRef} className="nav-edit-rows">
          {draft.map((x, i) => {
            const item = byId.get(x);
            if (!item) return null;
            const Icon = item.icon;
            const hidden = draftHidden.includes(x);
            return (
              <div key={x} data-nav-row className={`nav-edit-row${hidden ? " is-hidden" : ""}${dragging === x ? " dragging" : ""}`}>
                <button type="button" className="nav-grip" data-testid={`nav-grip-${x}`} aria-label={en ? `Move ${name(x)}` : `${name(x)} taşı`} title={en ? "Drag (or ↑ ↓)" : "Sürükle (ya da ↑ ↓)"}
                  onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setDragging(x); }}
                  onPointerMove={(e) => { if (dragging === x) dragTo(e.clientY, x); }}
                  onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}
                  onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setDraft((list) => moveId(list, x, i + (e.key === "ArrowUp" ? -1 : 1))); } }}>
                  <GripVertical size={15} />
                </button>
                <Icon />
                <span>{name(x)}</span>
                <button type="button" className="nav-eye" data-testid={`nav-eye-${x}`} aria-pressed={!hidden}
                  title={hidden ? (en ? "Show in the menu" : "Menüde göster") : (en ? "Move under «More»" : "«Daha fazla» altına al")}
                  onClick={() => setDraftHidden((list) => (hidden ? list.filter((y) => y !== x) : [...list, x]))}>
                  {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="nav-edit-foot">
          <button type="button" className="ghost small" data-testid={`nav-reset-${id}`} onClick={resetDefault}>{en ? "Default" : "Varsayılana dön"}</button>
          <button type="button" className="primary small" data-testid={`nav-done-${id}`} onClick={finish}><Check size={14} />{en ? "Done" : "Bitti"}</button>
        </div>
      </div>
    );
  }
  return (
    <NavGroup id={id} label={label} items={main.map((x) => byId.get(x)!).filter(Boolean)} more={more.map((x) => byId.get(x)!).filter(Boolean)}
      onEdit={startEdit} customized={Boolean(prefs)} onItemClick={(x) => { if (byUse) noteNavUse(x); }}
      pressHandlers={{ onPointerDown: pressStart, onPointerUp: pressEnd, onPointerLeave: pressEnd, onPointerCancel: pressEnd, onClickCapture: (e: ReactMouseEvent) => { if (swallowClick.current) { swallowClick.current = false; e.preventDefault(); e.stopPropagation(); } } }} />
  );
}

function MobileMore() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  const groups = [
    { id: "types", label: en ? "Records" : "Kayıtlar", items: VAULT_NAV.slice(2) },
    { id: "tools", label: v.t("nav.tools"), items: TOOL_NAV.filter((n) => !TOOL_HIDDEN.includes(n.id) && !MOBILE_MORE_HIDDEN.includes(n.id)) },
  ];
  const here = groups.some((g) => g.items.some((item) => item.id === v.view));
  const title = v.t("nav.more");
  return (
    <>
      <button type="button" className={`navbtn ${here ? "active" : ""}`} data-testid="mobile-more" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><MoreHorizontal />{title}</button>
      {open && createPortal(
        <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="modal more-sheet" role="dialog" aria-modal="true" aria-label={title} data-testid="mobile-more-sheet">
            <div className="more-head">
              <h2>{title}</h2>
              <button type="button" className="iconbtn" data-back="" aria-label={en ? "Close" : "Kapat"} onClick={() => setOpen(false)}><X /></button>
            </div>
            {groups.map((g) => (
              <div key={g.id}>
                <div className="more-label">{g.label}</div>
                <div className="more-grid">
                  {g.items.flatMap((item) => {
                    const Icon = item.icon;
                    if (item.id === "memo") {
                      // v1.2.62: Notes and Books are two entries, so Books is easy to find on the phone.
                      const tab = (() => { try { return window.localStorage.getItem("pm169.notesTab") === "books" ? "books" : "notes"; } catch { return "notes"; } })();
                      const go = (t: "notes" | "books") => {
                        setOpen(false);
                        try { window.localStorage.setItem("pm169.notesTab", t); } catch { /* ignore */ }
                        v.setView("memo");
                        window.dispatchEvent(new CustomEvent("pm169:notes-tab", { detail: t }));
                      };
                      return [
                        <button type="button" key="memo" className={`more-item ${v.view === "memo" && tab === "notes" ? "on" : ""}`} data-testid="more-memo" onClick={() => go("notes")}>
                          <Icon /><span>{v.t(item.key)}</span>
                        </button>,
                        <button type="button" key="books" className={`more-item ${v.view === "memo" && tab === "books" ? "on" : ""}`} data-testid="more-books" onClick={() => go("books")}>
                          <BookOpen /><span>{en ? "Books" : "Kitaplar"}</span>
                        </button>,
                      ];
                    }
                    return [
                      <button type="button" key={item.id} className={`more-item ${v.view === item.id ? "on" : ""}`} data-testid={`more-${item.id}`} onClick={() => { setOpen(false); v.setView(item.id); }}>
                        <Icon />
                        <span>{v.t(item.key)}</span>
                      </button>,
                    ];
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>, document.body)}
    </>
  );
}

/** v1.2.66: which tab of «Notlar» is open (Notes or Books), kept in step with the Notes screen. */
function useNotesTab(): ["notes" | "books", (t: "notes" | "books") => void] {
  const read = () => { try { return window.localStorage.getItem("pm169.notesTab") === "books" ? "books" as const : "notes" as const; } catch { return "notes" as const; } };
  const [tab, setTab] = useState<"notes" | "books">(read);
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent<string>).detail; if (t === "books" || t === "notes") setTab(t); };
    window.addEventListener("pm169:notes-tab", on);
    return () => window.removeEventListener("pm169:notes-tab", on);
  }, []);
  const go = (t: "notes" | "books") => {
    setTab(t);
    try { window.localStorage.setItem("pm169.notesTab", t); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent("pm169:notes-tab", { detail: t }));
  };
  return [tab, go];
}

function NavGroup({ label, items, more = [], id = "", hideEmpty = false, onEdit, customized = false, onItemClick, pressHandlers }: { label: string; items: NavItem[]; more?: NavItem[]; id?: string; hideEmpty?: boolean; onEdit?: () => void; customized?: boolean; onItemClick?: (id: string) => void; pressHandlers?: Record<string, unknown> }) {
  const v = useVault();
  const breachBadge = useSecurityBadge();
  const en = v.settings.lang === "en";
  const [notesTab, goNotesTab] = useNotesTab();
  // v1.2.18: record types without records move under «Daha fazla» (adding one is still possible from «Ekle»).
  if (hideEmpty) {
    const empty = items.filter((item) => navCount(v, item.id) === 0 && v.view !== item.id);
    items = items.filter((item) => !empty.includes(item));
    more = [...more, ...empty];
  }
  // v1.2.13: rarely used entries sit behind «Daha fazla»; opens by itself when one of them is the current screen; remembered.
  const key = `pm169.navMore.${id}`;
  const [open, setOpen] = useState(() => { try { return window.localStorage.getItem(key) === "1"; } catch { return false; } });
  const showMore = open || more.some((item) => item.id === v.view);
  const toggle = () => { const next = !showMore; setOpen(next); try { window.localStorage.setItem(key, next ? "1" : "0"); } catch { /* storage unavailable */ } };
  const visible = showMore ? [...items, ...more] : items;
  return (
    <div className="nav-group" {...(pressHandlers || {})}>
      {onEdit ? (
        <div className="nav-label nav-label-row">
          <span>{label}</span>
          <button type="button" className={`nav-lock${customized ? " custom" : ""}`} data-testid={`nav-lock-${id}`}
            title={en ? "Unlock to reorder this menu" : "Kilidi aç: bu menünün sırasını değiştir"} aria-label={en ? "Reorder menu" : "Menüyü düzenle"} onClick={onEdit}>
            <Lock size={12} />
          </button>
        </div>
      ) : <div className="nav-label">{label}</div>}
      {visible.map((item) => {
        const Icon = item.icon;
        const count = navCount(v, item.id);
        if (item.id === "memo") {
          // v1.2.66: «Kitaplar» sits right under «Notlar» as its own row (the owner: books must be visible in the record types).
          const open = (t: "notes" | "books") => { onItemClick?.(item.id); goNotesTab(t); v.setView("memo"); };
          return (
            <Fragment key={item.id}>
              <button className={`navbtn ${v.view === "memo" && notesTab === "notes" ? "active" : ""}`} data-testid="nav-memo" onClick={() => open("notes")}>
                <Icon />
                <span>{v.t(item.key)}</span>
                {count !== null && <span className="count">{count}</span>}
              </button>
              <button className={`navbtn nav-sub ${v.view === "memo" && notesTab === "books" ? "active" : ""}`} data-testid="nav-books" onClick={() => open("books")}>
                <BookOpen />
                <span>{en ? "Books" : "Kitaplar"}</span>
                <span className="count">{navCount(v, "books")}</span>
              </button>
            </Fragment>
          );
        }
        const active = v.view === item.id || (item.id === "all" && v.view === "vault");
        return (
          <button key={item.id} className={`navbtn ${active ? "active" : ""}`} onClick={() => { onItemClick?.(item.id); v.setView(item.id); }}>
            <Icon />
            <span>{v.t(item.key)}</span>
            {count !== null && <span className="count">{count}</span>}
            {item.id === "security" && breachBadge > 0 && <span className="count sec-badge">{breachBadge}</span>}
          </button>
        );
      })}
      {more.length > 0 && (
        <button type="button" className="navbtn nav-more" data-testid={`nav-more-${id}`} onClick={toggle} aria-expanded={showMore}>
          <ChevronDown className={showMore ? "flip" : ""} />
          <span>{showMore ? (v.settings.lang === "en" ? "Less" : "Daha az") : (v.settings.lang === "en" ? `More (${more.length})` : `Daha fazla (${more.length})`)}</span>
        </button>
      )}
    </div>
  );
}

// v1.2.13: menu split — everyday entries always visible, the rest under «Daha fazla». Screens that only worked with the old local server (Temassız Bağlantı, Acil Erişim, Ekip ve Sıfırlama) are no longer in the menu.
const TYPE_MAIN = ["web", "identity", "card", "bank", "wifi", "memo", "expiry"];
const TOOL_MAIN = ["security", "subs", "generator", "import", "backups"];
const TOOL_HIDDEN = ["emergency", "connect", "teams"];

/** v1.2.53: on a phone, Face ID / fingerprint is set up by itself right after the vault opens (the phone asks once). */
function PhoneBioAuto() {
  const v = useVault();
  const vRef = useRef(v);
  vRef.current = v;
  const running = useRef(false);
  useEffect(() => { bioAutoColdStart = false; }, []); // the vault is open: a later lock is not a fresh start
  const waiting = Boolean(v.busy || v.recovery || v.onboarding || v.resetOffer || v.pendingEkip || v.ekipCloudOffer);
  const open = v.accounts.filter((a) => a.source === "local" && !a.locked && !a.pendingTotp && a.token).map((a) => a.user.email).join(",");
  useEffect(() => {
    if (!hasPhoneBio() || isPublicMode() || !open || waiting) return;
    const timer = window.setTimeout(() => {
      if (running.current || document.hidden) return;
      running.current = true;
      void (async () => {
        for (const email of open.split(",")) {
          if (bioAutoAsked(email) || await hasBioWrap(email).catch(() => true)) continue;
          if (!(await phoneBioAvailable())) return;
          await vRef.current.enableBiometric(email, true).catch(() => undefined);
        }
      })().finally(() => { running.current = false; });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [open, waiting]);
  return null;
}

let bioAutoColdStart = true;

function OnboardingScreen({ overlay = false }: { overlay?: boolean }) {
  const v = useVault();
  const step = v.onboarding;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [bio, setBio] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [formError, setFormError] = useState("");
  const bits = password.length * (password ? 4 : 0);
  const strength = password.length >= 16 ? "strong" : password.length >= 12 ? "good" : password.length >= 8 ? "fair" : "weak";
  useEffect(() => {
    void window.desktopBridge?.bioStatus?.().then((status) => setBioAvailable(Boolean(status.available))).catch(() => undefined);
    if (hasPhoneBio()) void phoneBioAvailable().then(setBioAvailable);
  }, []);
  // v1.2.6: Esc closes the create/unlock vault screen; errors are shown inside the card too.
  useDismissable(() => { if (v.onboarding) v.clearOnboarding(); });
  if (!step) return null;
  const initial = (step.email[0] || "1").toUpperCase();
  const showError = (error: unknown) => {
    const code = vaultErrorCode(error);
    if (code === "mismatch") { setFormError(v.t("auth.mismatch")); return; }
    setFormError(errorText(v.settings.lang, code));
  };
  const card = (
      <div className="auth-card stack" style={{ position: "relative" }} data-testid="onboarding-card">
        <ModalCloseBtn onClose={() => v.clearOnboarding()} testId="onboarding-close-btn" />
        <div className="brand"><BrandMark size={42} /><strong>{v.t("app.name")}</strong></div>
        <div className="account-badge">
          <span className="avatar">{initial}</span>
          <strong>{step.email}</strong>
        </div>
        <h1>{step.step === "create" ? v.t("auth.createTitle") : v.t("auth.unlockTitle")}</h1>
        {step.step === "create" && <p className="muted">{v.t("auth.createHint")}</p>}
        <label className="field">{v.t("auth.master")}
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={step.step === "create" ? "new-password" : "current-password"} />
        </label>
        {step.step === "create" && (
          <>
            <div className="strength-bar" aria-hidden="true"><span className={strength} /></div>
            <label className="field">{v.t("auth.confirm")}
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </label>
          </>
        )}
        {bioAvailable && !hasPhoneBio() && (
          <label className="row"><input type="checkbox" checked={bio} onChange={(e) => setBio(e.target.checked)} />{v.t("auth.bioQuick")}</label>
        )}
        <button
          className="primary"
          onClick={() => {
            setFormError("");
            if (step.step === "create") void v.createVault(password, confirm, bio).catch(showError);
            else void v.unlockGoogle(password, bio).catch(showError);
          }}
        >
          {step.step === "create" ? v.t("auth.createAction") : v.t("auth.unlockAction")}
        </button>
        {step.step === "unlock" && bioAvailable && (
          <button className="ghost" onClick={() => void v.unlockBiometric(step.email).catch(() => undefined)}>{v.t("auth.bio")}</button>
        )}
        {step.step === "unlock" && (
          <button className="ghost" onClick={() => v.openReset(step.email)}>{v.t("auth.forgotMail")}</button>
        )}
        {formError && <p className="form-error" role="alert" data-testid="onboarding-error" style={{ color: "#f87171", margin: 0, fontSize: 14 }}>{formError}</p>}
        <button className="ghost" onClick={() => v.clearOnboarding()}>{v.t("action.cancel")}</button>
        {v.busy && <p className="muted">{v.busy}</p>}
        <span hidden>{bits}</span>
      </div>
  );
  if (overlay) return <div className="modal-back onboarding-back" onMouseDown={(event) => { if (event.target === event.currentTarget) v.clearOnboarding(); }}>{card}</div>;
  return <div className="auth">{card}</div>;
}

async function refreshInterface() {
  if (window.desktopBridge?.reloadApp) {
    await window.desktopBridge.reloadApp();
    return;
  }
  if ("serviceWorker" in navigator) {
    const rows = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(rows.map((row) => row.unregister())).catch(() => undefined);
  }
  if (window.caches) {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(keys.map((key) => caches.delete(key))).catch(() => undefined);
  }
  window.location.reload();
}

const APP_VERSION = String(pkg.version || "");

function UpdateBanner() {
  const v = useVault();
  const [manifest, setManifest] = useState<{ version: string; notesTr: string; notesEn: string; desktopUpdate?: boolean; desktopVersion?: string; webBuildId?: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [dismissedKey, setDismissedKey] = useState("");
  useEffect(() => {
    const check = (announce = false) => {
      const load = window.desktopBridge?.checkUpdates
        ? window.desktopBridge.checkUpdates()
        : fetch("/updates/latest.json", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null));
      void Promise.resolve(load).then((next) => {
        if (!next) return;
        setManifest(next as typeof manifest);
        const desktop = detectEmbeddedDesktop();
        const loadedBuildId = String(process.env.NEXT_PUBLIC_BUILD_ID || WEB_BUILD_ID || "").trim();
        const remoteBuildId = String(next.webBuildId || "").trim();
        const remoteVersion = String((next as { version?: string }).version || "").trim();
        // v1.2.34: the Mac package can carry an older version than Windows (`desktopVersion` from the desktop app).
        const pkgVersion = String((next as { desktopVersion?: string }).desktopVersion || remoteVersion).trim();
        const desktopUpdate = shouldShowDesktopUpdateBanner({ isDesktop: desktop, desktopUpdate: Boolean((next as { desktopUpdate?: boolean }).desktopUpdate), remoteVersion: pkgVersion, currentVersion: APP_VERSION });
        const webStale = shouldShowWebReloadBanner({ isDesktop: desktop, remoteVersion, currentVersion: APP_VERSION, remoteBuildId, localBuildId: loadedBuildId });
        if (announce && !desktopUpdate && !webStale) v.setToast({ text: v.t("update.current") });
        // v1.2.17: people who never press «Güncellemeyi denetle» still hear about a new version — once per version,
        // as a Windows notification (the app usually sits in the tray), besides the banner in the window.
        if (desktopUpdate && pkgVersion) {
          try {
            if (window.localStorage.getItem("pm169.updateNotified") !== pkgVersion) {
              window.localStorage.setItem("pm169.updateNotified", pkgVersion);
              const en = v.settings.lang === "en";
              void sendNativeNotification(
                en ? `169 Password Manager ${pkgVersion} is ready` : `169 Password Manager ${pkgVersion} hazır`,
                en ? "Open the app and press «Update now»." : "Uygulamayı açıp «Şimdi güncelle»ye bas.",
                "pm169-update",
              );
            }
          } catch { /* storage blocked */ }
        }
      }).catch(() => {
        if (announce) v.setToast({ text: v.t("update.failed"), tone: "error" });
      });
    };
    // v1.2.17: check on start, every hour, and when the window comes back (after sleep / from the tray) if the last check is 20+ min old.
    let last = Date.now();
    const run = () => { last = Date.now(); check(); };
    check();
    const timer = window.setInterval(run, 60 * 60 * 1000);
    const onBack = () => { if (document.visibilityState !== "hidden" && Date.now() - last > 20 * 60 * 1000) run(); };
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    const onManual = () => check(true);
    window.addEventListener("pm169-check-updates", onManual);
    window.desktopBridge?.onUpdateProgress?.((percent) => setProgress(percent));
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("pm169-check-updates", onManual);
    };
  }, []);
  if (!manifest) return null;
  const loadedBuildId = String(process.env.NEXT_PUBLIC_BUILD_ID || WEB_BUILD_ID || "").trim();
  const remoteBuildId = String(manifest.webBuildId || "").trim();
  const desktop = detectEmbeddedDesktop();
  const showWeb = shouldShowWebReloadBanner({ isDesktop: desktop, remoteVersion: manifest.version, currentVersion: APP_VERSION, remoteBuildId, localBuildId: loadedBuildId });
  const showDesktop = shouldShowDesktopUpdateBanner({ isDesktop: desktop, desktopUpdate: Boolean(manifest.desktopUpdate), remoteVersion: manifest.desktopVersion || manifest.version, currentVersion: APP_VERSION });
  if (!showDesktop && !showWeb) return null;
  const bannerKey = `${manifest.version}|${remoteBuildId}`;
  if (dismissedKey === bannerKey) return null;
  const rawNotes = String((v.settings.lang === "en" ? manifest.notesEn : manifest.notesTr) || "").replace(/\s+/g, " ").trim();
  const notes = rawNotes.length > 110 ? `${rawNotes.slice(0, 107).trimEnd()}…` : rawNotes;
  return (
    <div className="update-banner update-banner-compact">
      <div className="update-banner-head">
        {showDesktop ? <strong>{v.t("update.ready", { v: manifest.version })}</strong> : <strong>{v.t("update.webReady")}</strong>}
        <button type="button" className="update-banner-close" aria-label={v.settings.lang === "en" ? "Close" : "Kapat"} title={v.settings.lang === "en" ? "Close" : "Kapat"} onClick={() => setDismissedKey(bannerKey)}>×</button>
      </div>
      {notes && <span className="muted update-banner-note" title={rawNotes}>{notes}</span>}
      {progress != null && (
        <div className="update-progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      )}
      {progress != null && <span>{progress}%</span>}
      {showDesktop ? (
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setProgress(0);
            void window.desktopBridge?.downloadUpdate?.()
              .then((result) => {
                if (!result?.ok) throw new Error(result?.error || "update_failed");
                return window.desktopBridge?.installUpdate?.();
              })
              .catch(() => {
                setBusy(false);
                v.setToast({ text: v.t("update.failed"), tone: "error" });
              });
          }}
        >
          {v.t("update.now")}
        </button>
      ) : (
        <button className="primary" onClick={() => void refreshInterface()}>{v.t("update.refresh")}</button>
      )}
    </div>
  );
}

function accountHeadline(account: Account) {
  const email = account.user.email || "";
  const label = (account.user.displayLabel || "").trim();
  const local = email.split("@")[0] || "";
  // Keep a clean hierarchy: bold name on line 1, muted email on line 2.
  if (!label || label.toLowerCase() === email.toLowerCase() || label.toLowerCase() === local.toLowerCase()) return local || email;
  if (local && label.toLowerCase() === (local + email).toLowerCase()) return local;
  return label;
}

// v1.2.25: budget for the quiet «open without Enter» checks (see LockedVaultScreen)
const QUIET_TRIES = 3;
const quietKey = (id: string) => `pm169.quietFails.${id}`;
function readQuietFails(id: string): number { try { return Number(localStorage.getItem(quietKey(id)) || 0) || 0; } catch { return QUIET_TRIES; } }
function bumpQuietFails(id: string): number { const n = readQuietFails(id) + 1; try { localStorage.setItem(quietKey(id), String(n)); } catch { /* storage blocked: readQuietFails already says «no budget» */ } return n; }
function clearQuietFails(id: string) { try { localStorage.removeItem(quietKey(id)); } catch { /* ignore */ } }

function LockedVaultScreen({ onAdd, onUnlock, onBeforeUnlock }: { onAdd: () => void; onUnlock: (email: string) => void; onBeforeUnlock?: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const accounts = v.accounts;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [bioEnrolled, setBioEnrolled] = useState<boolean | null>(null);
  const [bioError, setBioError] = useState("");
  const [bioBusy, setBioBusy] = useState(false);
  const [unlockError, setUnlockError] = useState("");
  const [renewGoogle, setRenewGoogle] = useState(false);
  const [attemptStatus, setAttemptStatus] = useState<PinAttemptStatus>({ count: 0, max: 5, remaining: 5, lockedOut: false });
  const [rememberWebDevice, setRememberWebDevice] = useState(false);
  const isDesktop = isDesktopEnvironment();
  const passInputRef = useRef<HTMLInputElement | null>(null);
  // v1.2.37: Ekip accounts open together with the 169 vault (one unlock), so the screen starts on a 169 account.
  const vaultAccounts = accounts.filter((row) => row.source !== "ekip");
  const selected = accounts.find((row) => row.accountId === selectedId) || vaultAccounts.find((row) => row.accountId === v.active) || vaultAccounts[0] || accounts[0];
  const selectedKey = selected?.accountId || "";
  // v1.2.67: a reset that is not finished yet says here what to do next (the app may have been closed since)
  const resetProgress = selected && selected.source !== "ekip" ? readResetProgress(selected.user.email) : null;
  useEffect(() => {
    window.desktopBridge?.onFocusUnlock?.(() => {
      window.setTimeout(() => passInputRef.current?.focus(), 60);
    });
  }, []);
  useEffect(() => {
    let alive = true;
    setBioError("");
    if (!selectedKey) {
      setBioEnrolled(null);
      return;
    }
    setRememberWebDevice(getRememberDevicePreference(selectedKey));
    void getPinAttemptStatus(selectedKey)
      .then((st) => { if (alive) setAttemptStatus(st); })
      .catch(() => undefined);
    void hasBioWrap(selectedKey)
      .then((ok) => { if (alive) setBioEnrolled(ok); })
      .catch(() => { if (alive) setBioEnrolled(null); });
    return () => { alive = false; };
  }, [selectedKey]);
  const unlocking = useRef(false);
  async function unlock() {
    if (!selected || !password || unlocking.current) return;
    unlocking.current = true;
    try { await unlockNow(); } finally { unlocking.current = false; }
  }
  async function unlockNow() {
    if (!selected || !password) return;
    onBeforeUnlock?.();
    setBioError("");
    setUnlockError("");
    setRenewGoogle(false);
    try {
      await v.unlockPassword(selected.accountId, password);
      clearQuietFails(selected.accountId);
      setQuietFails(0);
      setPassword("");
      const cleared = await resetPinAttempts(selected.accountId);
      setAttemptStatus(cleared);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : error instanceof Error ? error.message : "generic";
      if (code === "wrong_master" || code === "invalid_credentials" || code === "generic") {
        const nextSt = await recordPinFailure(selected.accountId);
        setAttemptStatus(nextSt);
        if (nextSt.lockedOut) {
          setUnlockError(
            en
              ? "Local Secret Key wiped after 5 failed attempts. Your cloud vault is safe; re-link with Google sign-in and your Emergency Kit Secret Key."
              : "5 hatalı deneme nedeniyle bu cihazdaki yerel anahtar temizlendi. Buluttaki verileriniz güvende; Google ile giriş yapıp Acil Durum Kiti'ndeki Gizli Anahtar ile tekrar bağlanın."
          );
        } else if (nextSt.remaining === 1) {
          setUnlockError(
            en
              ? "Last attempt remaining — one more failure will wipe the local Secret Key on this device."
              : "Son 1 deneme hakkı — başarısız olursa bu cihazda saklanan Gizli Anahtar silinir (buluttaki kayıtların güvende kalır)."
          );
        } else {
          setUnlockError(errorText(v.settings.lang, code));
        }
      } else {
        setUnlockError(errorText(v.settings.lang, code));
      }
      setRenewGoogle(code === "google_session_expired");
    }
  }
  // v1.2.24: no Enter needed — ~0.6 s after typing stops the password is checked quietly (never counted as a failed
  // try); when it is right the vault opens. A wrong or half-typed password just waits for more typing or Enter.
  // v1.2.25 security: quiet checks have their own small budget (QUIET_TRIES wrong ones, kept on this device across
  // reloads, reset only by a successful unlock). After that the vault no longer opens by itself: Enter is needed and every
  // try is counted again, so the quiet check cannot be used to guess passwords without limit.
  const [autoChecking, setAutoChecking] = useState(false);
  const [quietFails, setQuietFails] = useState(0);
  useEffect(() => { setQuietFails(selectedKey ? readQuietFails(selectedKey) : 0); }, [selectedKey]);
  const autoSeq = useRef(0);
  useEffect(() => {
    const seq = ++autoSeq.current;
    if (!selected || selected.source === "ekip" || selected.pendingTotp || attemptStatus.lockedOut || password.length < 4 || v.busy || readQuietFails(selected.accountId) >= QUIET_TRIES) { setAutoChecking(false); return; }
    const pw = password, id = selected.accountId;
    const timer = window.setTimeout(() => {
      setAutoChecking(true);
      void v.quickCheckMaster(id, pw).then((ok) => {
        if (seq !== autoSeq.current) return;
        setAutoChecking(false);
        if (ok) void unlock();
        else setQuietFails(bumpQuietFails(id));
      }).catch(() => { if (seq === autoSeq.current) setAutoChecking(false); });
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [password, selected?.accountId, attemptStatus.lockedOut]);
  async function unlockWithHello(auto = false) {
    if (!selected || bioBusy) return;
    setUnlockError("");
    setRenewGoogle(false);
    setBioError("");
    setBioBusy(true);
    try {
      const enrolled = await hasBioWrap(selected.accountId).catch(() => false);
      setBioEnrolled(enrolled);
      if (!enrolled) {
        setBioError(v.t("err.biometric_unenrolled_hello"));
        v.setToast({ text: v.t("err.biometric_unenrolled_hello"), tone: "error" });
        return;
      }
      await v.unlockBiometric(selected.accountId, auto);
    } catch (error) {
      const code = error instanceof Error ? error.message : "biometric_failed";
      if (code.startsWith("biometric_stale")) setBioEnrolled(await hasBioWrap(selected.accountId).catch(() => false));
      if (auto && code === "biometric_cancelled") return;
      const text = code === "biometric_unenrolled" ? v.t("err.biometric_unenrolled_hello") : errorText(v.settings.lang, code);
      setBioError(text);
      v.setToast({ text, tone: "error" });
    } finally {
      setBioBusy(false);
    }
  }
  // v1.2.53: on a phone the lock screen asks for Face ID / fingerprint by itself: when the app starts and when it comes
  // back to the front. Not right after «Kilitle», and not again within 3 s (the phone's own prompt can hide the page).
  const helloRef = useRef(unlockWithHello);
  helloRef.current = unlockWithHello;
  const autoBio = useRef({ busy: false, last: 0 });
  useEffect(() => {
    if (!hasPhoneBio() || bioEnrolled !== true) return;
    const run = () => {
      const a = autoBio.current;
      if (document.hidden || a.busy || Date.now() - a.last < 3000) return;
      a.busy = true;
      void helloRef.current(true).finally(() => { a.busy = false; a.last = Date.now(); });
    };
    if (bioAutoColdStart) run();
    bioAutoColdStart = false;
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [bioEnrolled, selectedKey]);
  // v1.2.37: Sticky Password-style small unlock card — brand on top, the password box and the Windows Hello /
  // Touch ID button right away; no account list to click first. Other remembered 169 accounts sit in a small
  // picker; Ekip opens together with the vault. Rarely used actions live under «Diğer seçenekler».
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <div className="auth lock-auth">
      <div className="auth-card stack lock-screen lock-compact">
        <div className="lock-brand">
          <BrandMark size={38} />
          <strong>{v.t("app.name")}</strong>
          <span className="lock-lang"><LangToggle /></span>
        </div>
        {vaultAccounts.length > 1 ? (
          <label className="lock-account-pick">
            <AccountGlyph account={selected} />
            <select
              data-testid="lock-account-select"
              value={selected?.accountId || ""}
              aria-label={en ? "Account" : "Hesap"}
              onChange={(e) => { setSelectedId(e.target.value); v.setActive(e.target.value); setPassword(""); }}
            >
              {vaultAccounts.map((account) => (
                <option key={account.accountId} value={account.accountId}>{accountHeadline(account)} — {account.user.email}</option>
              ))}
            </select>
          </label>
        ) : selected ? (
          <div className="lock-account-one" data-testid="lock-account-one">
            <AccountGlyph account={selected} />
            <span className="muted">{selected.user.email}</span>
          </div>
        ) : null}
        {selected?.pendingTotp && (
          <div className="lock-bio-msg" role="status" data-testid="pending-totp-banner">
            {en
              ? "Two-factor verification (2FA) is enabled for this vault. Enter your 6-digit code to finish unlocking."
              : "Bu kasada iki adımlı doğrulama (2FA) açık. Kilidi açmayı tamamlamak için 6 haneli doğrulama kodunu gir."}
            <button type="button" className="primary" style={{ marginTop: 8, width: "100%" }} onClick={() => onUnlock(selected.accountId)}>
              {en ? "Enter 2FA code" : "2FA kodunu gir"}
            </button>
          </div>
        )}
        {selected && selected.source === "ekip" && (
          <button type="button" className="primary" onClick={() => onUnlock(selected.accountId)}><Lock />{v.t("action.unlock")}</button>
        )}
        {resetProgress && selected && (
          <div className="lock-bio-msg" role="status" data-testid="reset-pending">
            {resetProgress.stage === "mail"
              ? v.t("auth.resetUnfinished")
              : Date.now() < (resetProgress.waitUntil || 0)
                ? v.t("auth.resetSavedUntil", { time: new Date(resetProgress.waitUntil || 0).toLocaleTimeString(en ? "en-GB" : "tr-TR", { hour: "2-digit", minute: "2-digit" }) })
                : v.t("auth.resetSavedReady")}
            {resetProgress.stage === "mail" && (
              <button type="button" className="ghost" data-testid="reset-continue" style={{ marginTop: 8, width: "100%" }} onClick={() => v.openReset(selected.user.email, true)}>{v.t("auth.resetContinue")}</button>
            )}
          </div>
        )}
        {selected && selected.source !== "ekip" && (
          <form className="stack lock-form" onSubmit={(event) => { event.preventDefault(); void unlock(); }}>
            <div className="input-wrap lock-pass">
              <Lock />
              <input
                ref={passInputRef}
                autoFocus
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={en ? "Enter your master password" : "Ana kasa şifreni gir"}
                aria-label={v.t("auth.master")}
                autoComplete="current-password"
              />
              {autoChecking && <Loader2 size={15} className="spin auto-check" data-testid="auto-unlock-checking" aria-label={en ? "Checking" : "Kontrol ediliyor"} />}
              <button type="button" className="iconbtn" onClick={() => setShow((on) => !on)} title={show ? v.t("ui.hide") : v.t("ui.reveal")} aria-label={show ? v.t("ui.hide") : v.t("ui.reveal")}>{show ? <EyeOff /> : <Eye />}</button>
            </div>
            <div className="lock-actions">
              <button className="primary lock-open" type="submit" disabled={!password || Boolean(v.busy)}><Lock />{v.t("action.unlock")}</button>
              <button
                type="button"
                className="lock-bio-round"
                data-testid="lock-bio-btn"
                disabled={bioBusy}
                onClick={() => void unlockWithHello()}
                title={v.t("auth.bio")}
                aria-label={v.t("auth.bio")}
              >
                {bioBusy ? <Loader2 size={20} className="spin" /> : <Fingerprint size={22} />}
              </button>
            </div>
            <span className="muted small auto-unlock-hint" data-testid="auto-unlock-hint">{quietFails >= QUIET_TRIES
              ? (en ? "For safety it no longer opens by itself after several wrong passwords: press Enter." : "Birkaç yanlış şifreden sonra güvenlik için kendiliğinden açılma kapandı: Enter'a bas.")
              : (en ? "Opens by itself when the password is right." : "Şifre doğruysa kendiliğinden açılır.")}</span>
            {!isDesktop && (
              <label className="row" style={{ gap: 8, fontSize: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  data-testid="web-remember-device-lock"
                  checked={rememberWebDevice}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setRememberWebDevice(next);
                    setRememberDevicePreference(selected.accountId, next);
                  }}
                />
                <span className="muted">
                  {en ? "Remember this device (store Secret Key in this browser)" : "Bu cihazı hatırla (bir dahaki sefere Gizli Anahtar sorulmasın)"}
                </span>
              </label>
            )}
            {attemptStatus.lockedOut && !unlockError && (
              <div className="lock-bio-msg error" role="alert" data-testid="pin-lockout-banner">
                {en
                  ? "Local Secret Key wiped after 5 failed attempts. Your cloud vault is safe; re-link with Google sign-in and your Emergency Kit Secret Key."
                  : "5 hatalı deneme nedeniyle bu cihazdaki yerel anahtar temizlendi. Buluttaki verileriniz güvende; Google ile giriş yapıp Acil Durum Kiti'ndeki Gizli Anahtar ile tekrar bağlanın."}
              </div>
            )}
            {unlockError && (
              <div className="lock-bio-msg error" role="alert">
                {unlockError}
                {renewGoogle && (
                  <button type="button" className="ghost" style={{ marginTop: 8, width: "100%" }} disabled={v.googleWaiting} onClick={() => void v.loginGoogle().catch(() => undefined)}>
                    {en ? "Renew Google session" : "Google ile oturumu yenile"}
                  </button>
                )}
              </div>
            )}
            {bioError ? (
              <div className="lock-bio-msg error" role="alert">{bioError}</div>
            ) : bioEnrolled === false ? (
              <div className="lock-bio-msg">{v.t("err.biometric_unenrolled_hello")}</div>
            ) : null}
          </form>
        )}
        {v.busy && <p className="muted" style={{ margin: 0 }}>{v.busy}</p>}
        <div className="lock-foot">
          {selected && <button type="button" className="lock-link" onClick={() => v.openReset(selected.user.email)}>{en ? "Forgot password" : "Şifremi unuttum"}</button>}
          <button type="button" className="lock-link" data-testid="lock-more" aria-expanded={moreOpen} onClick={() => setMoreOpen((on) => !on)}>{en ? "More options" : "Diğer seçenekler"}</button>
        </div>
        {moreOpen && (
          <div className="lock-more" data-testid="lock-more-menu">
            <button type="button" className="ghost" onClick={onAdd}><Plus />{en ? "Add another account" : "Başka hesap ekle"}</button>
            {selected && (
              <button type="button" className="ghost" onClick={() => { if (window.confirm(en ? "Remove this account from this device?" : "Bu hesap bu cihazdan kaldırılsın mı?")) void v.logout(selected.accountId); }}>
                {en ? "Remove this account from this device" : "Bu hesabı bu cihazdan kaldır"}
              </button>
            )}
          </div>
        )}
        {v.pendingEkip && <EkipVaultModal accountId={v.pendingEkip} onClose={() => v.cancelPendingEkip()} />}
      </div>
    </div>
  );
}

function IconField({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="row">{icon}{label}</span>
      {children}
    </label>
  );
}

function AuthModal({ onClose }: { onClose: () => void }) {
  const v = useVault();
  const [mode, setMode] = useState<"login" | "register" | "recover" | "ekip">(v.registerOffer ? "register" : "login");
  const [email, setEmail] = useState(v.registerOffer || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [vk, setVk] = useState(false);
  const [newAccountKind, setNewAccountKind] = useState<"personal" | "office">("personal");
  const [ekipError, setEkipError] = useState("");
  const [ekipGoogleBusy, setEkipGoogleBusy] = useState(false);
  async function connectEkipGoogle() {
    setEkipError("");
    setEkipGoogleBusy(true);
    try {
      await v.connectEkip({ google: true });
      onClose();
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : v.t("err.ekip_auth");
      setEkipError(message);
    } finally {
      setEkipGoogleBusy(false);
    }
  }
  const adminAccount = v.accounts.find((a) => !a.locked && a.user.role === "admin");
  const en = v.settings.lang === "en";
  async function submit() {
    try {
      if (mode === "login") await v.login(email, password);
      if (mode === "register") {
        if (password !== confirm) {
          v.setToast({ text: v.t("auth.mismatch"), tone: "error" });
          return;
        }
        if (adminAccount?.token && adminAccount.source !== "demo") {
          await api("admin/allowlist", {
            token: adminAccount.token,
            body: {
              email: email.trim().toLowerCase(),
              role: "member",
              accountKind: newAccountKind,
              disabled: false,
              office: newAccountKind === "office",
            },
          }).catch(() => undefined);
        }
        await v.register(email, password);
      }
      if (mode === "recover") await v.recover(email, code, password);
      if (mode === "ekip") {
        await v.connectEkip({ email, password });
        onClose();
        return;
      }
      onClose();
    } catch {
      /* toast already set */
    }
  }
  const authClose = useCallback(() => onClose(), [onClose]);
  useDismissable(authClose);
  return (
    <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) authClose(); }}>
      <div className="modal stack" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={authClose} testId="auth-close" />
        <div className="brand"><BrandMark /><strong>{v.t("app.name")}</strong></div>
        <div className="tabs">
          <button className={`ghost ${mode === "login" ? "on" : ""}`} onClick={() => setMode("login")}><Lock />{v.t("auth.login")}</button>
          {(v.registerOffer || mode === "register") && <button className={`ghost ${mode === "register" ? "on" : ""}`} onClick={() => setMode("register")}><User />{v.t("auth.register")}</button>}
          <button className={`ghost ${mode === "recover" ? "on" : ""}`} onClick={() => setMode("recover")}><KeyRound />{v.t("auth.forgot")}</button>
          {v.accounts.some((a) => !a.locked) && <button className={`ghost ${mode === "ekip" ? "on" : ""}`} onClick={() => setMode("ekip")}><Building2 />{v.t("auth.ekip")}</button>}
        </div>
        {mode === "register" && (
          <div className="stack" style={{ gap: 6 }}>
            <p className="muted" style={{ margin: 0 }}>{v.t("auth.inviteOnly")}</p>
            {adminAccount && (
              <div className="row" data-testid="admin-new-email-kind" style={{ gap: 8, alignItems: "center" }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  {en ? "Admin 1-step allowlist + create:" : "Yönetici 1 adımda izin listesi + yeni hesap:"}
                </span>
                <button
                  type="button"
                  className={`ghost ${newAccountKind === "personal" ? "on" : ""}`}
                  onClick={() => setNewAccountKind("personal")}
                >
                  {en ? "Personal" : "Kişisel"}
                </button>
                <button
                  type="button"
                  className={`ghost ${newAccountKind === "office" ? "on" : ""}`}
                  onClick={() => setNewAccountKind("office")}
                >
                  {en ? "Office" : "Ofis"}
                </button>
              </div>
            )}
          </div>
        )}
        {v.registerOffer && <p className="muted">{v.t("err.account_missing")}</p>}
        {mode === "ekip" && <p className="muted">{v.t("office.shared")}</p>}
        {/* v1.2.18: Google first, then «veya», then e-mail + password with its own clearly named button. */}
        {mode === "ekip" && (
          <button className="primary" data-testid="ekip-google-btn" disabled={ekipGoogleBusy} onClick={() => void connectEkipGoogle()}>
            <Building2 />{ekipGoogleBusy ? (en ? "Waiting for Google in your browser..." : "Tarayıcıda Google seçimi bekleniyor...") : v.t("auth.ekipGoogle")}
          </button>
        )}
        {mode === "ekip" && ekipError && <p className="error-banner" role="alert" data-testid="ekip-google-error" style={{ color: "#f87171", margin: 0 }}>{ekipError}</p>}
        {mode === "ekip" && <div className="or-divider"><span>{en ? "or" : "veya"}</span></div>}
        <IconField icon={<Mail size={14} strokeWidth={1.75} />} label={v.t("auth.email")}>
          <div className="input-wrap"><Mail /><input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></div>
        </IconField>
        {mode === "recover" && (
          <IconField icon={<KeyRound size={14} strokeWidth={1.75} />} label={v.t("auth.recovery")}>
            <input value={code} onChange={(e) => setCode(e.target.value)} />
          </IconField>
        )}
        <IconField icon={<Lock size={14} strokeWidth={1.75} />} label={mode === "ekip" ? v.t("auth.ekipPass") : v.t("auth.master")}>
          <div className="input-wrap"><Lock /><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} /></div>
        </IconField>
        {mode === "register" && (
          <IconField icon={<Shield size={14} strokeWidth={1.75} />} label={v.t("auth.confirm")}>
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </IconField>
        )}
        {mode === "login" && <PublicModeToggle en={en} />}
        {mode === "login" && <button className="ghost" onClick={() => void v.loginGoogle().then(onClose).catch(() => undefined)}>{v.t("auth.google")}</button>}
        {mode === "login" && <button className="ghost" onClick={() => { onClose(); v.openReset(email); }}>{v.t("auth.forgotMail")}</button>}
        {mode === "ekip" && (
          <button className="ghost ekip-mail-btn" data-testid="ekip-mail-btn" disabled={!email.trim() || !password} onClick={() => void submit()}>
            <Mail />{en ? "Connect with e-mail and password" : "E-posta ve şifreyle bağlan"}
          </button>
        )}
        <button className="ghost" onClick={() => setVk(true)}><Keyboard />{v.t("auth.vk")}</button>
        {vk && <VirtualKeyboard onClose={() => setVk(false)} onType={(ch) => setPassword((prev) => (ch === "back" ? prev.slice(0, -1) : prev + ch))} />}
        <div className="row">
          {mode !== "ekip" && <button className="primary" onClick={() => void submit()}>{mode === "register" ? v.t("auth.register") : mode === "recover" ? v.t("auth.recoverAction") : v.t("auth.login")}</button>}
          <button className="ghost" onClick={onClose}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

// v1.2.59: several passkeys answer one sign-in (Windows passkey manager): the user picks the account.
type PasskeyPick = { choices: { id: string; title: string; user: string; vault: string }[]; resolve: (id: string | null) => void };
function PasskeyPicker() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [pick, setPick] = useState<PasskeyPick | null>(null);
  useEffect(() => {
    const on = (e: Event) => setPick(((e as CustomEvent).detail as PasskeyPick | null) || null);
    window.addEventListener("pm169:passkey-pick", on);
    return () => window.removeEventListener("pm169:passkey-pick", on);
  }, []);
  const close = useCallback(() => {
    setPick((now) => { now?.resolve(null); return null; });
  }, []);
  if (!pick) return null;
  return <PasskeyPickerModal pick={pick} en={en} onClose={close} onChoose={(id) => { pick.resolve(id); setPick(null); }} />;
}
function PasskeyPickerModal({ pick, en, onClose, onChoose }: { pick: PasskeyPick; en: boolean; onClose: () => void; onChoose: (id: string) => void }) {
  useDismissable(onClose);
  return (
    <div className="modal-back key-top-back" data-testid="passkey-pick" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal stack" style={{ position: "relative", maxWidth: 440 }}>
        <ModalCloseBtn onClose={onClose} />
        <h2 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}><KeyRound size={20} />{en ? "Sign in with which passkey?" : "Hangi geçiş anahtarıyla giriş yapılsın?"}</h2>
        <div className="stack" style={{ gap: 8 }}>
          {pick.choices.map((c, i) => (
            <button key={c.id} type="button" className={i === 0 ? "primary" : "ghost"} data-testid="passkey-pick-row" autoFocus={i === 0}
              style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, textAlign: "left", padding: "10px 14px" }}
              onClick={() => onChoose(c.id)}>
              <strong>{c.user || c.title}</strong>
              <span className="muted" style={{ fontSize: 12 }}>{c.title} · {c.vault}</span>
            </button>
          ))}
        </div>
        <button type="button" className="ghost" onClick={onClose}>{en ? "Cancel" : "Vazgeç"}</button>
      </div>
    </div>
  );
}

function useDismissable(onClose: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function ModalCloseBtn({ onClose, testId }: { onClose: () => void; testId?: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  return (
    <button
      type="button"
      className="iconbtn modal-close-btn modal-x-float"
      data-testid={testId || "modal-x-btn"}
      aria-label={en ? "Close" : "Kapat"}
      title={en ? "Close" : "Kapat"}
      onClick={onClose}
    >
      <X size={17} />
    </button>
  );
}

function EkipVaultModal({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [mode, setMode] = useState<"check" | "unlock" | "setup" | "code">("check");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const close = useCallback(() => { if (mode !== "code") onClose(); }, [onClose, mode]);
  useDismissable(close);
  useEffect(() => {
    let live = true;
    void v.ekipNeedsSetup(accountId).then((needs) => { if (live) setMode(needs ? "setup" : "unlock"); });
    return () => { live = false; };
  }, [accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  const email = accountId.replace(/^ekip:/, "");
  const pwGood = password.length >= 6 && /[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(password) && /\d/.test(password);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setErr("");
    if (mode === "unlock") {
      if (password) void v.unlockEkip(accountId, password).then(() => undefined).catch(() => undefined);
      return;
    }
    if (mode === "setup") {
      if (!pwGood) { setErr(v.t("err.ekip_pw_weak")); return; }
      if (password !== password2) { setErr(en ? "Passwords do not match." : "Şifreler aynı değil."); return; }
      void v.setupEkip(accountId, password).then((c) => { setCode(c); setMode("code"); setPassword(""); setPassword2(""); }).catch(() => undefined);
    }
  }

  return (
    <div className="modal-back key-top-back" data-testid="ekip-vault-modal" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <form className="modal stack" style={{ position: "relative" }} onSubmit={submit}>
        {mode !== "code" && <ModalCloseBtn onClose={close} testId="ekip-vault-close" />}
        <div className="brand"><span className="badge-icon office"><Building2 size={18} strokeWidth={1.75} /></span>
          <h2>{mode === "setup" ? (en ? "Set up Ekip vault" : "Ekip kasasını kur") : mode === "code" ? (en ? "Your recovery code" : "Kurtarma kodun") : v.t("auth.ekipVault")}</h2></div>
        <p className="muted">{email}</p>
        {mode === "check" && <p className="muted"><Loader2 className="spin" size={14} /> {en ? "Checking…" : "Kontrol ediliyor…"}</p>}
        {mode === "unlock" && (
          <div className="input-wrap"><Lock /><input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        )}
        {mode === "setup" && (
          <>
            <p className="muted" data-testid="ekip-setup-note">{en
              ? "This account has no Ekip Merkezi vault yet. Choose a vault password here; you don't need to open Ekip Merkezi. Office passwords become visible as soon as the admin's Ekip vault is open (automatic)."
              : "Bu hesabın Ekip Merkezi kasası henüz yok. Kasa şifresini burada belirle; Ekip Merkezi'ni açman gerekmez. Ofis şifreleri, yöneticinin Ekip kasası açık olduğunda kendiliğinden görünür hâle gelir."}</p>
            <label className="small muted">{en ? "Vault password (min. 6, letters + digits)" : "Kasa şifresi (en az 6, harf + rakam)"}</label>
            <div className="input-wrap"><Lock /><input type="password" autoFocus data-testid="ekip-setup-pw" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></div>
            <label className="small muted">{en ? "Repeat" : "Tekrar"}</label>
            <div className="input-wrap"><Lock /><input type="password" data-testid="ekip-setup-pw2" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" /></div>
            <p className="muted small">{en ? `Tip: you can use the same password as your 169 PM master password; after this, ${bioName()} opens it.` : `İpucu: 169 PM ana şifrenle aynısını kullanabilirsin; bundan sonra ${bioName()} ile açılır.`}</p>
          </>
        )}
        {mode === "code" && (
          <>
            <p className="muted">{en ? "Shown only once. If you forget the vault password, this is the only way back. Save it now, e.g. as a secure note in your personal vault." : "Yalnızca bir kez gösterilir. Kasa şifreni unutursan tek dönüş yolu budur. Şimdi kaydet; örneğin kişisel kasanda güvenli bir not olarak."}</p>
            <code className="recovery-code" data-testid="ekip-recovery-code">{code}</code>
            <div className="row">
              <button type="button" className="ghost" onClick={() => { void navigator.clipboard.writeText(code).then(() => setCopied(true)); }}>{copied ? (en ? "Copied" : "Kopyalandı") : (en ? "Copy" : "Kopyala")}</button>
            </div>
          </>
        )}
        {err && <p className="error-banner" role="alert" style={{ color: "#f87171", margin: 0 }}>{err}</p>}
        <div className="row">
          {mode === "unlock" && <button className="primary" type="submit" disabled={!password}><Lock />{v.t("action.unlock")}</button>}
          {mode === "setup" && <button className="primary" type="submit" data-testid="ekip-setup-btn" disabled={!password || !password2}><ShieldCheck />{en ? "Set up vault" : "Kasayı kur"}</button>}
          {mode === "code" && <button className="primary" type="button" data-testid="ekip-code-done" onClick={() => onClose()}>{en ? "I saved it" : "Kaydettim"}</button>}
          {mode !== "code" && <button className="ghost" type="button" data-testid="ekip-vault-cancel" onClick={close}>{v.t("action.cancel")}</button>}
        </div>
      </form>
    </div>
  );
}

// v1.2.9 — admin, one click: open every existing office record to the two office accounts.
function EkipOfficeBanner() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [busy, setBusy] = useState(false);
  const admin = v.accounts.find((a) => a.source === "ekip" && !a.locked && a.user.email.toLowerCase() === EKIP_ADMIN_EMAIL);
  if (!admin) return null;
  const office = ["office1@example.com", "office2@example.com"];
  const missing = admin.items.filter((it) => !it.deletedAt && office.some((em) => !it.acl.some((row) => row.email.toLowerCase() === em))).length;
  if (!missing) return null;
  return (
    <div className="office-banner" data-testid="ekip-office-banner">
      <Building2 size={16} />
      <span>{en ? `${missing} office records are not visible to the office accounts yet.` : `${missing} ofis kaydı henüz ofis hesaplarına açık değil.`}</span>
      <button type="button" className="primary" disabled={busy} data-testid="ekip-office-add-all" onClick={() => { setBusy(true); void v.ekipAddOfficeAll(admin.accountId).catch((e: unknown) => v.setToast({ tone: "error", text: errorText(v.settings.lang, e instanceof Error ? e.message : String(e)) })).finally(() => setBusy(false)); }}>
        {busy ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}{en ? "Add office accounts to all" : "Tümüne ofis hesaplarını ekle"}
      </button>
    </div>
  );
}
function EkipGoogleButton({ onDone }: { onDone: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        className="primary"
        data-testid="ekip-google-btn"
        disabled={busy}
        onClick={() => {
          setError("");
          setBusy(true);
          void v.connectEkip({ google: true }).then(onDone).catch((err: unknown) => {
            setError(err instanceof Error && err.message ? err.message : v.t("err.ekip_auth"));
          }).finally(() => setBusy(false));
        }}
      >
        <Building2 />{busy ? (en ? "Waiting for Google in your browser..." : "Tarayıcıda Google seçimi bekleniyor...") : v.t("auth.ekipGoogle")}
      </button>
      {error && <p className="error-banner" role="alert" data-testid="ekip-google-error" style={{ color: "#f87171", margin: 0 }}>{error}</p>}
    </>
  );
}

function UnlockModal({ email, onClose }: { email: string; onClose: () => void }) {
  const v = useVault();
  const account = v.accounts.find((row) => row.accountId === email || row.user.email === email);
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [totp, setTotp] = useState("");
  const [totpError, setTotpError] = useState("");
  const [totpBusy, setTotpBusy] = useState(false);
  const unlockClose = useCallback(() => onClose(), [onClose]);
  useDismissable(unlockClose);
  if (account?.source === "ekip") {
    return (
      <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="modal stack" style={{ position: "relative" }}>
          <ModalCloseBtn onClose={onClose} />
          <h2>{account.user.email}</h2>
          <p className="muted">{v.t("auth.ekip")}</p>
          <EkipGoogleButton onDone={onClose} />
          <button className="ghost" onClick={onClose}>{v.t("action.cancel")}</button>
        </div>
      </div>
    );
  }
  if (account?.pendingTotp) {
    const en = v.settings.lang === "en";
    async function submitTotp() {
      if (totpBusy) return;
      setTotpError("");
      setTotpBusy(true);
      try {
        await v.confirmTotp(email, totp);
        onClose();
      } catch (error) {
        const code = error instanceof ApiError ? error.code : "invalid_totp";
        setTotpError(errorText(v.settings.lang, code));
      } finally {
        setTotpBusy(false);
      }
    }
    return (
      <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <form className="modal stack" style={{ position: "relative" }} data-testid="totp-modal" onSubmit={(event) => { event.preventDefault(); void submitTotp(); }}>
          <ModalCloseBtn onClose={onClose} />
          <h2>{v.t("auth.totp")}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {en
              ? "Enter the 6-digit code from your authenticator app or one of your backup codes."
              : "Kimlik doğrulayıcı uygulamandaki 6 haneli kodu veya yedek kodlarından birini gir."}
          </p>
          <input
            autoFocus
            type="text"
            inputMode="text"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="one-time-code"
            value={totp}
            onChange={(e) => { setTotp(e.target.value); setTotpError(""); }}
            placeholder={en ? "6-digit code or backup code" : "6 haneli kod veya yedek kod"}
            aria-label={v.t("auth.totp")}
          />
          {totpError && <div className="lock-bio-msg error" role="alert">{totpError}</div>}
          <p className="muted small" data-testid="totp-help" style={{ margin: 0 }}>
            {en
              ? "The Secret Key and the recovery code do not work here. No code? On a device where this vault is already open: Settings → Security → Two-step sign-in → Turn off. Then sign in here again."
              : "Gizli Anahtar ve kurtarma kodu burada çalışmaz. Kodun yoksa: bu kasanın açık olduğu bir cihazda Ayarlar → Güvenlik → İki adımlı doğrulama → Kapat'a bas, sonra buradan yeniden giriş yap."}
          </p>
          <button className="primary" type="submit" disabled={!totp.trim() || totpBusy}>{v.t("action.unlock")}</button>
          <button className="ghost" type="button" onClick={onClose}>{v.t("action.cancel")}</button>
        </form>
      </div>
    );
  }
  return (
    <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal stack" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={onClose} />
        <div className="brand">{account ? <AccountGlyph account={account} /> : <BrandMark />}<h2>{account ? accountName(account) : email}</h2></div>
        <div className="input-wrap"><Lock /><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={v.t("auth.master")} /></div>
        <button className="primary" onClick={() => void v.unlockPassword(email, password).then(onClose).catch(() => undefined)}><Lock />{v.t("action.unlock")}</button>
        <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder={v.t("auth.pin")} />
        <button className="ghost" onClick={() => void v.unlockPin(email, pin).then(onClose)}><Keyboard />{v.t("auth.pin")}</button>
        <button className="ghost" onClick={() => void v.unlockBiometric(email).then(onClose).catch(() => undefined)}><Fingerprint />{v.t("auth.bio")}</button>
        <button className="ghost" onClick={() => { onClose(); v.openReset(account?.user.email || email); }}>{v.t("auth.forgotMail")}</button>
        <button className="ghost" onClick={onClose}>{v.t("action.cancel")}</button>
      </div>
    </div>
  );
}

function RecoveryModal() {
  const v = useVault();
  return (
    <div className="modal-back key-top-back">
      <div className="modal stack">
        <h2>{v.t("auth.recovery")}</h2>
        <p className="muted">{v.t("auth.recoveryOptional")}</p>
        <p className="muted">{v.t("auth.recoveryKeep")}</p>
        <p>{v.recovery}</p>
        <button className="primary" onClick={() => v.clearRecovery()}><Check />{v.t("auth.saved")}</button>
      </div>
    </div>
  );
}

// v1.2.31: the Ekip Merkezi key came with the 169 office account; this device only needs the Google sign-in for Ekip.
function EkipCloudModal({ email }: { email: string }) {
  const v = useVault();
  const close = useCallback(() => v.dismissEkipCloudOffer(), [v]);
  useDismissable(close);
  const en = v.settings.lang === "en";
  return (
    <div className="modal-back key-top-back" data-testid="ekip-cloud-modal" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal stack ekip-cloud" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} />
        <div className="ekip-cloud-head">
          <span className="ekip-cloud-icon"><Users size={20} strokeWidth={1.75} /></span>
          <div>
            <h2>{en ? "Connect Ekip Merkezi on this device" : "Ekip Merkezi'ni bu cihazda bağla"}</h2>
            <p className="muted">{email}</p>
          </div>
        </div>
        <p className="muted">
          {en
            ? "Your Ekip Merkezi vault key is already linked to this account. Confirm once with Google: no second vault password."
            : "Ekip Merkezi kasa anahtarın bu hesaba bağlı. Bu cihazda bir kez Google ile onayla, ikinci bir kasa şifresi sorulmaz."}
        </p>
        <button className="primary" data-testid="ekip-cloud-connect" disabled={Boolean(v.busy)} onClick={() => void v.connectEkipFromCloud().catch(() => undefined)}>
          {en ? "Confirm with Google and connect" : "Google ile onayla ve bağla"}
        </button>
        {v.busy && <p className="muted">{v.busy}</p>}
        <button className="ghost" onClick={close}>{en ? "Not now" : "Şimdi değil"}</button>
      </div>
    </div>
  );
}

function ResetModal() {
  const v = useVault();
  const offer = v.resetOffer;
  const resetClose = useCallback(() => v.clearReset(), [v]);
  useDismissable(resetClose);
  const [email, setEmail] = useState(offer?.email || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [verified, setVerified] = useState(Boolean(offer?.oobCode || offer?.verified));
  // v1.2.30: e-mail link → Firebase's page sets a temporary password → typed here proves the e-mail, then the new master password.
  const [linkStep, setLinkStep] = useState(Boolean(offer?.fromLink));
  const [linkPass, setLinkPass] = useState("");
  const [oldPass, setOldPass] = useState("");
  // v1.2.55: 1-hour wait before an e-mail reset may go on (the rules hold the key copy back until then).
  const [now, setNow] = useState(() => Date.now());
  const waitUntil = offer?.waitUntil || 0;
  useEffect(() => {
    if (!waitUntil) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waitUntil]);
  const waiting = Boolean(waitUntil && now < waitUntil);
  const saved = Boolean(offer?.saved);
  const left = Math.max(0, waitUntil - now);
  const leftText = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
  useEffect(() => {
    setEmail(offer?.email || "");
    setVerified(Boolean(offer?.oobCode || offer?.verified));
    if (offer?.fromLink) setLinkStep(true);
    setPassword("");
    setConfirm("");
  }, [offer?.email, offer?.oobCode, offer?.verified, offer?.fromLink]);
  if (!offer) return null;
  const toApp = offer.fromLink && !verified ? backToAppUrl(navigator.userAgent, isPhoneApp(), `${window.location.origin}/?emailReset=1&email=${encodeURIComponent(offer.email)}`) : null;
  return (
    // v1.2.28: always above the lock screen / «Kasanı aç» card (z 40) — it opened behind it on the Mac and could not be used
    <div className="modal-back key-top-back" data-testid="reset-modal" onClick={(e) => { if (e.target === e.currentTarget) v.clearReset(); }}>
      <div className="modal stack" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={() => v.clearReset()} />
        <div className="brand"><BrandMark /><strong>{v.t("app.name")}</strong></div>
        <h2>{v.t(offer.undo ? "auth.undoTitle" : "auth.resetTitle")}</h2>
        {offer.undo ? <p className="muted" data-testid="undo-text">{v.t("auth.undoText")}</p> : !(offer.fromLink && !verified) && <p className="muted">{v.t("auth.resetHint")}</p>}
        <IconField icon={<Mail size={14} strokeWidth={1.75} />} label={v.t("auth.email")}>
          <div className="input-wrap"><Mail /><input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></div>
        </IconField>
        {!verified && !linkStep && <button className="primary" data-testid="reset-send" onClick={() => void v.sendResetLink(email).then(() => setLinkStep(true)).catch(() => undefined)}>{v.t("auth.resetSend")}</button>}
        {!verified && !linkStep && <button type="button" className="link-btn" data-testid="reset-link-have" onClick={() => setLinkStep(true)}>{v.t("auth.resetLinkHave")}</button>}
        {!verified && linkStep && (
          <div className="reset-link-step stack" data-testid="reset-link-step">
            {toApp && <p className="muted">{v.t("auth.resetToAppHint")}</p>}
            {toApp && <a className="primary" style={{ textAlign: "center", textDecoration: "none" }} data-testid="reset-to-app" href={toApp}>{v.t("auth.resetToApp")}</a>}
            <p className="muted">{v.t(toApp ? "auth.resetHere" : offer.fromLink ? "auth.resetBack" : "auth.resetSentSteps")}</p>
            <IconField icon={<KeyRound size={14} strokeWidth={1.75} />} label={v.t("auth.resetLinkPass")}>
              <input type="password" data-testid="reset-link-pass" value={linkPass} onChange={(e) => setLinkPass(e.target.value)} autoComplete="off"
                onKeyDown={(e) => { if (e.key === "Enter" && linkPass) void v.verifyResetLink(email, linkPass).then((next) => { setEmail(next); setVerified(true); setLinkPass(""); }).catch(() => undefined); }} />
            </IconField>
            <button className="primary" data-testid="reset-link-verify" disabled={!linkPass} onClick={() => void v.verifyResetLink(email, linkPass).then((next) => { setEmail(next); setVerified(true); setLinkPass(""); }).catch(() => undefined)}>{v.t("auth.resetLinkVerify")}</button>
            <button type="button" className="link-btn" data-testid="reset-resend" onClick={() => void v.sendResetLink(email).catch(() => undefined)}>{v.t("auth.resetResend")}</button>
          </div>
        )}
        {!verified && <button className="ghost" onClick={() => void v.verifyResetGoogle(email).then((next) => { setEmail(next); setVerified(true); }).catch(() => undefined)}>{v.t("auth.resetGoogle")}</button>}
        {verified && !waiting && !offer.undo && <p className="reset-verified" data-testid="reset-verified">✓ {v.t(saved ? "auth.resetWaitReady" : "auth.resetVerified")}</p>}
        {verified && waiting && !offer.undo && (
          <div className="reset-wait stack" data-testid="reset-wait">
            <strong className="row" style={{ gap: 8 }}><Clock3 size={18} />{v.t("auth.resetWaitTitle")}</strong>
            <div className="reset-wait-clock" data-testid="reset-wait-left"><small>{v.t("auth.resetWaitLeft")}</small><b>{leftText}</b></div>
            <p className="muted" style={{ margin: 0 }}>{v.t("auth.resetWaitText")}</p>
          </div>
        )}
        {verified && offer.undo && (
          <>
            <IconField icon={<Lock size={14} strokeWidth={1.75} />} label={v.t("auth.undoOld")}>
              <input type="password" data-testid="undo-old-pass" value={oldPass} onChange={(e) => setOldPass(e.target.value)} autoComplete="current-password"
                onKeyDown={(e) => { if (e.key === "Enter" && oldPass) void v.undoEmailReset(email, oldPass).catch(() => undefined); }} />
            </IconField>
            <button className="primary" data-testid="undo-apply" disabled={!oldPass} onClick={() => void v.undoEmailReset(email, oldPass).catch(() => undefined)}>{v.t("auth.undoAction")}</button>
          </>
        )}
        {verified && !waiting && !offer.undo && (
          <>
            <IconField icon={<Lock size={14} strokeWidth={1.75} />} label={v.t("auth.resetNew")}>
              <input type="password" data-testid="reset-new" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </IconField>
            {!saved && (
              <IconField icon={<Shield size={14} strokeWidth={1.75} />} label={v.t("auth.confirm")}>
                <input type="password" data-testid="reset-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
              </IconField>
            )}
            <button className="primary" data-testid="reset-save" onClick={() => void v.finishEmailReset(email, password, saved ? password : confirm, offer.oobCode).catch(() => undefined)}>{v.t(saved ? "auth.resetOpen" : "auth.resetSave")}</button>
          </>
        )}
        {!offer.undo && <button className="ghost" onClick={() => setShowCode((open) => !open)}>{v.t("auth.resetCodeFallback")}</button>}
        {!offer.undo && !verified && <button type="button" className="link-btn" data-testid="undo-open" onClick={() => v.openUndoReset(email)}>{v.t("auth.undoLink")}</button>}
        {showCode && !offer.undo && (
          <>
            <IconField icon={<KeyRound size={14} strokeWidth={1.75} />} label={v.t("auth.recovery")}>
              <input value={code} onChange={(e) => setCode(e.target.value)} />
            </IconField>
            <IconField icon={<Lock size={14} strokeWidth={1.75} />} label={v.t("auth.resetNew")}>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </IconField>
            <button className="ghost" onClick={() => void v.recover(email, code, password).then(() => v.clearReset()).catch(() => undefined)}>{v.t("auth.recoverAction")}</button>
          </>
        )}
        {v.googleWaiting && <p className="muted">{v.t("auth.googleWait")}</p>}
        {v.googleWaiting && <button className="ghost" onClick={() => void v.cancelGoogle()}>{v.t("auth.googleCancel")}</button>}
        {!v.googleWaiting && v.busy && <p className="muted">{v.busy}</p>}
        <button className="ghost" onClick={() => v.clearReset()}>{v.t("action.cancel")}</button>
      </div>
    </div>
  );
}

function ownerOf(v: ReturnType<typeof useVault>, item: OpenItem) {
  return v.accounts.find((account) => account.items.some((row) => row.id === item.id))?.accountId || item.via[0];
}

function visibleItems(v: ReturnType<typeof useVault>) {
  const q = v.query.trim().toLowerCase();
  // v1.2.12: typing in the search box searches ALL records of the selected profile, whatever screen / category is open.
  const view = q && v.view !== "trash" ? "all" : v.view;
  // v1.2.5: searching from Favoriler / Hızlı Erişim searches every live item in every unlocked account.
  const quickSearch = view === "quick" && q.length > 0;
  // v1.2.9: a selected profile shows ONLY its own records (office and personal stay separate); «Tüm Kasalar» shows every account.
  // v1.2.11: everything (also «Tüm Kayıtlar» and search) belongs to the selected profile; autofill still uses all accounts.
  void quickSearch;
  const accounts = !v.active ? v.accounts : v.accounts.filter((account) => account.accountId === v.active);
  const items = accounts.flatMap((account) => (account.locked ? [] : account.items));
  return items.filter((item) => {
    if (view === "trash") return Boolean(item.deletedAt);
    if (item.deletedAt) return false;
    if (view === "quick" && !quickSearch) return item.data.favorite || item.data.quickAccess;
    if (view.startsWith("catg:")) {
      // v1.2.11: a main category shows itself + all its sub-categories.
      const group = view.slice(5);
      const own = item.data.categoryId ? v.accounts.flatMap((a) => a.cats || []).find((c) => c.id === item.data.categoryId)?.name : "";
      const names = [own || "", ...String(item.data.fields.ekipCats || "").split(",").map((x) => x.trim())].filter(Boolean);
      if (!names.some((n) => inGroup(n, group))) return false;
    } else if (view.startsWith("cat:")) {
      const catId = view.slice(4);
      // v1.2.9: Ekip categories are stored by name (fields.ekipCats), own categories by id.
      const catName = v.accounts.flatMap((a) => a.cats || []).find((c) => c.id === catId)?.name;
      const ekipNames = String(item.data.fields.ekipCats || "").split(",").map((x) => x.trim());
      // v1.2.11: a main category also lists its sub-categories.
      const allC = v.accounts.flatMap((a) => a.cats || []);
      const ownName = item.data.categoryId ? allC.find((c) => c.id === item.data.categoryId)?.name : "";
      if (item.data.categoryId !== catId && !(catName && [ownName || "", ...ekipNames].some((n) => n && inGroup(n, catName)))) return false;
    } else if (view === "wifi") {
      if (!isWifiItem(item)) return false;
    } else if (view === "memo") {
      if (!(item.data.kind === "memo" && !isWifiItem(item) && !isExpiryReminderEntry(item.data))) return false;
    } else if (KINDS.includes(view as Kind) && item.data.kind !== view) {
      return false;
    } else if (view === "expiry") {
      const date = item.expiresOn || item.data.fields.membership || item.data.logins[0]?.expiresOn;
      if (!date) return false;
    }
    if (!q) return true;
    const hay = `${item.data.name} ${item.data.url} ${item.data.note} ${item.data.body} ${item.data.fields.tags || ""} ${primaryLogin(item.data)?.user || ""} ${item.via.join(" ")}`.toLowerCase();
    return hay.includes(q);
  });
}

function Workspace() {
  const v = useVault();
  if (VAULT_VIEWS.has(v.view) || v.view.startsWith("cat:") || v.view.startsWith("catg:")) return <VaultList />;
  return (
    <div className="workspace">
      <div className="pagepane">
        {/* v1.2.22: every account-specific screen says whose records it shows */}
        {["security", "subs", "documents", "memo", "calendar"].includes(v.view) && <ScopeBar />}
        {v.view === "security" && <DashboardView />}
        {v.view === "subs" && <SubscriptionsView />}
        {v.view === "generator" && <GeneratorPanel />}
        {v.view === "settings" && <SettingsView />}
        {v.view === "documents" && <DocumentsView />}
        {v.view === "memo" && <NotesView labelFor={(k) => { const t = TEMPLATE_FIELD_LABELS[k]; return t ? (v.settings.lang === "en" ? t.en : t.tr) : fieldLabel(k, v.settings.lang === "en", "memo"); }} hidden={FIELD_HIDDEN} />}
        {v.view === "calendar" && <CalendarView />}
        {v.view === "extensions" && <ExtensionsView />}
        {v.view === "eco" && <EcoView />}
        {v.view === "import" && <ImportView />}
        {v.view === "share" && <ShareView />}
        {v.view === "emergency" && <EmergencyView />}
        {v.view === "backups" && <BackupView />}
        {v.view === "connect" && <ConnectView />}
        {v.view === "audit" && <DevicesView />}
        {v.view === "teams" && <TeamView />}
        {v.view === "admin" && <AdminView />}
      </div>
    </div>
  );
}

// v1.2.15: weekly summary — checked on unlock and every 30 minutes; sent once per week when there is news.
function WeeklyDigest() {
  const v = useVault();
  const breached = useSecurityBadge();
  const ref = useRef({ v, breached });
  ref.current = { v, breached };
  const unlocked = v.accounts.some((a) => !a.locked);
  useEffect(() => {
    if (!unlocked) return;
    const check = () => {
      const { v: cur, breached: b } = ref.current;
      const st = digestState();
      const now = new Date();
      if (st.off || !digestDue(now, st.lastWeek)) return;
      const items = cur.accounts.filter((a) => !a.locked).flatMap((a) => a.items);
      const msg = buildDigest(items, b, cur.settings.lang === "en", now);
      markDigestSent(now);
      if (msg) void sendNativeNotification(msg.title, msg.body, "pm169-weekly");
    };
    const first = window.setTimeout(check, 20_000); // let the security check finish first
    const timer = window.setInterval(check, 30 * 60_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [unlocked]);
  return null;
}

function DigestToggle() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [on, setOn] = useState(() => !digestState().off);
  return (
    <div className="set-row" data-testid="digest-row">
      <div className="set-row-info">
        <strong>{en ? "Weekly summary" : "Haftalık kısa özet"}</strong>
        <span>{en ? "Monday morning: leaked passwords, what expires soon, subscriptions renewing this week. Only when there is something to tell." : "Pazartesi sabahı bildirim: sızıntıdaki şifreler, yakında bitenler, bu hafta yenilenen abonelikler. Yalnızca söylenecek bir şey varsa gelir."}</span>
      </div>
      <label className="switch">
        <input type="checkbox" data-testid="digest-toggle" checked={on} onChange={(e) => { setOn(e.target.checked); try { window.localStorage.setItem(DIGEST_OFF, e.target.checked ? "0" : "1"); } catch { /* blocked */ } }} />
        <span>{on ? (en ? "On" : "Açık") : (en ? "Off" : "Kapalı")}</span>
      </label>
    </div>
  );
}

// v1.2.16: right-click on a record — open, copy, edit, favourite, delete (Ekip Merkezi deletes are permanent: asks once more).
// v1.2.16: when the record was first saved, last changed, and when its password last changed (from the password history).
function ItemDates({ item }: { item: OpenItem }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const fmt = (iso: string | null | undefined) => {
    const t = Date.parse(iso || "");
    return Number.isFinite(t) ? new Date(t).toLocaleString(en ? "en-GB" : "tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  };
  const created = fmt(item.createdAt || item.data.createdAt);
  const updated = fmt(item.updatedAt || (item.data as { modifiedAt?: string }).modifiedAt);
  const lg = primaryLogin(item.data) as (ReturnType<typeof primaryLogin> & { passwordChangedAt?: string }) | undefined;
  const hist = lg?.history || [];
  const pwChanged = fmt(lg?.passwordChangedAt || [...hist].map((h) => h.at).filter(Boolean).sort().pop());
  if (!created && !updated) return null;
  return (
    <div className="item-dates" data-testid="item-dates">
      {created && <span><CalendarDays size={13} />{en ? "First saved" : "İlk kayıt"}: <strong>{created}</strong></span>}
      {updated && updated !== created && <span><History size={13} />{en ? "Last updated" : "Son güncelleme"}: <strong>{updated}</strong></span>}
      {pwChanged && <span><KeyRound size={13} />{en ? "Password last changed" : "Şifre son değişti"}: <strong>{pwChanged}</strong></span>}
    </div>
  );
}

// v1.2.18: detail view — the end date is always visible with the days left; if none is set but the comment mentions a
// date ("5 Ağustos 2027 tarihine kadar"), offer to save it as the end date (then it also shows in reminders / calendar).
function DetailExpiry({ item, owner }: { item: OpenItem; owner: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [busy, setBusy] = useState(false);
  const login = item.data.logins[0];
  const date = (item.expiresOn || item.data.fields.membership || (login?.neverExpires ? "" : login?.expiresOn) || "").slice(0, 10);
  const subRenew = (item.data.fields.subRenew || "").slice(0, 10);
  const suggestion = !date ? suggestedEndDate(`${item.data.note || ""} ${item.data.body || ""}`) : null;
  async function save(isoDate: string) {
    setBusy(true);
    try {
      const data = login
        ? { ...item.data, logins: item.data.logins.map((row, i) => (i === 0 ? { ...row, expiresOn: isoDate, neverExpires: false } : row)) }
        : { ...item.data, fields: { ...item.data.fields, membership: isoDate } };
      await v.saveItem(owner, data, item);
      v.setToast({ text: en ? "End date saved" : "Bitiş tarihi kaydedildi" });
    } catch (error) {
      v.setToast({ tone: "error", text: errorText(v.settings.lang, error instanceof Error ? error.message : String(error)) });
    } finally { setBusy(false); }
  }
  if (date || subRenew) {
    return (
      <div className="detail-expiry" data-testid="detail-expiry">
        {date && <ExpiryBadge date={date} always en={en} />}
        {subRenew && subRenew !== date && <span className="detail-expiry-sub">{en ? "Renews" : "Yenileme"}: <ExpiryBadge date={subRenew} always en={en} /></span>}
      </div>
    );
  }
  if (!suggestion) return null;
  const shown = new Date(`${suggestion}T00:00:00Z`).toLocaleDateString(en ? "en-GB" : "tr-TR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="detail-expiry suggest" data-testid="detail-expiry-suggest">
      <Clock3 size={15} />
      <span>{en ? <>The comment mentions <strong>{shown}</strong>. Save it as the end date?</> : <>Yorumda <strong>{shown}</strong> geçiyor. Bitiş tarihi olarak kaydedilsin mi?</>}</span>
      <button type="button" className="primary small" disabled={busy} onClick={() => void save(suggestion)} data-testid="detail-expiry-save">
        {busy ? <Loader2 className="spin" size={14} /> : <Check size={14} />}{en ? "Save as end date" : "Bitiş tarihi olarak kaydet"}
      </button>
    </div>
  );
}

// v1.2.16: «Bitiş 24.12.2026 · 3 gün kaldı» — amber within 30 days, red within 7 days or past. In «Süre Hatırlatmaları»
// it is always shown; elsewhere only when the date is close.
function ExpiryBadge({ date, always, en }: { date: string; always: boolean; en: boolean }) {
  const iso = (date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const now = new Date();
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  if (!always && days > 30) return null;
  const tone = days < 0 || days <= 7 ? "danger" : days <= 30 ? "warn" : "ok";
  const left = days < 0 ? (en ? `expired ${-days} day(s) ago` : `${-days} gün önce bitti`) : days === 0 ? (en ? "ends today" : "bugün bitiyor") : days === 1 ? (en ? "1 day left" : "yarın bitiyor") : (en ? `${days} days left` : `${days} gün kaldı`);
  return (
    <span className={`expiry-badge ${tone}`} data-testid="expiry-badge">
      <Clock3 size={12} />{en ? "Ends" : "Bitiş"} {new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(en ? "en-GB" : "tr-TR", { timeZone: "UTC" })} · <strong>{left}</strong>
    </span>
  );
}

function openSite(url: string) {
  const href = siteHref(url);
  if (url && safeHttpUrl(href)) window.open(href, "_blank", "noopener");
}

function RowMenu({ menu, picked, onOpen, onClose, onBulkDone }: { menu: { item: OpenItem; x: number; y: number }; picked?: OpenItem[]; onOpen: (id: string) => void; onClose: () => void; onBulkDone?: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const { item } = menu;
  const owner = ownerOf(v, item);
  const account = v.accounts.find((a) => a.accountId === owner);
  const ekip = account?.source === "ekip";
  const [confirm, setConfirm] = useState(false);
  const [bulkBusy, setBulkBusy] = useState("");
  const bulk = picked && picked.length > 1 ? picked : null;
  const bulkEkip = bulk ? bulk.some((it) => v.accounts.find((a) => a.accountId === ownerOf(v, it))?.source === "ekip") : false;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  useEffect(() => {
    const el = ref.current;
    if (el) setPos({ left: Math.max(8, Math.min(menu.x, window.innerWidth - el.offsetWidth - 8)), top: Math.max(8, Math.min(menu.y, window.innerHeight - el.offsetHeight - 8)) });
    const away = (e: Event) => { if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return; onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("mousedown", away, true);
    window.addEventListener("wheel", away, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", away, true); window.removeEventListener("wheel", away, true); window.removeEventListener("resize", onClose); window.removeEventListener("keydown", key); };
  }, [menu.x, menu.y, onClose]);
  const login = primaryLogin(item.data);
  const pass = itemSecret(item);
  const fav = item.data.favorite || item.data.quickAccess;
  const run = (fn: () => unknown) => { onClose(); void Promise.resolve(fn()).catch(() => v.setToast({ text: v.t("err.generic"), tone: "error" })); };
  async function deleteBulk() {
    if (!bulk) return;
    let done = 0;
    setBulkBusy(`0/${bulk.length}`);
    for (const it of bulk) {
      try { await v.trashItem(it); done += 1; } catch { /* keep going */ }
      setBulkBusy(`${done}/${bulk.length}`);
    }
    setBulkBusy("");
    v.setToast({ text: en ? `${done} records deleted.` : `${done} kayıt silindi.` });
    onBulkDone?.();
    onClose();
  }
  if (bulk) {
    return (
      <div ref={ref} className="row-menu" role="menu" data-testid="row-menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
        <div className="row-menu-title">{en ? `${bulk.length} records selected` : `${bulk.length} kayıt seçili`}</div>
        {!confirm ? (
          <button type="button" role="menuitem" className="danger" data-testid="row-menu-bulk-delete" onClick={() => setConfirm(true)}><Trash2 size={15} />{en ? `Delete ${bulk.length} selected…` : `Seçili ${bulk.length} kaydı sil…`}</button>
        ) : (
          <button type="button" role="menuitem" className="danger strong" data-testid="row-menu-bulk-confirm" disabled={!!bulkBusy} onClick={() => void deleteBulk()}>
            {bulkBusy ? <Loader2 className="spin" size={15} /> : <Trash2 size={15} />}
            {bulkBusy || (bulkEkip ? (en ? `Yes, delete ${bulk.length} (Ekip Merkezi: for good)` : `Evet, ${bulk.length} kaydı sil (Ekip Merkezi'ndekiler kalıcı)`) : (en ? `Yes, move ${bulk.length} to trash` : `Evet, ${bulk.length} kaydı çöpe at`))}
          </button>
        )}
        <div className="row-menu-sep" />
        <button type="button" role="menuitem" onClick={() => { onBulkDone?.(); onClose(); }}><X size={15} />{en ? "Clear selection" : "Seçimi bırak"}</button>
      </div>
    );
  }
  return (
    <div ref={ref} className="row-menu" role="menu" data-testid="row-menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
      <div className="row-menu-title">{item.data.name || siteHost(item.data.url)}</div>
      <button type="button" role="menuitem" onClick={() => run(() => onOpen(item.id))}><Eye size={15} />{en ? "Open" : "Aç"}</button>
      {login?.user && <button type="button" role="menuitem" onClick={() => run(() => v.copySecret(login.user, en ? "Username copied" : "Kullanıcı adı kopyalandı"))}><User size={15} />{en ? "Copy username" : "Kullanıcı adını kopyala"}</button>}
      {pass && <button type="button" role="menuitem" onClick={() => run(() => v.copySecret(pass, en ? "Password copied" : "Şifre kopyalandı"))}><KeyRound size={15} />{en ? "Copy password" : "Şifreyi kopyala"}</button>}
      {item.data.url && <button type="button" role="menuitem" onClick={() => run(() => openSite(item.data.url))}><ExternalLink size={15} />{en ? "Open site" : "Siteyi aç"}</button>}
      <div className="row-menu-sep" />
      <button type="button" role="menuitem" onClick={() => run(() => (isExpiryReminderEntry(item.data) ? v.setExpiryEditor({ email: owner, item }) : v.setEditor({ email: owner, item, draft: item.data })))}><Pencil size={15} />{en ? "Edit" : "Düzenle"}</button>
      <button type="button" role="menuitem" onClick={() => run(() => v.saveItem(owner, { ...item.data, favorite: !fav, quickAccess: !fav }, item))}><Star size={15} />{fav ? (en ? "Remove from favourites" : "Favorilerden çıkar") : (en ? "Add to favourites" : "Favorilere ekle")}</button>
      <div className="row-menu-sep" />
      {!confirm ? (
        <button type="button" role="menuitem" className="danger" data-testid="row-menu-delete" onClick={() => (ekip ? setConfirm(true) : run(() => v.trashItem(item)))}><Trash2 size={15} />{ekip ? (en ? "Delete…" : "Sil…") : (en ? "Delete (to trash)" : "Sil (çöpe)")}</button>
      ) : (
        <button type="button" role="menuitem" className="danger strong" data-testid="row-menu-delete-confirm" onClick={() => run(() => v.trashItem(item))}><Trash2 size={15} />{en ? "Yes, delete for good (Ekip Merkezi has no trash)" : "Evet, kalıcı sil (Ekip Merkezi'nde çöp yok)"}</button>
      )}
    </div>
  );
}

function SubscriptionsView() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const scope = v.accounts.filter((a) => !a.locked && (!v.active || a.accountId === v.active));
  const subs = useMemo(() => collectSubs(scope.flatMap((a) => a.items)), [scope]);
  const totals = subTotals(subs);
  const money = (n: number, c: string) => { try { return new Intl.NumberFormat(en ? "en-US" : "tr-TR", { style: "currency", currency: c, maximumFractionDigits: 2 }).format(n); } catch { return `${n.toFixed(2)} ${c}`; } };
  const itemOf = (id: string) => scope.flatMap((a) => a.items.map((it) => ({ it, a }))).find((x) => x.it.id === id);
  return (
    <div className="stack subs-view" data-testid="subs-view">
      <div className="brand"><span className="badge-icon personal"><Repeat size={18} /></span><h2>{en ? "My subscriptions" : "Aboneliklerim"}</h2></div>
      <p className="muted">{en
        ? "What you pay every month and year, and what renews next. Add a fee to any login: Edit → «Subscription»."
        : "Her ay ve her yıl ne ödediğin, sırada neyin yenileneceği. Bir kayda ücret eklemek için: Düzenle → «Abonelik» bölümü."}</p>
      {!subs.length ? (
        <div className="empty-hint panel" data-testid="subs-empty">
          <Repeat />
          <p>{en ? "No subscriptions yet. Open e.g. Netflix, Adobe or your hosting record, choose Edit and fill «Subscription»." : "Henüz abonelik yok. Örneğin Netflix, Adobe ya da hosting kaydını aç, Düzenle de ve «Abonelik» bölümünü doldur."}</p>
        </div>
      ) : (
        <>
          <div className="subs-totals">
            {totals.map((t) => (
              <div key={t.currency} className="panel subs-total" data-testid="subs-total">
                <span className="muted">{en ? `${t.count} subscriptions · ${t.currency}` : `${t.count} abonelik · ${t.currency}`}</span>
                <strong>{money(t.monthly, t.currency)}<small>{en ? " / month" : " / ay"}</small></strong>
                <span className="muted">{money(t.yearly, t.currency)}{en ? " a year" : " yılda"}</span>
              </div>
            ))}
          </div>
          <div className="stack">
            {subs.map((s) => {
              const days = daysUntil(s.renew);
              const found = itemOf(s.id);
              return (
                <div key={s.id} className="item subs-row" data-testid="subs-row" role="button" tabIndex={0} onClick={() => { if (found) v.setEditor({ email: found.a.accountId, item: found.it, draft: found.it.data }); }}>
                  {found && <ItemGlyph item={found.it} />}
                  <span className="item-meta"><strong>{s.name}</strong><span className="muted">{money(s.price, s.currency)} · {s.cycle === "year" ? (en ? "yearly" : "yıllık") : (en ? "monthly" : "aylık")}</span></span>
                  {s.renew && <span className={`pill ${days !== null && days <= 7 ? "warn" : ""}`}>{days === 0 ? (en ? "renews today" : "bugün yenileniyor") : days === 1 ? (en ? "tomorrow" : "yarın") : en ? `in ${days} days · ${s.renew}` : `${days} gün sonra · ${new Date(s.renew).toLocaleDateString("tr-TR")}`}</span>}
                </div>
              );
            })}
          </div>
          <p className="muted" style={{ fontSize: 12.5 }}>{en ? "Different currencies are totalled separately (no exchange rates)." : "Farklı para birimleri ayrı toplanır (kur çevrilmez)."}</p>
        </>
      )}
    </div>
  );
}

function TotpBadge({ secret }: { secret: string }) {
  const [code, setCode] = useState("");
  useEffect(() => {
    let live = true;
    const tick = async () => {
      if (document.hidden) return; // v1.2.13: no work while the window is hidden / in the tray
      const next = await totpCode(secret);
      if (live && next) setCode(next.code);
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [secret]);
  if (!code) return null;
  return <span className="totp-chip">{code}</span>;
}

// v1.2.7/1.2.8: chip keys for the category bar (own category, else every Ekip Merkezi category; [] = uncategorized).
function chipKeysOf(item: OpenItem, cats: { id: string; name: string }[]): string[] {
  if (isBook(item.data)) { const own = (item.data.fields.bookCat || "").trim(); return own ? [own] : []; }
  const cat = item.data.categoryId ? cats.find((c) => c.id === item.data.categoryId) : null;
  // v1.2.13: a category literally named «Kategorisiz» (Ekip Merkezi has one) counts as uncategorized — no second «Kategorisiz» chip.
  const isNone = (n: string) => /^(kategorisiz|uncategorized)$/i.test(n.trim());
  if (cat && !isNone(cat.name)) return [cat.name.trim()];
  return String(item.data.fields.ekipCats || "").split(",").map((x) => x.trim()).filter((x) => x && !isNone(x));
}
function chipKeyOf(item: OpenItem, cats: { id: string; name: string }[]): string {
  return chipKeysOf(item, cats)[0] || "";
}

// v1.2.11 — bulk category for the selected records.
function PickBar({ accountId, picked, all, onPick, onDone }: { accountId: string; picked: Set<string>; all: string[]; onPick: (s: Set<string>) => void; onDone: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const acc = v.accounts.find((a) => a.accountId === accountId);
  const names = acc?.source === "ekip" ? (acc.cats || []).map((c) => c.name) : (acc?.cats || []).map((c) => c.name);
  const [name, setName] = useState(names[0] || "");
  const [busy, setBusy] = useState("");
  async function apply() {
    const n = name.trim();
    if (!n || !picked.size) return;
    setBusy("0");
    try {
      const done = await v.bulkSetCategory(accountId, [...picked], n, (d, t) => setBusy(`${d}/${t}`));
      v.setToast({ text: en ? `${done} records → ${n}` : `${done} kayıt «${n}» kategorisine eklendi.` });
      onDone();
    } finally { setBusy(""); }
  }
  return (
    <div className="pick-bar" data-testid="pick-bar">
      <strong>{picked.size} {en ? "selected" : "seçili"}</strong>
      <button type="button" className="ghost small" onClick={() => onPick(picked.size === all.length ? new Set() : new Set(all))}>{picked.size === all.length ? (en ? "Clear" : "Temizle") : (en ? "Select all" : "Tümünü seç")}</button>
      <input className="pick-cat-input" list="pick-cat-names" value={name} placeholder={en ? "Category" : "Kategori"} onChange={(e) => setName(e.target.value)} data-testid="pick-cat-input" disabled={!picked.size} />
      <datalist id="pick-cat-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <button type="button" className="primary" disabled={!picked.size || !name.trim() || !!busy} onClick={() => void apply()} data-testid="pick-apply">
        {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Tag size={14} />{en ? "Apply" : "Kategori ver"}</>}
      </button>
      <button type="button" className="ghost small" onClick={onDone}>{v.t("action.cancel")}</button>
      <span className="muted pick-hint">{!picked.size ? (en ? "Click records to select them · Shift = range · Ctrl = one by one" : "Kayıtlara tıklayarak seç · Shift = aralık · Ctrl = tek tek") : (en ? "Shift = range · Ctrl = one by one · right-click = delete" : "Shift = aralık · Ctrl = tek tek · sağ tık = sil")}</span>
    </div>
  );
}

// v1.2.11 — on-device auto-categorize: preview by suggested category, untick what is wrong, apply.
function AutoCategorizeModal({ accountId, section, onClose }: { accountId: string; section?: string; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const acc = v.accounts.find((a) => a.accountId === accountId);
  const cats = acc?.cats || [];
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const rows = useMemo(() => (acc ? acc.items.filter((it) => !it.deletedAt && !NO_PASSWORD_CATS.has(sectionOf(it)) && (!section || sectionOf(it) === section) && chipKeysOf(it, cats).length === 0) : []), [acc, cats, section]);
  const plan = useMemo(() => groupSuggestions(rows), [rows]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const chosen = plan.groups.reduce((n, [, list]) => n + list.filter((it) => !off.has(it.id)).length, 0);
  async function apply() {
    const assign = plan.groups.map(([cat, list]) => ({ name: cat, ids: list.filter((it) => !off.has(it.id)).map((it) => it.id) })).filter((p) => p.ids.length);
    setBusy("0");
    const total = await v.bulkAssignCategories(accountId, assign, (d, t) => setBusy(`${d}/${t}`), "auto");
    setBusy("");
    v.setToast({ text: en ? `${total} records categorized.` : `${total} kayıt kategorilendi.` });
    onClose();
  }
  return (
    <div className="modal-back" data-testid="auto-cat-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="auto-cat-close" />
        <div className="brand"><span className="badge-icon personal"><Sparkles size={18} /></span><h2>{en ? "Auto-categorize" : "Otomatik kategorile"}</h2></div>
        <p className="muted">{en
          ? `${rows.length} uncategorized records in this account. Suggestions come from each record's address and name, worked out on this device only. Records that fit no rule go to «${MISC_CATEGORY}». Untick what is wrong, then apply. A category you change by hand later stays as you set it.`
          : `Bu hesapta ${rows.length} kategorisiz kayıt var. Öneriler her kaydın adresine ve adına bakılarak yalnızca bu cihazda çıkarıldı; hiçbir kurala uymayanlar «${MISC_CATEGORY}» grubuna gider. Yanlış olanların işaretini kaldır, sonra uygula. Sonradan elle değiştirdiğin kategori olduğu gibi kalır.`}</p>
        <div className="auto-cat-list">
          {plan.groups.map(([cat, list]) => {
            const on = list.filter((it) => !off.has(it.id)).length;
            return (
              <div key={cat} className="auto-cat-group" data-testid="auto-cat-group">
                <div className="auto-cat-head">
                  <input type="checkbox" checked={on === list.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < list.length; }} onChange={() => { const next = new Set(off); for (const it of list) { if (on === list.length) next.add(it.id); else next.delete(it.id); } setOff(next); }} />
                  <strong>{cat}</strong>
                  <span className="pill">{on}/{list.length}</span>
                  <button type="button" className="ghost small" onClick={() => setOpen(open === cat ? null : cat)}>{open === cat ? (en ? "Hide" : "Gizle") : (en ? "Show" : "Göster")}</button>
                </div>
                {open === cat && (
                  <div className="auto-cat-items">
                    {list.map((it) => (
                      <label key={it.id} className="auto-cat-item">
                        <input type="checkbox" checked={!off.has(it.id)} onChange={() => { const next = new Set(off); if (next.has(it.id)) next.delete(it.id); else next.add(it.id); setOff(next); }} />
                        <span>{it.data.name || it.data.url}</span>
                        <span className="muted small">{it.data.url}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {plan.groups.length === 0 && <p className="muted">{en ? "No suggestions." : "Öneri bulunamadı."}</p>}
        </div>
        {plan.unknown.length > 0 && <p className="muted small">{en
          ? `${plan.unknown.length} records could not be recognised; select them in the list (☑ button) and give a category in one go.`
          : `${plan.unknown.length} kayıt tanınamadı; listede ☑ düğmesiyle seçip tek seferde kategori verebilirsin.`}</p>}
        <div className="row">
          <button type="button" className="primary" data-testid="auto-cat-apply" disabled={!chosen || !!busy} onClick={() => void apply()}>
            {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Sparkles size={14} />{en ? `Apply to ${chosen}` : `${chosen} kayda uygula`}</>}
          </button>
          <button type="button" className="ghost" disabled={!!busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

// v1.2.53 «Yanlış kategorileri düzelt»: records the automatic tool placed in a category their address does not fit.
// Grouped by the new category; each row shows where it is now. Records whose category was chosen by hand never appear.
function CategoryFixModal({ groups, onApply, onClose }: {
  groups: [string, { row: OpenItem; from: string }[]][];
  onApply: (plan: { name: string; ids: string[] }[], onProgress: (d: number, t: number) => void) => Promise<number>;
  onClose: () => void;
}) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(groups[0]?.[0] ?? null);
  const [busy, setBusy] = useState("");
  const total = groups.reduce((n, [, l]) => n + l.length, 0);
  const chosen = groups.reduce((n, [, l]) => n + l.filter((x) => !off.has(x.row.id)).length, 0);
  async function apply() {
    const plan = groups.map(([cat, l]) => ({ name: cat, ids: l.filter((x) => !off.has(x.row.id)).map((x) => x.row.id) })).filter((p) => p.ids.length);
    setBusy("0");
    const n = await onApply(plan, (d, t) => setBusy(`${d}/${t}`));
    setBusy("");
    v.setToast({ text: en ? `${n} records moved to the right category.` : `${n} kayıt doğru kategoriye taşındı.` });
    onClose();
  }
  return (
    <div className="modal-back" data-testid="cat-fix-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="cat-fix-close" />
        <div className="brand"><span className="badge-icon personal"><Wand2 size={18} /></span><h2>{en ? "Fix wrong categories" : "Yanlış kategorileri düzelt"}</h2></div>
        <p className="muted">{en
          ? `${total} records were placed automatically in a category their address does not fit. Categories you chose by hand are never touched. Untick what should stay, then apply.`
          : `${total} kayıt otomatik olarak adresine uymayan bir kategoriye konmuş. Elle seçtiğin kategorilere hiç dokunulmaz. Kalmasını istediklerinin işaretini kaldır, sonra uygula.`}</p>
        <div className="auto-cat-list">
          {groups.map(([cat, list]) => {
            const on = list.filter((x) => !off.has(x.row.id)).length;
            return (
              <div key={cat} className="auto-cat-group" data-testid="cat-fix-group">
                <div className="auto-cat-head">
                  <input type="checkbox" checked={on === list.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < list.length; }} onChange={() => { const next = new Set(off); for (const x of list) { if (on === list.length) next.add(x.row.id); else next.delete(x.row.id); } setOff(next); }} />
                  <strong>→ {cat}</strong>
                  <span className="pill">{on}/{list.length}</span>
                  <button type="button" className="ghost small" onClick={() => setOpen(open === cat ? null : cat)}>{open === cat ? (en ? "Hide" : "Gizle") : (en ? "Show" : "Göster")}</button>
                </div>
                {open === cat && (
                  <div className="auto-cat-items">
                    {list.map((x) => (
                      <label key={x.row.id} className="auto-cat-item">
                        <input type="checkbox" checked={!off.has(x.row.id)} onChange={() => { const next = new Set(off); if (next.has(x.row.id)) next.delete(x.row.id); else next.add(x.row.id); setOff(next); }} />
                        <span>{x.row.data.name || x.row.data.url}</span>
                        <span className="muted small">{en ? "now: " : "şu an: "}{x.from}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="row">
          <button type="button" className="primary" data-testid="cat-fix-apply" disabled={!chosen || !!busy} onClick={() => void apply()}>
            {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Wand2 size={14} />{en ? `Move ${chosen}` : `${chosen} kaydı taşı`}</>}
          </button>
          <button type="button" className="ghost" disabled={!!busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

// v1.2.17: internal fields never show in the record details («ekipCats» appeared there); the rest get plain names.
const FIELD_HIDDEN = new Set([
  "catBy", "bmCatBy", "ekipCats", "ekipShare", "importedFolder", "bmCat", "noteHtml", "noteImages", "fileDataB64", "fileMime", "fileSize", "tags",
  "expiryCategory", "remindDaysBefore", "subCurrency", "docTypeName", "passwordChangedAt", "allDay", "color", "interval",
  "recurrence", "recurrenceEndType", "recurrenceUntil", "recurrenceCount", "leadTime", "eventDate", "startTime", "endTime", "pm169",
  "customFields", "idKind", "billSame",
  // v1.2.60: books
  "bookCover", "bookCoverOff", "bookCat", "bookStatus", "bookRating",
]);
const FIELD_LABELS: Record<string, [string, string]> = {
  bookAuthor: ["Yazar", "Author"], bookDesc: ["Açıklama", "Description"], bookYear: ["Yayın yılı", "Year"],
  accountHolder: ["Hesap sahibi", "Account holder"], accountNo: ["Hesap no", "Account no"], accountType: ["Hesap türü", "Account type"],
  address1: ["Adres", "Address"], bankName: ["Banka", "Bank"], birthDate: ["Doğum tarihi", "Birth date"], branch: ["Şube", "Branch"],
  cardExpiry: ["Son kullanma", "Expiry"], cardHolder: ["Kart sahibi", "Card holder"], cardNumber: ["Kart numarası", "Card number"],
  cardPin: ["Kart PIN", "Card PIN"], cardType: ["Kart türü", "Card type"], city: ["Şehir", "City"], company: ["Şirket", "Company"],
  country: ["Ülke", "Country"], currency: ["Para birimi", "Currency"], cvv: ["CVV", "CVV"], docNumber: ["Belge no", "Document no"],
  docType: ["Belge türü", "Document type"], email: ["E-posta", "E-mail"], expiresOn: ["Bitiş tarihi", "Expires on"],
  fileName: ["Dosya", "File"], firstName: ["Ad", "First name"], holder: ["Sahibi", "Holder"], iban: ["IBAN", "IBAN"],
  idNumber: ["Kimlik no", "ID number"], issuer: ["Kurum", "Issuer"], issuingBank: ["Veren banka", "Issuing bank"], jobTitle: ["Unvan", "Job title"],
  lastName: ["Soyad", "Last name"], motherName: ["Anne adı", "Mother's name"], fatherName: ["Baba adı", "Father's name"], docNo: ["Seri / belge no", "Document no"], gender: ["Cinsiyet", "Gender"], licenseKey: ["Lisans anahtarı", "License key"], membership: ["Üyelik bitişi", "Membership ends"],
  pass: ["Şifre", "Password"], passportNo: ["Pasaport no", "Passport no"], password: ["Şifre", "Password"], phone: ["Telefon", "Phone"],
  phoneHome: ["Ev telefonu", "Home phone"], phoneMobile: ["Cep telefonu", "Mobile"], pin: ["PIN", "PIN"], routing: ["Routing", "Routing"],
  security: ["Güvenlik", "Security"], ssid: ["Ağ adı (SSID)", "Network (SSID)"], state: ["İl / Eyalet", "State"], swift: ["SWIFT", "SWIFT"],
  zip: ["Posta kodu", "Postal code"], location: ["Yer", "Place"], subPrice: ["Abonelik ücreti", "Subscription price"],
  subCycle: ["Yenileme sıklığı", "Billing cycle"], subRenew: ["Sonraki yenileme", "Next renewal"], user: ["Kullanıcı adı", "Username"],
  companyTitle: ["Firma unvanı", "Company title"], taxOffice: ["Vergi dairesi", "Tax office"], taxNo: ["Vergi no", "Tax number"],
  mersis: ["MERSİS no", "MERSİS no"], companyEmail: ["Firma e-postası", "Company e-mail"], companyPhone: ["Firma telefonu", "Company phone"],
  addrNote: ["Adres tarifi", "Directions"], billAddress1: ["Fatura adresi", "Billing address"], billCity: ["Fatura — ilçe/şehir", "Billing city"],
  billState: ["Fatura — il", "Billing state"], billZip: ["Fatura — posta kodu", "Billing postal code"], billCountry: ["Fatura — ülke", "Billing country"],
};

// v1.2.18: «+ Alan ekle» in the editor of every record type — own title, value, «gizli» (shown as •••), move up / down.
function CustomFieldsEditor({ draft, setDraft, en }: { draft: EntryData; setDraft: (d: EntryData) => void; en: boolean }) {
  const [rows, setRows] = useState<CustomField[]>(() => parseCustomFields(draft.fields[CUSTOM_KEY]));
  const latest = useRef(draft);
  latest.current = draft;
  function commit(next: CustomField[]) {
    setRows(next);
    const cur = latest.current;
    setDraft({ ...cur, fields: { ...cur.fields, [CUSTOM_KEY]: serializeCustomFields(next, en) } });
  }
  return (
    <div className="field form-full custom-fields" data-testid="custom-fields">
      {rows.length > 0 && <span>{en ? "Extra fields" : "Ek alanlar"}</span>}
      {rows.map((row, i) => (
        <div key={i} className="cf-row" data-testid="cf-row">
          <input className="cf-label" value={row.l} placeholder={en ? "Title (e.g. KEP address)" : "Başlık (örn. KEP adresi)"} data-testid="cf-label"
            onChange={(e) => commit(rows.map((r, j) => (j === i ? { ...r, l: e.target.value } : r)))} />
          <input className="cf-value" type={row.s ? "password" : "text"} value={row.v} placeholder={en ? "Value" : "Değer"} data-testid="cf-value"
            onChange={(e) => commit(rows.map((r, j) => (j === i ? { ...r, v: e.target.value } : r)))} />
          <label className="cf-secret" title={en ? "Hidden like a password" : "Şifre gibi gizli"}>
            <input type="checkbox" checked={Boolean(row.s)} onChange={(e) => commit(rows.map((r, j) => (j === i ? { ...r, s: e.target.checked || undefined } : r)))} />
            {en ? "hidden" : "gizli"}
          </label>
          <button type="button" className="iconbtn small" title={en ? "Move up" : "Yukarı"} disabled={i === 0} onClick={() => commit(moveField(rows, i, -1))}><ChevronUp size={14} /></button>
          <button type="button" className="iconbtn small" title={en ? "Move down" : "Aşağı"} disabled={i === rows.length - 1} onClick={() => commit(moveField(rows, i, 1))}><ChevronDown size={14} /></button>
          <button type="button" className="iconbtn small danger" title={en ? "Remove" : "Kaldır"} onClick={() => commit(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
        </div>
      ))}
      <button type="button" className="ghost small cf-add" data-testid="cf-add" disabled={rows.length >= 40} onClick={() => setRows([...rows, { l: "", v: "" }])}>
        <Plus size={14} />{en ? "Add field" : "Alan ekle"}
      </button>
    </div>
  );
}

// v1.2.18: extra fields + «copy whole address» in the record details.
function CustomFieldsDetail({ item }: { item: OpenItem }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [shown, setShown] = useState<Record<number, boolean>>({});
  const rows = parseCustomFields(item.data.fields[CUSTOM_KEY]);
  const isId = item.data.kind === "identity";
  const deliver = isId ? addressText(item.data.fields) : "";
  const bill = isId && item.data.fields.billSame === "0" ? addressText(item.data.fields, "bill") : "";
  return (
    <>
      {rows.map((row, i) => (
        <div key={`cf${i}`} className="field-row" data-testid="cf-detail">
          <span className="field-ico"><NotebookPen /></span>
          <div><div className="label">{row.l}</div><div className={`value ${row.s && !shown[i] ? "secret" : ""}`}>{row.s && !shown[i] ? "••••••••" : row.v}</div></div>
          <div className="row">
            {row.s && <button className="iconbtn" title={shown[i] ? v.t("ui.hide") : v.t("ui.reveal")} onClick={() => setShown({ ...shown, [i]: !shown[i] })}>{shown[i] ? <EyeOff /> : <Eye />}</button>}
            <CopyBtn value={row.v} />
          </div>
        </div>
      ))}
      {(deliver || bill) && (
        <div className="addr-copy-row" data-testid="addr-copy">
          {deliver && <button type="button" className="ghost small" onClick={() => void v.copySecret(deliver, en ? "Delivery address copied" : "Teslimat adresi kopyalandı")}><Copy size={14} />{en ? "Copy delivery address" : "Teslimat adresini kopyala"}</button>}
          {bill && <button type="button" className="ghost small" onClick={() => void v.copySecret(bill, en ? "Billing address copied" : "Fatura adresi kopyalandı")}><Copy size={14} />{en ? "Copy billing address" : "Fatura adresini kopyala"}</button>}
          {!bill && deliver && item.data.fields.billSame !== "0" && <span className="muted small">{en ? "Billing address = delivery address" : "Fatura adresi = teslimat adresi"}</span>}
        </div>
      )}
    </>
  );
}
function fieldLabel(key: string, en: boolean, kind?: string) {
  if (key === "membership" && kind === "identity") return en ? "Valid until" : "Son geçerlilik";
  const l = FIELD_LABELS[key];
  return l ? (en ? l[1] : l[0]) : key;
}

// v1.2.17: trash — delete selected / everything for good, and automatic clean-up after N days (this device's choice).
const TRASH_DAYS_KEY = "pm169.trashDays";
function trashDays(): number {
  try { const n = Number(window.localStorage.getItem(TRASH_DAYS_KEY) ?? "30"); return Number.isFinite(n) ? n : 30; } catch { return 30; }
}

function TrashAutoPurge() {
  const v = useVault();
  const ref = useRef(v);
  ref.current = v;
  useEffect(() => {
    const run = () => {
      const days = trashDays();
      if (!days) return;
      const limit = Date.now() - days * 86_400_000;
      for (const a of ref.current.accounts) {
        if (a.locked || a.source === "ekip") continue;
        const old = a.items.filter((it) => it.deletedAt && Date.parse(it.deletedAt) < limit).map((it) => it.id);
        if (old.length) void ref.current.purgeTrash(a.accountId, old).catch(() => undefined);
      }
    };
    const first = window.setTimeout(run, 90_000);
    const timer = window.setInterval(run, 6 * 60 * 60 * 1000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, []);
  return null;
}

function TrashBar({ accountId, picked, onDone }: { accountId: string; picked: string[]; onDone: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const acc = v.accounts.find((a) => a.accountId === accountId);
  const inTrash = (acc?.items || []).filter((it) => it.deletedAt);
  const [days, setDays] = useState(() => trashDays());
  const [confirm, setConfirm] = useState<null | "picked" | "all">(null);
  const [busy, setBusy] = useState("");
  if (!acc || acc.source === "ekip") return null;
  async function go(which: "picked" | "all") {
    setBusy("0");
    const n = await v.purgeTrash(accountId, which === "picked" ? picked : undefined, (d, t) => setBusy(`${d}/${t}`));
    setBusy("");
    setConfirm(null);
    onDone();
    v.setToast({ text: en ? `${n} records deleted for good.` : `${n} kayıt kalıcı olarak silindi.` });
  }
  const count = confirm === "picked" ? picked.length : inTrash.length;
  return (
    <div className="trash-bar" data-testid="trash-bar">
      <div className="trash-bar-info">
        <Trash2 size={15} />
        <span>{en ? `${inTrash.length} in trash` : `Çöpte ${inTrash.length} kayıt`}</span>
        <label className="trash-days">
          {en ? "Delete automatically after" : "Kendiliğinden sil:"}
          <select data-testid="trash-days" value={days} onChange={(e) => { const n = Number(e.target.value); setDays(n); try { window.localStorage.setItem(TRASH_DAYS_KEY, String(n)); } catch { /* storage blocked */ } }}>
            {[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{en ? `${d} days` : `${d} gün sonra`}</option>)}
            <option value={0}>{en ? "Never" : "Hiçbir zaman"}</option>
          </select>
        </label>
      </div>
      {confirm ? (
        <div className="trash-bar-actions">
          <span className="trash-warn">{en ? `Delete ${count} records for good? This cannot be undone.` : `${count} kayıt kalıcı silinsin mi? Geri alınamaz.`}</span>
          <button type="button" className="danger-solid" data-testid="trash-confirm" disabled={!!busy} onClick={() => void go(confirm)}>{busy ? <><Loader2 className="spin" size={14} />{busy}</> : (en ? "Yes, delete" : "Evet, kalıcı sil")}</button>
          <button type="button" className="ghost" disabled={!!busy} onClick={() => setConfirm(null)}>{v.t("action.cancel")}</button>
        </div>
      ) : (
        <div className="trash-bar-actions">
          {picked.length > 0 && <button type="button" className="ghost danger-text" data-testid="trash-delete-picked" onClick={() => setConfirm("picked")}><Trash2 size={14} />{en ? `Delete ${picked.length} selected` : `Seçili ${picked.length} kaydı kalıcı sil`}</button>}
          {inTrash.length > 0 && <button type="button" className="ghost danger-text" data-testid="trash-empty" onClick={() => setConfirm("all")}><Trash2 size={14} />{en ? "Empty trash" : "Çöpü boşalt"}</button>}
        </div>
      )}
    </div>
  );
}

// v1.2.17: bookmarks have their own categories, auto-sort and title tidy — separate from password categories.
function BookmarkCatBar({ accountId, rows, chip, setChip }: { accountId: string; rows: OpenItem[]; chip: string; setChip: (c: string) => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const acc = v.accounts.find((a) => a.accountId === accountId);
  const own = useMemo(() => { const ids = new Set((acc?.items || []).map((it) => it.id)); return rows.filter((it) => ids.has(it.id)); }, [rows, acc]);
  const counts = useMemo(() => bmCounts(own), [own]);
  const autoN = useMemo(() => bmSuggestions(own).reduce((n, [, l]) => n + l.length, 0), [own]);
  const titleN = useMemo(() => own.filter((it) => bookmarkTitle(it.data.name, it.data.url)).length, [own]);
  const bmFix = useMemo(() => bmFixes(own), [own]);
  const bmFixN = bmFix.reduce((n, [, l]) => n + l.length, 0);
  const subs = useMemo(() => {
    if (chip === "__all" || chip === "__none") return [] as [string, number][];
    const p = bmParent(chip);
    const m = new Map<string, number>();
    for (const it of own) {
      const c = bmCatOf(it.data);
      if (c.startsWith(p + BM_SEP)) { const key = c.split(BM_SEP).slice(0, 2).join(BM_SEP); m.set(key, (m.get(key) || 0) + 1); }
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [own, chip]);
  const [modal, setModal] = useState<null | "auto" | "title" | "new" | "fix">(null);
  const [menu, setMenu] = useState<{ cat: string; x: number; y: number } | null>(null);
  const [rename, setRename] = useState<{ cat: string; name: string } | null>(null);
  async function renameCat(from: string, to: string) {
    const target = to.trim().replace(/\s*\/\s*/g, BM_SEP);
    const changes = own.filter((it) => inBmCat(it.data, from)).map((it) => ({ id: it.id, fields: { [BM_FIELD]: target ? target + bmCatOf(it.data).slice(from.length) : "-", [BM_BY]: "user" } }));
    const n = await v.bulkSetFields(accountId, changes);
    v.setToast({ text: target ? (en ? `${n} bookmarks moved to ${target}.` : `${n} yer imi «${target}» kategorisine taşındı.`) : (en ? `Category removed from ${n} bookmarks.` : `${n} yer iminin kategorisi kaldırıldı.`) });
    if (chip === from || chip.startsWith(from + BM_SEP)) setChip(target ? target : "__all");
  }
  if (!own.length) return null;
  return (
    <div className="cat-chipbar bm-chipbar" data-testid="bm-chipbar" role="tablist">
      <button type="button" role="tab" className={chip === "__all" ? "cat-chip on" : "cat-chip"} onClick={() => setChip("__all")}>{en ? "All" : "Tümü"}<span className="cat-chip-n">{own.length}</span></button>
      {counts.named.map(([name, n]) => (
        <button key={name} type="button" role="tab" data-testid="bm-chip" className={bmParent(chip) === name ? "cat-chip on" : "cat-chip"} onClick={() => setChip(name)}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ cat: name, x: e.clientX, y: e.clientY }); }} title={en ? "Right-click: rename / remove" : "Sağ tık: adını değiştir / kaldır"}>
          {name}<span className="cat-chip-n">{n}</span>
        </button>
      ))}
      {counts.none > 0 && <button type="button" role="tab" data-testid="bm-chip-none" className={chip === "__none" ? "cat-chip on" : "cat-chip"} onClick={() => setChip("__none")}>{en ? "Uncategorized" : "Kategorisiz"}<span className="cat-chip-n">{counts.none}</span></button>}
      {autoN > 0 && <button type="button" className="cat-chip auto" data-testid="bm-auto" onClick={() => setModal("auto")}><Sparkles size={14} />{en ? "Auto-sort" : "Otomatik ayır"}<span className="cat-chip-n">{autoN}</span></button>}
      {titleN > 0 && <button type="button" className="cat-chip auto" data-testid="bm-title" onClick={() => setModal("title")}><Type size={14} />{en ? `Tidy ${titleN} titles` : `${titleN} başlığı düzelt`}</button>}
      {bmFixN > 0 && <button type="button" className="cat-chip auto" data-testid="bm-fix" onClick={() => setModal("fix")}><Wand2 size={14} />{en ? "Fix wrong categories" : "Yanlış kategorileri düzelt"}<span className="cat-chip-n">{bmFixN}</span></button>}
      <button type="button" className="cat-chip add" data-testid="bm-cat-add" onClick={() => setModal("new")}><Plus size={14} />{en ? "Category" : "Kategori"}</button>
      {chip === "__none" && autoN > 0 && (
        <div className="cat-suggest cat-hint" data-testid="bm-hint">
          <Sparkles size={15} />
          <span>{en ? `${autoN} bookmarks have a category suggestion.` : `${autoN} yer imi için kategori önerisi var.`}</span>
          <button type="button" className="primary" onClick={() => setModal("auto")}>{en ? "Show" : "Önerileri gör"}</button>
        </div>
      )}
      {subs.length > 0 && (
        <div className="cat-subrow">
          <button type="button" className={chip === bmParent(chip) ? "cat-chip sub on" : "cat-chip sub"} onClick={() => setChip(bmParent(chip))}>{en ? "All in " : "Tümü · "}{bmParent(chip)}</button>
          {subs.map(([name, n]) => <button key={name} type="button" className={chip === name ? "cat-chip sub on" : "cat-chip sub"} onClick={() => setChip(name)}>{name.split(BM_SEP).pop()}<span className="cat-chip-n">{n}</span></button>)}
        </div>
      )}
      {menu && (
        <>
          <div className="row-menu-back" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="row-menu" style={{ left: Math.min(menu.x, window.innerWidth - 250), top: Math.min(menu.y, window.innerHeight - 140) }} role="menu" data-testid="bm-chip-menu">
            <div className="row-menu-title">{menu.cat}</div>
            <button type="button" role="menuitem" onClick={() => { setRename({ cat: menu.cat, name: menu.cat }); setMenu(null); }}><Pencil size={14} />{en ? "Rename…" : "Adını değiştir…"}</button>
            <button type="button" role="menuitem" className="danger" onClick={() => { const c = menu.cat; setMenu(null); void renameCat(c, ""); }}><Trash2 size={14} />{en ? "Remove category (bookmarks stay)" : "Kategoriyi kaldır (yer imleri kalır)"}</button>
          </div>
        </>
      )}
      {rename && (
        <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) setRename(null); }}>
          <div className="modal stack" style={{ maxWidth: 420, position: "relative" }}>
            <ModalCloseBtn onClose={() => { const r = rename; setRename(null); if (r.name.trim() && r.name.trim() !== r.cat) void renameCat(r.cat, r.name); }} testId="bm-rename-close" />
            <h2>{en ? "Rename category" : "Kategorinin adını değiştir"}</h2>
            <input autoFocus value={rename.name} onChange={(e) => setRename({ ...rename, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && rename.name.trim()) { const r = rename; setRename(null); void renameCat(r.cat, r.name); } }} />
            <div className="row">
              <button type="button" className="primary" disabled={!rename.name.trim()} onClick={() => { const r = rename; setRename(null); void renameCat(r.cat, r.name); }}>{en ? "Save" : "Kaydet"}</button>
              <button type="button" className="ghost" onClick={() => setRename(null)}>{v.t("action.cancel")}</button>
            </div>
          </div>
        </div>
      )}
      {modal === "title" && <TitleCleanModal accountId={accountId} only="bookmark" onClose={() => setModal(null)} />}
      {modal === "fix" && <CategoryFixModal groups={bmFix} onClose={() => setModal(null)} onApply={(plan, p) => v.bulkSetFields(accountId, plan.flatMap((g) => g.ids.map((id) => ({ id, fields: { [BM_FIELD]: g.name, [BM_BY]: "auto" } }))), p)} />}
      {modal === "auto" && <BookmarkAutoModal accountId={accountId} rows={own} onClose={() => setModal(null)} />}
      {modal === "new" && <BookmarkCatModal accountId={accountId} rows={own} cats={counts.named.map(([n]) => n)} onClose={() => setModal(null)} onDone={(c) => setChip(c)} />}
    </div>
  );
}

function BookmarkAutoModal({ accountId, rows, onClose }: { accountId: string; rows: OpenItem[]; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const plan = useMemo(() => bmSuggestions(rows), [rows]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const chosen = plan.reduce((n, [, l]) => n + l.filter((it) => !off.has(it.id)).length, 0);
  async function apply() {
    setBusy("0");
    const changes = plan.flatMap(([cat, l]) => l.filter((it) => !off.has(it.id)).map((it) => ({ id: it.id, fields: { [BM_FIELD]: cat, [BM_BY]: "auto" } })));
    const n = await v.bulkSetFields(accountId, changes, (d, t) => setBusy(`${d}/${t}`));
    setBusy("");
    v.setToast({ text: en ? `${n} bookmarks sorted.` : `${n} yer imi kategorilere ayrıldı.` });
    onClose();
  }
  return (
    <div className="modal-back" data-testid="bm-auto-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="bm-auto-close" />
        <div className="brand"><span className="badge-icon personal"><Sparkles size={18} /></span><h2>{en ? "Auto-sort bookmarks" : "Yer imlerini otomatik ayır"}</h2></div>
        <p className="muted">{en ? "Suggestions come from each address and title, worked out on this device only. Only bookmarks change; password categories stay as they are." : "Öneriler her yer iminin adresine ve başlığına bakılarak yalnızca bu cihazda çıkarıldı. Yalnızca yer imleri değişir; şifre kategorilerine dokunulmaz."}</p>
        <div className="auto-cat-list">
          {plan.map(([cat, list]) => {
            const on = list.filter((it) => !off.has(it.id)).length;
            return (
              <div key={cat} className="auto-cat-group" data-testid="bm-auto-group">
                <div className="auto-cat-head">
                  <input type="checkbox" checked={on === list.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < list.length; }} onChange={() => { const next = new Set(off); for (const it of list) { if (on === list.length) next.add(it.id); else next.delete(it.id); } setOff(next); }} />
                  <strong>{cat}</strong>
                  <span className="pill">{on}/{list.length}</span>
                  <button type="button" className="ghost small" onClick={() => setOpen(open === cat ? null : cat)}>{open === cat ? (en ? "Hide" : "Gizle") : (en ? "Show" : "Göster")}</button>
                </div>
                {open === cat && (
                  <div className="auto-cat-items">
                    {list.map((it) => (
                      <label key={it.id} className="auto-cat-item">
                        <input type="checkbox" checked={!off.has(it.id)} onChange={() => { const next = new Set(off); if (next.has(it.id)) next.delete(it.id); else next.add(it.id); setOff(next); }} />
                        <span>{it.data.name || it.data.url}</span>
                        <span className="muted small">{it.data.url}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="row">
          <button type="button" className="primary" data-testid="bm-auto-apply" disabled={!chosen || !!busy} onClick={() => void apply()}>
            {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Sparkles size={14} />{en ? `Apply to ${chosen}` : `${chosen} yer imine uygula`}</>}
          </button>
          <button type="button" className="ghost" disabled={!!busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

function BookmarkCatModal({ accountId, rows, cats, onClose, onDone }: { accountId: string; rows: OpenItem[]; cats: string[]; onClose: () => void; onDone: (cat: string) => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => {
    const t = q.trim().toLocaleLowerCase("tr");
    const ordered = [...rows].sort((a, b) => Number(Boolean(bmCatOf(a.data))) - Number(Boolean(bmCatOf(b.data))));
    return t ? ordered.filter((it) => `${it.data.name} ${it.data.url}`.toLocaleLowerCase("tr").includes(t)) : ordered;
  }, [rows, q]);
  async function apply() {
    const cat = name.trim().replace(/\s*\/\s*/g, BM_SEP);
    if (!cat || !sel.size) return;
    setBusy(true);
    const n = await v.bulkSetFields(accountId, [...sel].map((id) => ({ id, fields: { [BM_FIELD]: cat, [BM_BY]: "user" } })));
    setBusy(false);
    v.setToast({ text: en ? `${n} bookmarks put in ${cat}.` : `${n} yer imi «${cat}» kategorisine eklendi.` });
    onDone(bmParent(cat));
    onClose();
  }
  return (
    <div className="modal-back" data-testid="bm-cat-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="bm-cat-close" />
        <div className="brand"><span className="badge-icon personal"><Bookmark size={18} /></span><h2>{en ? "Bookmark category" : "Yer imi kategorisi"}</h2></div>
        <p className="muted">{en ? "Type a new or existing category (use / for a sub-category, e.g. Work / Banks), tick the bookmarks, apply." : "Yeni ya da var olan bir kategori yaz (alt kategori için / kullan, örn. İş / Bankalar), yer imlerini işaretle, uygula."}</p>
        <input list="bm-cat-list" data-testid="bm-cat-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={en ? "Category name" : "Kategori adı"} autoFocus />
        <datalist id="bm-cat-list">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={en ? "Filter bookmarks…" : "Yer imlerinde ara…"} />
        <div className="auto-cat-list">
          {list.slice(0, 300).map((it) => (
            <label key={it.id} className="auto-cat-item" data-testid="bm-cat-item">
              <input type="checkbox" checked={sel.has(it.id)} onChange={() => { const n = new Set(sel); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); setSel(n); }} />
              <span>{it.data.name || it.data.url}</span>
              <span className="muted small">{bmCatOf(it.data) || (en ? "uncategorized" : "kategorisiz")}</span>
            </label>
          ))}
        </div>
        <div className="row">
          <button type="button" className="primary" data-testid="bm-cat-apply" disabled={!name.trim() || !sel.size || busy} onClick={() => void apply()}>{busy ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}{en ? `Put ${sel.size} here` : `${sel.size} yer imini ekle`}</button>
          <button type="button" className="ghost" disabled={busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

/** Name of a record type, the same words as in the menu on the left. */
function sectionLabel(id: string, t: ReturnType<typeof useVault>["t"], en: boolean): string {
  if (id === "book") return en ? "Books" : "Kitaplar";
  if (id === "document") return t("nav.documents");
  const nav = VAULT_NAV.find((n) => n.id === id);
  return nav ? t(nav.key) : kindLabel(id, en);
}
function SectionIcon({ id }: { id: string }) {
  const Icon = id === "book" ? BookOpen : id === "document" ? FileCheck2 : VAULT_NAV.find((n) => n.id === id)?.icon || KeyRound;
  return <Icon size={16} />;
}

function VaultList() {
  const v = useVault();
  const baseItems = visibleItems(v);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [chip, setChip] = useState<string>("__all");
  const [bmChip, setBmChip] = useState<string>("__all");
  // v1.2.69: the open record type in Favoriler / Hızlı Erişim (null = the starred records).
  const [openSec, setOpenSec] = useState<string | null>(null);
  const bySections = v.view === "quick" && !v.query.trim();
  const sec = bySections ? openSec : null;
  const isBm = v.view === "bookmark" || sec === "bookmark";
  const en = v.settings.lang === "en";
  // v1.2.11: quick results under the search box (best matches of the selected profile; copy / open without leaving the box).
  const [qrOpen, setQrOpen] = useState(false);
  const [qrIndex, setQrIndex] = useState(0);
  const quickResults = useMemo(() => rankQuick(v.query, (v.active ? v.accounts.filter((a) => a.accountId === v.active) : v.accounts).filter((a) => !a.locked).flatMap((a) => a.items)), [v.query, v.accounts, v.active]);
  const allCats = useMemo(() => v.accounts.flatMap((a) => a.cats || []), [v.accounts]);
  useEffect(() => { setChip("__all"); setBmChip("__all"); setOpenSec(null); }, [v.view, v.active]);
  // v1.2.9: in Favoriler / Hızlı Erişim the category chips open the WHOLE category (not only starred ones) —
  // tap «Sosyal Medya» and every Sosyal Medya password of the selected profile is there.
  const wholePool = useMemo(() => {
    if (!bySections) return [] as OpenItem[];
    const scope = v.active ? v.accounts.filter((a) => a.accountId === v.active) : v.accounts;
    return scope.flatMap((a) => (a.locked ? [] : a.items)).filter((item) => !item.deletedAt);
  }, [bySections, v.active, v.accounts]);
  const sections = useMemo(() => typeSections(wholePool, (id) => sectionLabel(id, v.t, en), en ? "en" : "tr"), [wholePool, en]); // eslint-disable-line react-hooks/exhaustive-deps
  // v1.2.69: the chips never mix types: one section here, and only password-type records in «Tüm Kayıtlar».
  const catPool = useMemo(() => (bySections
    ? (sec ? wholePool.filter((item) => sectionOf(item) === sec) : [])
    : baseItems.filter((item) => !NO_PASSWORD_CATS.has(sectionOf(item)))), [bySections, sec, wholePool, baseItems]);
  const chips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of catPool) {
      const keys = chipKeysOf(item, allCats);
      for (const key of keys.length ? keys : [""]) counts.set(key, (counts.get(key) || 0) + 1);
    }
    // Show the user's own (unlocked) categories even while still empty, so a new one is visible at once.
    // v1.2.17: empty categories stay out of the chip row (they are still in the sidebar) — except the one just picked.
    for (const account of v.accounts) if (!account.locked && (!v.active || account.accountId === v.active)) for (const c of account.cats || []) if (c.name.trim() && c.name.trim() === chip && !counts.has(c.name.trim())) counts.set(c.name.trim(), 0);
    const named = [...counts.entries()].filter(([k, n]) => k && (n > 0 || k === chip)).sort((a, b) => a[0].localeCompare(b[0], "tr"));
    return { named, none: counts.get("") || 0 };
  }, [catPool, allCats, chip]);
  // v1.2.11: chips as a tree — main categories in the row; picking one shows its sub-categories below.
  const chipTree = useMemo(() => {
    const counts = new Map(chips.named);
    return catTree(chips.named.map(([name]) => name)).map(({ parent, children }) => {
      const ids = new Set<string>();
      for (const item of catPool) if (chipKeysOf(item, allCats).some((k) => inGroup(k, parent))) ids.add(item.id);
      return { parent, children, n: ids.size || counts.get(parent) || 0 };
    });
  }, [chips, catPool, allCats]);
  const subChips = useMemo(() => {
    if (chip === "__all" || chip === "__none") return [] as [string, number][];
    const group = chipTree.find((g) => g.parent === parentOf(chip));
    const counts = new Map(chips.named);
    return (group?.children || []).map((name) => [name, counts.get(name) || 0] as [string, number]);
  }, [chip, chipTree, chips]);
  const [catModal, setCatModal] = useState(false);
  // v1.2.17: right-click a category chip → edit (name, colour) / delete.
  const [chipMenu, setChipMenu] = useState<{ cat: Category; x: number; y: number } | null>(null);
  const [catEdit, setCatEdit] = useState<Category | null>(null);
  // v1.2.11: multi-select (bulk category) + on-device auto-categorize.
  const [pick, setPick] = useState<Set<string> | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  useEffect(() => { setPick(null); }, [v.view, v.active]);
  // v1.2.12: category chips only where categories make sense (all records, favorites, web accounts) — not on cards, banks, identities…
  const secHasCats = !bySections || (Boolean(sec) && !isBm && (!NO_PASSWORD_CATS.has(sec!) || catPool.some((it) => chipKeysOf(it, allCats).length > 0)));
  const showChips = (v.view === "all" || v.view === "quick" || v.view === "web" || v.view === "vault" || v.view === "app" || v.view === "passkey") && (catPool.length > 0 || allCats.length > 0) && secHasCats;
  const shownPool = sec ? catPool : baseItems;
  const items = isBm ? (bmChip === "__all" ? shownPool : shownPool.filter((it) => inBmCat(it.data, bmChip))) : chip === "__all" || !showChips ? shownPool : catPool.filter((item) => (chip === "__none" ? chipKeysOf(item, allCats).length === 0 : chipKeysOf(item, allCats).some((k) => inGroup(k, chip))));
  // v1.2.13: order — newest first by default, or by name (A-Z); remembered on this device.
  const [sortBy, setSortBy] = useState<"new" | "name">(() => {
    try { return window.localStorage.getItem("pm169.sort") === "name" ? "name" : "new"; } catch { return "new"; }
  });
  useEffect(() => { try { window.localStorage.setItem("pm169.sort", sortBy); } catch { /* storage unavailable */ } }, [sortBy]);
  const sortedItems = useMemo(() => {
    const time = (it: OpenItem) => Date.parse(it.createdAt || it.data.createdAt || it.updatedAt || "") || 0;
    const list = [...items];
    if (sortBy === "name") list.sort((a, b) => (a.data.name || a.data.url || "").localeCompare(b.data.name || b.data.url || "", "tr", { sensitivity: "base" }));
    else list.sort((a, b) => time(b) - time(a));
    return list;
  }, [items, sortBy]);
  const groups = useMemo(() => {
    const map = new Map<string, OpenItem[]>();
    for (const item of sortedItems) {
      const rawKey = isBm && item.data.kind === "bookmark" ? (bmCatOf(item.data) || (en ? "Uncategorized" : "Kategorisiz")) : isBook(item.data) ? "book" : item.data.fields.ekipCats || (item.data.kind === "bookmark" ? "" : item.data.fields.importedFolder) || (v.settings.groupByType ? (isExpiryReminderEntry(item.data) ? "expiry" : isWifiItem(item) ? "wifi" : item.data.kind) : hostOf(item.data.url) || item.data.kind);
      const key = kindLabel(rawKey, en);
      const list = map.get(key) || [];
      list.push(item);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [sortedItems, v.settings.groupByType, en, isBm]);
  // v1.2.13: speed — draw the first 80 rows, add more while scrolling (750 rows at once made opening and scrolling slow).
  const [rowMenu, setRowMenu] = useState<{ item: OpenItem; x: number; y: number } | null>(null);
  const anchorRef = useRef<string | null>(null);
  const allRows = useMemo(() => v.accounts.flatMap((a) => a.items), [v.accounts]);
  const [rowLimit, setRowLimit] = useState(80);
  useEffect(() => { setRowLimit(80); }, [v.view, v.query, v.active, sortBy, v.settings.groupByType, sec, chip, bmChip]);
  const shownGroups = useMemo(() => {
    let left = rowLimit;
    const out: [string, OpenItem[]][] = [];
    for (const [g, rows] of groups) {
      if (left <= 0) break;
      out.push([g, rows.slice(0, left)]);
      left -= rows.length;
    }
    return out;
  }, [groups, rowLimit]);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const hasMoreRows = sortedItems.length > rowLimit;
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hasMoreRows || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setRowLimit((n) => n + 160); }, { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMoreRows, rowLimit]);
  const active = v.accounts.find((account) => account.accountId === v.active && !account.locked) || v.accounts.find((account) => !account.locked);
  // v1.2.15: «Otomatik kategorile» only when it really has something to suggest (otherwise it is just clutter).
  const autoCount = useMemo(() => {
    if (!active) return 0;
    const cats = active.cats || [];
    const rows = active.items.filter((it) => !it.deletedAt && !NO_PASSWORD_CATS.has(sectionOf(it)) && (!sec || sectionOf(it) === sec) && chipKeysOf(it, cats).length === 0);
    return rows.length ? groupSuggestions(rows).groups.reduce((n, [, list]) => n + list.length, 0) : 0;
  }, [active, sec]);
  // v1.2.53: records the automatic tool put in a category their address does not fit (own categories never listed).
  const [fixOpen, setFixOpen] = useState(false);
  const fixGroups = useMemo(() => {
    if (!active || active.source === "ekip") return [] as [string, { row: OpenItem; from: string }[]][];
    const cats = active.cats || [];
    const rows = active.items.filter((it) => !it.deletedAt && !NO_PASSWORD_CATS.has(sectionOf(it)) && (!sec || sectionOf(it) === sec) && it.data.categoryId);
    return planCategoryFixes(rows, (it) => chipKeysOf(it, cats)[0] || "");
  }, [active, sec]);
  const fixCount = fixGroups.reduce((n, [, l]) => n + l.length, 0);
  // v1.2.15: «Sık kullandıkların» on Favoriler — records you open / copy most, even if not starred.
  const frequent = useMemo(() => (bySections && !sec && active ? topUsed(active.items.filter((it) => !it.deletedAt), 8) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bySections, sec, active, selectedId]);
  const selected = items.find((item) => item.id === selectedId) || frequent.find((item) => item.id === selectedId) || null;
  // v1.2.17: also in Web / Uygulama / Passkey sections, counting only that section's records.
  const titleView = sec || v.view;
  const titleKind = titleView === "web" || titleView === "app" || titleView === "passkey" ? titleView : undefined;
  const titleFixes = useMemo(() => (active && (v.view === "all" || titleKind) ? active.items.filter((it) => !it.deletedAt && (titleKind ? it.data.kind === titleKind : it.data.kind !== "bookmark") && cleanTitle(it.data.name, it.data.url)).length : 0), [active, v.view, titleKind]);
  const autoHint = chip === "__none" && autoCount > 0;
  const [titleOpen, setTitleOpen] = useState(false);
  const [wifiOpen, setWifiOpen] = useState(false);
  // Reading saved Wi-Fi passwords works only on Windows (netsh); hidden on a Mac.
  const canReadWifi = typeof window !== "undefined" && Boolean(window.desktopBridge?.readSavedWifi) && !/Macintosh|Mac OS X/i.test(navigator.userAgent || "");
  const dupCount = useMemo(() => (active && v.view === "all" ? findDuplicates(active.items).reduce((n, g) => n + g.length - 1, 0) : 0), [active, v.view]);
  useEffect(() => {
    if (selectedId && !items.some((item) => item.id === selectedId)) setSelectedId(null);
  }, [items, selectedId]);
  function handleAddClick() {
    if (!active) return;
    if (v.view === "expiry") {
      v.setExpiryEditor({ email: active.accountId, item: null });
      return;
    }
    v.setEditor({ email: active.accountId, item: null, draft: defaultDraftForView(v.view) });
  }
  const chipBar = showChips && (
      <div className="cat-chipbar" data-testid="cat-chipbar" role="tablist">
        <button type="button" role="tab" aria-selected={chip === "__all"} className={chip === "__all" ? "cat-chip on" : "cat-chip"} data-testid="cat-chip-all" onClick={() => setChip("__all")}>
          {en ? "All" : "Tümü"}<span className="cat-chip-n">{shownPool.length}</span>
        </button>
        {chipTree.map(({ parent, n }) => {
          const own = allCats.find((c) => c.name.trim() === parent);
          const on = chip !== "__all" && chip !== "__none" && parentOf(chip) === parent;
          return (
            <button key={parent} type="button" role="tab" aria-selected={on} className={on ? "cat-chip on" : "cat-chip"} data-testid="cat-chip" onClick={() => setChip(parent)}
              onContextMenu={(e) => { if (!own) return; e.preventDefault(); setChipMenu({ cat: own, x: e.clientX, y: e.clientY }); }}
              title={own ? (en ? "Right-click: edit" : "Sağ tık: düzenle") : undefined}>
              {own && <span className="cat-dot" style={{ background: categoryColorHex(own.color) }} />}
              {parent}<span className="cat-chip-n">{n}</span>
            </button>
          );
        })}
        {chips.none > 0 && (
          <button type="button" role="tab" aria-selected={chip === "__none"} className={chip === "__none" ? "cat-chip on" : "cat-chip"} data-testid="cat-chip-none" onClick={() => setChip("__none")}>
            {en ? "Uncategorized" : "Kategorisiz"}<span className="cat-chip-n">{chips.none}</span>
          </button>
        )}
        {active && chips.none > 0 && autoCount > 0 && (
          <button type="button" className="cat-chip auto icon-only" data-testid="cat-chip-auto" onClick={() => setAutoOpen(true)}
            title={en ? `Auto-categorize (${autoCount} suggestions)` : `Otomatik kategorile (${autoCount} öneri)`}
            aria-label={en ? `Auto-categorize, ${autoCount} suggestions` : `Otomatik kategorile, ${autoCount} öneri`}>
            {/* v1.2.56 (the owner): icon + count only; the words show on hover */}
            <Sparkles size={14} /><span className="cat-chip-n">{autoCount}</span>
          </button>
        )}
        {active && sec !== "book" && (
          <button type="button" className="cat-chip add" data-testid="cat-chip-add" onClick={() => setCatModal(true)}>
            <Plus size={14} />{en ? "Category" : "Kategori"}
          </button>
        )}
        {autoHint && (
          <div className="cat-suggest cat-hint" data-testid="cat-hint">
            <Sparkles size={15} />
            <span>{en ? `${autoCount} records have a category suggestion.` : `${autoCount} kayıt için kategori önerisi var.`}</span>
            <button type="button" className="primary" onClick={() => setAutoOpen(true)}>{en ? "Show" : "Önerileri gör"}</button>
          </div>
        )}
        {subChips.length > 0 && (
          <div className="cat-subrow" data-testid="cat-subrow">
            <button type="button" className={chip === parentOf(chip) ? "cat-chip sub on" : "cat-chip sub"} onClick={() => setChip(parentOf(chip))}>{en ? "All in " : "Tümü · "}{parentOf(chip)}</button>
            {subChips.map(([name, n]) => (
              <button key={name} type="button" className={chip === name ? "cat-chip sub on" : "cat-chip sub"} data-testid="cat-subchip" onClick={() => setChip(name)}>
                {leafOf(name)}<span className="cat-chip-n">{n}</span>
              </button>
            ))}
          </div>
        )}
        {dupCount > 0 && active && (
          <button type="button" className="cat-chip auto" data-testid="dup-chip" onClick={() => setDupOpen(true)}>
            <Copy size={14} />{en ? `${dupCount} duplicates` : `${dupCount} mükerrer`}
          </button>
        )}
        {titleFixes > 0 && active && (
          <button type="button" className="cat-chip auto" data-testid="title-chip" onClick={() => setTitleOpen(true)}>
            <Type size={14} />{en ? `Tidy ${titleFixes} titles` : `${titleFixes} başlığı sadeleştir`}
          </button>
        )}
        {titleOpen && active && <TitleCleanModal accountId={active.accountId} only={titleKind} onClose={() => setTitleOpen(false)} />}
        {dupOpen && active && <DuplicatesModal accountId={active.accountId} onClose={() => setDupOpen(false)} />}
        {autoOpen && active && <AutoCategorizeModal accountId={active.accountId} section={sec || undefined} onClose={() => setAutoOpen(false)} />}
        {active && fixCount > 0 && (
          <button type="button" className="cat-chip auto" data-testid="cat-chip-fix" onClick={() => setFixOpen(true)}>
            <Wand2 size={14} />{en ? "Fix wrong categories" : "Yanlış kategorileri düzelt"}<span className="cat-chip-n">{fixCount}</span>
          </button>
        )}
        {fixOpen && active && <CategoryFixModal groups={fixGroups} onClose={() => setFixOpen(false)} onApply={(plan, p) => v.bulkAssignCategories(active.accountId, plan, p, "auto")} />}
        {catModal && active && <CategoryModal accountId={active.accountId} existing={null} cats={active.cats || []} onClose={() => setCatModal(false)} />}
        {chipMenu && (() => {
          const owner = v.accounts.find((a) => (a.cats || []).some((c) => c.id === chipMenu.cat.id));
          return (
            <>
              <div className="row-menu-back" onClick={() => setChipMenu(null)} onContextMenu={(e) => { e.preventDefault(); setChipMenu(null); }} />
              <div className="row-menu" role="menu" data-testid="chip-menu" style={{ left: Math.min(chipMenu.x, window.innerWidth - 250), top: Math.min(chipMenu.y, window.innerHeight - 140) }}>
                <div className="row-menu-title">{chipMenu.cat.name}</div>
                <button type="button" role="menuitem" data-testid="chip-menu-edit" onClick={() => { setCatEdit(chipMenu.cat); setChipMenu(null); }}><Pencil size={15} />{en ? "Edit name & colour" : "Düzenle (ad, renk)"}</button>
                {owner && <button type="button" role="menuitem" className="danger" onClick={() => { const c = chipMenu.cat; setChipMenu(null); if (chip !== "__all" && parentOf(chip) === c.name) setChip("__all"); void v.deleteCategory(owner.accountId, c.id).then(() => v.setToast({ text: en ? "Category deleted" : "Kategori silindi" })); }}><Trash2 size={15} />{en ? "Delete category" : "Kategoriyi sil"}</button>}
              </div>
            </>
          );
        })()}
        {catEdit && (() => {
          const owner = v.accounts.find((a) => (a.cats || []).some((c) => c.id === catEdit.id));
          return owner ? <CategoryModal accountId={owner.accountId} existing={catEdit} cats={owner.cats || []} onClose={() => setCatEdit(null)} /> : null;
        })()}
      </div>
    );
  return (
    <div className={`workspace ${selected ? "show-detail" : ""}`}>
      <section className="listpane">
        <ScopeBar />
        <div className="toolbar">
          <div className="search-wrap">
            <label className="search">
              <Search />
              <input value={v.query} data-testid="search-input" onChange={(e) => { v.setQuery(e.target.value); setQrOpen(true); setQrIndex(0); }}
                onFocus={() => setQrOpen(true)} onBlur={() => window.setTimeout(() => setQrOpen(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { setQrOpen(false); return; }
                  if (!quickResults.length) return;
                  if (e.key === "ArrowDown") { e.preventDefault(); setQrIndex((i) => Math.min(i + 1, quickResults.length - 1)); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); setQrIndex((i) => Math.max(i - 1, 0)); }
                  else if (e.key === "Enter") { e.preventDefault(); setSelectedId(quickResults[qrIndex]?.id || null); setQrOpen(false); }
                }}
                placeholder={v.t("action.search")} />
            </label>
            {qrOpen && v.query.trim() && (
              <QuickResults items={quickResults} index={qrIndex} en={en} onPick={(id) => { setSelectedId(id); setQrOpen(false); }} />
            )}
          </div>
          {wifiOpen && active && <WifiImportModal accountId={active.accountId} onClose={() => setWifiOpen(false)} />}
          <button className="ghost sort-btn" data-testid="sort-btn" title={en ? "Change the order" : "Sıralamayı değiştir"} onClick={() => setSortBy(sortBy === "new" ? "name" : "new")}>
            {sortBy === "new" ? <><Clock3 size={15} />{en ? "Newest" : "En yeni"}</> : <><ArrowDownAZ size={15} />{en ? "A-Z" : "Ada göre"}</>}
          </button>
          <button className="iconbtn" title={v.settings.groupByType ? v.t("vault.groupType") : v.t("vault.groupDomain")} onClick={() => v.setSettings({ ...v.settings, groupByType: !v.settings.groupByType })}>
            <LayoutGrid />
          </button>
          {(items.length > 0 || pick) && <button className={pick ? "iconbtn on" : "iconbtn"} data-testid="pick-mode-btn" title={en ? "Select several" : "Birden çok seç"} onClick={() => setPick(pick ? null : new Set())}>
            <CheckSquare />
          </button>}
          {v.view !== "trash" && active && <ShotFill base={null} listen={!v.editor && !v.expiryEditor} testId="shot-add" className="ghost shot-btn shot-add" label={en ? "From screenshot" : "Görüntüden ekle"}
            onApply={(draft) => v.setEditor({ email: active.accountId, item: null, draft })} />}
          {v.view !== "trash" && <button className="primary" data-testid="add-item-btn" onClick={handleAddClick}>
            <Plus />{v.t("action.add")}
          </button>}
        </div>
        <EkipOfficeBanner />
        {v.view === "wifi" && canReadWifi && active && (
          <div className="cat-chipbar">
            <button type="button" className="cat-chip auto" data-testid="wifi-import-btn" title={en ? "Bring in the Wi-Fi networks saved on this computer" : "Bu bilgisayarda kayıtlı Wi-Fi ağlarını kasaya al"} onClick={() => setWifiOpen(true)}>
              <Wifi size={14} />{en ? "Bring in Wi-Fi saved on this PC" : "Bilgisayardaki Wi-Fi şifrelerini al"}
            </button>
          </div>
        )}
        {bySections && sections.length > 0 && (
          <div className="type-secs" data-testid="type-secs">
            {sections.map((s) => (
              <div key={s.id} className={openSec === s.id ? "type-sec on" : "type-sec"}>
                <button type="button" className="type-sec-head" data-testid={`type-sec-${s.id}`} aria-expanded={openSec === s.id}
                  onClick={() => { setOpenSec(openSec === s.id ? null : s.id); setChip("__all"); setBmChip("__all"); setPick(null); }}>
                  <SectionIcon id={s.id} /><span className="type-sec-name">{s.label}</span><span className="cat-chip-n">{s.n}</span><ChevronDown size={16} className="type-sec-arrow" />
                </button>
                {openSec === s.id && s.id === "bookmark" && active && <BookmarkCatBar accountId={active.accountId} rows={catPool} chip={bmChip} setChip={setBmChip} />}
                {openSec === s.id && chipBar}
              </div>
            ))}
          </div>
        )}
        {!bySections && chipBar}
        {v.view === "bookmark" && <BookmarkSyncBar active={active} bookmarks={items} />}
        {v.view === "bookmark" && active && <BookmarkCatBar accountId={active.accountId} rows={baseItems} chip={bmChip} setChip={setBmChip} />}
        {!items.length && bySections && !sec ? (
          <div className="empty" data-testid="quick-empty">
            <div className="stack" style={{ alignItems: "center", gap: 10, textAlign: "center", maxWidth: 360 }}>
              <Star size={40} strokeWidth={1.5} style={{ color: "#f5b301" }} />
              <strong>{en ? "Your favorites will appear here" : "Favorilerin burada görünecek"}</strong>
              <p className="muted" style={{ margin: 0 }}>
                {en
                  ? "Search any site above, or open All Records, and tap the star on a record to pin it here."
                  : "Yukarıdan bir site ara ya da Tüm Kayıtlar'ı aç; bir kaydın yanındaki yıldıza dokunarak buraya sabitle."}
              </p>
              <button type="button" className="primary empty-cta" data-testid="quick-empty-all" onClick={() => { v.setQuery(""); v.setView("all"); }}>
                <LayoutGrid size={16} />{en ? "View all records" : "Tüm kayıtları gör"}
              </button>
            </div>
          </div>
        ) : !items.length && (
          <div className="empty">
            <div>
              <Shield />
              <p>{v.view === "trash" ? (en ? "The trash is empty." : "Çöp kutusu boş.") : v.query.trim() ? (en ? "No record matches your search." : "Aramana uyan kayıt yok.") : v.t("vault.empty")}</p>
            </div>
          </div>
        )}
        {v.view === "trash" && active && <TrashBar accountId={active.accountId} picked={pick ? [...pick] : []} onDone={() => setPick(null)} />}
        {pick && active && v.view !== "trash" && <PickBar accountId={active.accountId} picked={pick} all={items.map((it) => it.id)} onPick={setPick} onDone={() => setPick(null)} />}
        {rowMenu && <RowMenu menu={rowMenu} picked={pick ? allRows.filter((it) => pick.has(it.id)) : undefined} onOpen={(id) => { setPick(null); setSelectedId(id); }} onClose={() => setRowMenu(null)} onBulkDone={() => setPick(null)} />}
        {frequent.length > 0 && (
          <div className="freq-strip" data-testid="freq-strip">
            <div className="group-title">{en ? "Used most" : "Sık kullandıkların"}</div>
            <div className="freq-row">
              {frequent.map((it) => (
                <button key={it.id} type="button" className={`freq-chip ${selectedId === it.id ? "on" : ""}`} data-testid="freq-chip" onClick={() => { noteUse(it.id); setSelectedId(it.id); }} title={it.data.name}>
                  <ItemGlyph item={it} /><span>{it.data.name || siteHost(it.data.url)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {shownGroups.map(([group, rows]) => (
          <section key={group}>
            <div className="group-title">{group}</div>
            <div className="stack">
              {rows.map((item) => {
                const login = primaryLogin(item.data);
                const secret = itemSecret(item);
                const cat = item.data.categoryId ? allCats.find((c) => c.id === item.data.categoryId) : null;
                const isBank = item.data.kind === "bank";
                const isCard = item.data.kind === "card";
                const isWifi = isWifiItem(item);
                const isExpiry = isExpiryReminderEntry(item.data);
                const expiryDate = item.data.fields.membership || item.expiresOn || item.data.logins[0]?.expiresOn || "";
                const subText = isExpiry
                  ? (item.data.fields.expiryCategory ? kindLabel("expiry", en) : kindLabel("expiry", en))
                  : isBank
                    ? (item.data.fields.iban || item.data.fields.bankName || kindLabel("bank", en))
                    : isBook(item.data)
                      ? (item.data.fields.bookAuthor || (en ? "Book" : "Kitap"))
                      : (login?.user || item.data.fields.ssid || item.data.url || kindLabel(item.data.kind, en));
                return (
                  <div key={item.id} className={`item ${selectedId === item.id ? "active" : ""} ${pick?.has(item.id) ? "picked" : ""}`} onClickCapture={() => { if (!pick) noteUse(item.id); }} onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }} onContextMenu={(e) => { e.preventDefault(); if (pick && pick.size && !pick.has(item.id)) { const next = new Set(pick); next.add(item.id); setPick(next); } setRowMenu({ item, x: e.clientX, y: e.clientY }); }} onClick={(e) => {
                    // v1.2.16: Ctrl+click adds one record, Shift+click selects a range — then right-click → delete them all.
                    if (e.shiftKey || e.ctrlKey || e.metaKey || pick) {
                      const next = new Set(pick || (selectedId && !pick ? [selectedId] : []));
                      if (e.shiftKey && anchorRef.current) {
                        const order = shownGroups.flatMap(([, list]) => list.map((it) => it.id));
                        const a = order.indexOf(anchorRef.current), b = order.indexOf(item.id);
                        if (a >= 0 && b >= 0) for (const id of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(id);
                        else next.add(item.id);
                      } else if (next.has(item.id)) next.delete(item.id);
                      else next.add(item.id);
                      anchorRef.current = item.id;
                      setPick(next);
                      return;
                    }
                    anchorRef.current = item.id;
                    if (isBook(item.data)) { openBook(v, item.id); return; }
                    setSelectedId(item.id);
                  }} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { if (isBook(item.data)) openBook(v, item.id); else setSelectedId(item.id); } }}>
                    {pick ? <span className="pick-box" data-testid="pick-box"><input type="checkbox" readOnly checked={pick.has(item.id)} /></span> : <ItemGlyph item={item} />}
                    <span className="item-meta">
                      <strong>{item.data.name}</strong>
                      <span className="subline">{subText}</span>
                      <ExpiryBadge date={isExpiry ? expiryDate : (item.expiresOn || item.data.fields.membership || (login?.neverExpires ? "" : login?.expiresOn) || "")} always={v.view === "expiry"} en={en} />
                      {siteHost(item.data.url) && siteHost(item.data.url) !== subText && (
                        <span className="site-host" data-testid="site-host" title={siteHref(item.data.url)}><Globe size={11} />{siteHost(item.data.url)}</span>
                      )}
                      <span className="badges">
                        <FavoriteMark on={item.data.favorite} />
                        <StrengthDot item={item} />
                        {isBank && (
                          <span className="pill currency-pill" data-testid="bank-currency-badge">
                            {currencyBadge(item.data.fields.currency, en)}
                          </span>
                        )}
                        {isExpiry && item.data.fields.expiryCategory && (
                          <span className="pill">
                            {(() => {
                              const ec = EXPIRY_CATEGORIES.find((c) => c.id === item.data.fields.expiryCategory);
                              return ec ? (en ? ec.en : ec.tr) : item.data.fields.expiryCategory;
                            })()}
                          </span>
                        )}
                        {item.data.logins[0]?.totp && <TotpBadge secret={item.data.logins[0].totp} />}
                        {(() => { const owner = v.accounts.find((account) => account.items.some((row) => row.id === item.id)); return owner ? <AccountTag account={owner} compact /> : <span className="pill">{(item.via || [])[0]}</span>; })()}
                      </span>
                      <RowMeta item={item} />
                    </span>
                    <span className="row item-quick-actions">
                      {siteHref(item.data.url) && (
                        <a className="iconbtn quick-copy-btn quick-open" data-testid="quick-open" href={siteHref(item.data.url)} target="_blank" rel="noopener noreferrer"
                          title={`${en ? "Open" : "Aç"}: ${siteHref(item.data.url)}`} aria-label={en ? "Open the site" : "Siteyi aç"} onClick={(e) => e.stopPropagation()}>
                          <ExternalLink size={14} />
                        </a>
                      )}
                      <QuickStarBtn item={item} owner={v.accounts.find((account) => account.items.some((row) => row.id === item.id))?.accountId || item.via[0]} />
                      {(item.data.kind === "web" || item.data.kind === "app" || item.data.kind === "passkey") && (
                        <>
                          {login?.user && (
                            <QuickCopyBtn
                              value={login.user}
                              icon={<User size={14} />}
                              title={en ? "Copy username" : "Kullanıcı adını kopyala"}
                              toastLabel={en ? "Username copied" : "Kullanıcı adı kopyalandı"}
                              testId="quick-copy-user"
                            />
                          )}
                          {secret && <QuickRevealBtn value={secret} en={en} />}
                          {secret && (
                            <QuickCopyBtn
                              value={secret}
                              icon={<KeyRound size={14} />}
                              title={en ? "Copy password" : "Şifreyi kopyala"}
                              toastLabel={en ? "Password copied" : "Şifre kopyalandı"}
                              testId="quick-copy-pass"
                            />
                          )}
                        </>
                      )}
                      {isBank && item.data.fields.iban && (
                        <QuickCopyBtn
                          value={item.data.fields.iban}
                          icon={<Copy size={14} />}
                          title={en ? "Copy IBAN" : "IBAN kopyala"}
                          toastLabel={en ? "IBAN copied" : "IBAN kopyalandı"}
                          testId="quick-copy-iban"
                        />
                      )}
                      {isCard && item.data.fields.cardNumber && (
                        <QuickCopyBtn
                          value={item.data.fields.cardNumber}
                          icon={<CreditCard size={14} />}
                          title={en ? "Copy card number" : "Kart numarasını kopyala"}
                          toastLabel={en ? "Card number copied" : "Kart numarası kopyalandı"}
                          testId="quick-copy-card"
                        />
                      )}
                      {isWifi && item.data.fields.password && (
                        <QuickCopyBtn
                          value={item.data.fields.password}
                          icon={<Wifi size={14} />}
                          title={en ? "Copy Wi-Fi password" : "Wi-Fi şifresini kopyala"}
                          toastLabel={en ? "Wi-Fi password copied" : "Wi-Fi şifresi kopyalandı"}
                          testId="quick-copy-wifi"
                        />
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        {hasMoreRows && (
          <div ref={moreRef} className="more-rows" data-testid="more-rows">
            <button type="button" className="ghost" onClick={() => setRowLimit((n) => n + 160)}>
              {en ? `Show more (${sortedItems.length - rowLimit})` : `Devamını göster (${sortedItems.length - rowLimit})`}
            </button>
          </div>
        )}
      </section>
      <section className="detailpane">
        {selected ? <ItemDetail item={selected} onBack={() => setSelectedId(null)} /> : (
          <div className="empty">
            <div>
              <KeyRound />
              <p>{v.t("detail.pick")}</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

// v1.2.8 — Ekip-style row details: «Görenler» + «Son güncelleyen» for office records, and one-click categories.
function personLabel(email: string, en: boolean) {
  const em = (email || "").toLowerCase();
  if (em === EKIP_ADMIN_EMAIL) return en ? "Admin" : "Yönetici";
  return em.split("@")[0] || em;
}
function initials(email: string) {
  const base = (email || "?").split("@")[0].replace(/[^a-zA-ZğüşıöçĞÜŞİÖÇ0-9]/g, " ").trim();
  const parts = base.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase();
}
const AVATAR_TONES = ["#10b981", "#06b6d4", "#f59e0b", "#14b8a6", "#f43f5e", "#84cc16", "#f97316", "#64748b"];
function avatarTone(email: string) {
  let h = 0;
  for (const ch of email) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

function RowMeta({ item }: { item: OpenItem }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const ownerAcc = v.accounts.find((account) => account.items.some((row) => row.id === item.id));
  const isEkip = ownerAcc?.source === "ekip";
  const viewers = isEkip ? item.acl.map((row) => row.email.toLowerCase()) : [];
  const lastBy = isEkip ? item.updatedBy || item.createdBy : "";
  if (!ownerAcc || ownerAcc.locked) return null;
  return (
    <span className="row-meta" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {isEkip && viewers.length > 0 && (
        <span className="viewers" data-testid="row-viewers" title={(en ? "Can see: " : "Görenler: ") + viewers.join(", ")}>
          <span className="muted">{en ? "Viewers" : "Görenler"}</span>
          {viewers.slice(0, 4).map((em) => (
            <span key={em} className="avatar-dot" style={{ background: avatarTone(em) }}>{initials(em)}</span>
          ))}
          {viewers.length > 4 && <span className="avatar-dot more">+{viewers.length - 4}</span>}
        </span>
      )}
      {isEkip && lastBy && (
        <span className="muted last-by" data-testid="row-last-by">{en ? "Last updated by" : "Son güncelleyen"}: {personLabel(lastBy, en)}</span>
      )}
      {/* v1.2.12: categories are for logins/notes; cards, bank accounts and identities have their own sections */}
      {!["card", "bank", "identity"].includes(item.data.kind) && !isExpiryReminderEntry(item.data) && !item.deletedAt && <RowCats item={item} ownerId={ownerAcc.accountId} isEkip={isEkip} cats={ownerAcc.cats || []} />}
    </span>
  );
}

/** The bookmark categories in use, A-Z. */
function bookmarkCatNames(items: OpenItem[]) {
  return [...new Set(items.filter((it) => !it.deletedAt && it.data.kind === "bookmark").map((it) => bmCatOf(it.data)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr"));
}
/** A bookmark category picked by hand; "" = left uncategorized on purpose. */
function withBmCat(data: EntryData, cat: string): EntryData {
  return { ...data, fields: { ...data.fields, [BM_FIELD]: cat || "-", [BM_BY]: "user" } };
}

function RowCats({ item, ownerId, isEkip, cats }: { item: OpenItem; ownerId: string; isEkip: boolean; cats: { id: string; name: string; color: string }[] }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const boxRef = useRef<HTMLSpanElement>(null);
  // v1.2.69: a bookmark shows and changes its own category, not a password one.
  const isBookmark = !isEkip && item.data.kind === "bookmark";
  const bmNames = useMemo(() => (isBookmark ? bookmarkCatNames(v.accounts.find((a) => a.accountId === ownerId)?.items || []) : []), [isBookmark, v.accounts, ownerId]);
  const current = isEkip
    ? String(item.data.fields.ekipCats || "").split(",").map((x) => x.trim()).filter(Boolean)
    : isBookmark ? [bmCatOf(item.data)].filter(Boolean)
    : (item.data.categoryId ? cats.filter((c) => c.id === item.data.categoryId).map((c) => c.name) : []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);

  async function apply(names: string[]) {
    setBusy(true);
    try {
      if (isEkip) {
        await setEkipItemCats(ownerId, item.id, names.slice(0, 8));
      } else if (isBookmark) {
        await v.saveItem(ownerId, withBmCat(item.data, names[0] || ""), item);
      } else {
        let list = cats;
        let target = names[0] ? list.find((c) => c.name.toLocaleLowerCase("tr") === names[0].toLocaleLowerCase("tr")) : null;
        if (names[0] && !target) {
          target = { id: crypto.randomUUID(), name: names[0], color: "emerald" };
          list = [...list, target];
          await v.saveCategories(ownerId, list);
        }
        await v.saveItem(ownerId, { ...item.data, categoryId: target?.id || null }, item);
      }
    } catch (error) {
      v.setToast({ tone: "error", text: errorText(v.settings.lang, error instanceof Error ? error.message : String(error)) });
    } finally {
      setBusy(false);
    }
  }

  function toggle(name: string) {
    const has = current.includes(name);
    if (isEkip) void apply(has ? current.filter((x) => x !== name) : [...current, name]);
    else { void apply(has ? [] : [name]); setOpen(false); }
  }

  function addNew() {
    const name = newName.replace(/\s+/g, " ").trim().slice(0, 30);
    if (!name) return;
    setNewName("");
    if (isEkip) void apply(current.includes(name) ? current : [...current, name]);
    else { void apply([name]); setOpen(false); }
  }

  const names = Array.from(new Set([...(isBookmark ? bmNames : cats.map((c) => c.name)), ...current]));
  // v1.2.17: no separate «Düzenle / + Kategori» tag any more (clutter; its click also reached the row) —
  // click the category pill itself to change it. Records without a category show nothing here.
  if (!current.length) return null;
  return (
    <span className="row-cats" ref={boxRef} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      {current.map((name) => {
        const own = cats.find((c) => c.name === name);
        return (
          <button key={name} type="button" className="pill cat-pill cat-pill-btn" data-testid="item-category-pill" disabled={busy} aria-expanded={open}
            title={en ? "Change category" : "Kategoriyi değiştir"} onClick={() => setOpen(!open)}>
            {busy ? <Loader2 className="spin" size={11} /> : <span className="cat-dot" style={{ background: own ? categoryColorHex(own.color) : "#14b8a6" }} />}{name}
          </button>
        );
      })}
      {open && (
        <span className="row-cat-pop" role="dialog" data-testid="row-cat-pop">
          {names.length === 0 && <span className="muted small">{en ? "No categories yet" : "Henüz kategori yok"}</span>}
          {names.map((name) => (
            <label key={name} className="row-cat-opt">
              <input type={isEkip ? "checkbox" : "radio"} checked={current.includes(name)} onChange={() => toggle(name)} />
              {name}
            </label>
          ))}
          <span className="row-cat-new">
            <input value={newName} placeholder={en ? "New category" : "Yeni kategori"} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNew(); } }} />
            <button type="button" className="primary" disabled={!newName.trim()} onClick={addNew}><Plus size={14} /></button>
          </span>
          {isEkip && <span className="muted small">{en ? "Up to 8 per record · only you see your categories" : "Kayıt başına en çok 8 · kategorilerini yalnız sen görürsün"}</span>}
        </span>
      )}
    </span>
  );
}

function QuickStarBtn({ item, owner }: { item: OpenItem; owner: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const on = Boolean(item.data.favorite || item.data.quickAccess);
  const label = on ? (en ? "Remove from Favorites / Quick Access" : "Favoriler / Hızlı Erişim'den çıkar") : (en ? "Add to Favorites / Quick Access" : "Favoriler / Hızlı Erişim'e ekle");
  return (
    <button
      type="button"
      className={`iconbtn quick-star-btn ${on ? "on" : ""}`}
      data-testid="quick-star-btn"
      data-starred={on ? "1" : "0"}
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={(event) => {
        event.stopPropagation();
        const next = !on;
        void v.saveItem(owner, { ...item.data, favorite: next, quickAccess: next }, item).then(() => {
          v.setToast({ text: next ? (en ? "Added to favorites" : "Favorilere eklendi") : (en ? "Removed from favorites" : "Favorilerden çıkarıldı") });
        }).catch(() => undefined);
      }}
    >
      <Star size={15} style={{ color: on ? "#f5b301" : undefined }} fill={on ? "#f5b301" : "none"} />
    </button>
  );
}

// v1.2.11: quick search results — name start > name word > address > username; at most 8.
function rankQuick(query: string, items: OpenItem[]) {
  const q = query.trim().toLocaleLowerCase("tr");
  if (!q) return [] as OpenItem[];
  const scored: [number, OpenItem][] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item.deletedAt || seen.has(item.id)) continue;
    const name = (item.data.name || "").toLocaleLowerCase("tr");
    const url = (item.data.url || "").toLocaleLowerCase("tr");
    const user = (primaryLogin(item.data)?.user || "").toLocaleLowerCase("tr");
    let score = 0;
    if (name.startsWith(q)) score = 100;
    else if (name.split(/[\s\-·|.]+/).some((w) => w.startsWith(q))) score = 80;
    else if (url.replace(/^https?:\/\/(www\.)?/, "").startsWith(q)) score = 70;
    else if (name.includes(q)) score = 60;
    else if (url.includes(q)) score = 40;
    else if (user.includes(q)) score = 30;
    if (!score) continue;
    if (item.data.favorite) score += 5;
    seen.add(item.id);
    scored.push([score, item]);
  }
  return scored.sort((a, b) => b[0] - a[0] || (a[1].data.name || "").localeCompare(b[1].data.name || "", "tr")).slice(0, 8).map(([, item]) => item);
}

function QuickResults({ items, index, en, onPick }: { items: OpenItem[]; index: number; en: boolean; onPick: (id: string) => void }) {
  if (!items.length) return <div className="quick-results" data-testid="quick-results"><div className="qr-empty">{en ? "No match" : "Eşleşen kayıt yok"}</div></div>;
  return (
    <div className="quick-results" data-testid="quick-results" onMouseDown={(e) => e.preventDefault()}>
      {items.map((item, i) => {
        const login = primaryLogin(item.data);
        const secret = itemSecret(item);
        const href = siteHref(item.data.url);
        return (
          <div key={item.id} className={`qr-row ${i === index ? "on" : ""}`} data-testid="quick-result" onClick={() => onPick(item.id)}>
            <ItemGlyph item={item} />
            <span className="qr-text"><strong>{item.data.name || item.data.url}</strong><small>{login?.user || item.data.url}</small></span>
            <span className="qr-actions">
              {href && <a className="iconbtn quick-copy-btn" href={href} target="_blank" rel="noopener noreferrer" title={en ? "Open the site" : "Siteyi aç"} onClick={(e) => e.stopPropagation()}><ExternalLink size={14} /></a>}
              {login?.user && <QuickCopyBtn value={login.user} icon={<User size={14} />} title={en ? "Copy username" : "Kullanıcı adını kopyala"} toastLabel={en ? "Username copied" : "Kullanıcı adı kopyalandı"} testId="qr-copy-user" />}
              {secret && <QuickCopyBtn value={secret} icon={<KeyRound size={14} />} title={en ? "Copy password" : "Şifreyi kopyala"} toastLabel={en ? "Password copied" : "Şifre kopyalandı"} testId="qr-copy-pass" />}
            </span>
          </div>
        );
      })}
      <div className="qr-hint">{en ? "↑↓ move · Enter open · Esc close" : "↑↓ gez · Enter aç · Esc kapat"}</div>
    </div>
  );
}

// v1.2.12: the site's base address shown under the title ("vatanbilgisayar.com").
/** v1.2.13: the name shown for an account — office vault is «Ekip Merkezi» (its e-mail can be the same as the personal one). */
// v1.2.18: the user can rename an account card («owner» → «Kişisel»). Display name only, kept on this device.
// v1.2.22: accountName / setAccountNick live in src/ui/accountScope.tsx (shared by every view).

function siteHost(raw?: string) {
  const href = siteHref(raw);
  if (!href) return "";
  try { return new URL(href).hostname.replace(/^www\d?\./, ""); } catch { return ""; }
}

// v1.2.11: one-click open of the saved login page (desktop: opens in the default browser).
function siteHref(raw?: string) {
  const u = String(raw || "").trim();
  if (!u || /\s/.test(u)) return "";
  if (/^https?:\/\//i.test(u)) return u;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(u)) return `https://${u}`;
  return "";
}

// v1.2.11: peek at the password in the row for 8 seconds, without opening the record.
function QuickRevealBtn({ value, en }: { value: string; en: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { if (!shown) return; const t = window.setTimeout(() => setShown(false), 8000); return () => window.clearTimeout(t); }, [shown]);
  return (
    <span className="quick-reveal">
      {shown && <code className="quick-reveal-text" data-testid="quick-reveal-text" onClick={(e) => e.stopPropagation()}>{value}</code>}
      <button type="button" className={`iconbtn quick-copy-btn ${shown ? "ok" : ""}`} data-testid="quick-reveal" title={shown ? (en ? "Hide" : "Gizle") : (en ? "Show password" : "Şifreyi göster")} aria-label={en ? "Show password" : "Şifreyi göster"}
        onClick={(e) => { e.stopPropagation(); setShown(!shown); }}>
        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </span>
  );
}

// v1.2.11: same site + same username more than once (typical after the Sticky import) → keep the newest, move the rest to the trash (restorable).
function dupKey(item: OpenItem) {
  const login = primaryLogin(item.data);
  let host = "";
  try { host = new URL(/^https?:\/\//i.test(item.data.url || "") ? item.data.url : `https://${item.data.url}`).hostname.replace(/^www\./, ""); } catch { host = ""; }
  if (!host || !login?.user) return "";
  return `${host}|${login.user.trim().toLowerCase()}`;
}
export function findDuplicates(items: OpenItem[]) {
  const map = new Map<string, OpenItem[]>();
  for (const item of items) { if (item.deletedAt || (item.data.kind !== "web" && item.data.kind !== "app")) continue; const k = dupKey(item); if (!k) continue; map.set(k, [...(map.get(k) || []), item]); }
  const time = (it: OpenItem) => Date.parse(it.data.modifiedAt || it.updatedAt || "") || 0;
  return [...map.values()].filter((list) => list.length > 1).map((list) => [...list].sort((a, b) => time(b) - time(a)));
}
// v1.2.12: «Philips ... - Vatan Bilgisayar» → «Vatan Bilgisayar». Preview, untick, apply.
// v1.2.13: Wi-Fi networks saved in Windows → vault. Open (hotspot / web login) and company (user-name) networks
// never reach this list; networks already in the vault start unticked.
function WifiImportModal({ accountId: chosenId, onClose }: { accountId: string; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  // v1.2.14: Wi-Fi always goes to a personal vault — never to the shared Ekip Merkezi office vault.
  const chosen = v.accounts.find((a) => a.accountId === chosenId);
  const personal = chosen && chosen.source !== "ekip" && !chosen.locked ? chosen : v.accounts.find((a) => a.source !== "ekip" && !a.locked);
  const accountId = personal?.accountId || chosenId;
  const acc = personal;
  const [cleanStep, setCleanStep] = useState<"" | "ask" | "busy">("");
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [nets, setNets] = useState<{ ssid: string; password: string; security: string }[]>([]);
  const [skippedOpen, setSkippedOpen] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState("");
  // v1.2.16: a network already in the vault with the same password is never added again; if Windows has a newer
  // password, the existing record is updated (no second record).
  const haveMap = useMemo(() => new Map((acc?.items || []).filter((it) => !it.deletedAt && isWifiItem(it)).map((it) => [(it.data.fields.ssid || it.data.name || "").trim().toLowerCase(), it] as const)), [acc]);
  const have = useMemo(() => new Set(haveMap.keys()), [haveMap]);
  const statusOf = (n: { ssid: string; password: string }): "new" | "same" | "changed" => {
    const it = haveMap.get(n.ssid.trim().toLowerCase());
    if (!it) return "new";
    return (it.data.fields.password || entryPassword(it.data) || "") === n.password ? "same" : "changed";
  };
  useEffect(() => {
    let alive = true;
    void (async () => {
      const res = await window.desktopBridge?.readSavedWifi?.().catch(() => null);
      if (!alive) return;
      if (!res || !res.ok) { setState("error"); return; }
      setNets(res.networks);
      setSkippedOpen(res.skipped.length);
      setPicked(new Set(res.networks.filter((n) => statusOf(n) !== "same").map((n) => n.ssid)));
      setState("ready");
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // v1.2.14: records that an earlier version put into Ekip Merkezi as plain web passwords while importing Wi-Fi.
  // Strict match so nothing else is touched: Ekip vault, added by me in the last 7 days, no web address, the name is a
  // network saved in Windows and the password is that network's password (or empty).
  const wrong = useMemo(() => {
    if (!nets.length) return [] as { item: OpenItem; accountId: string }[];
    const bySsid = new Map(nets.map((n) => [n.ssid.trim(), n.password]));
    // v1.2.16: no «added by me in the last 7 days» limit any more (the author is stored differently in Ekip Merkezi,
    // so real misplaced records were missed). Still strict: name = a network saved on this PC, no web address,
    // and the password is empty or the same as that network's.
    return v.accounts.filter((a) => a.source === "ekip" && !a.locked).flatMap((a) => a.items
      .filter((it) => !it.deletedAt && !it.data.url.trim())
      .filter((it) => { const pw = bySsid.get(it.data.name.trim()); if (pw === undefined) return false; const cur = entryPassword(it.data) || it.data.fields.password || ""; return !cur || cur === pw; })
      .map((item) => ({ item, accountId: a.accountId })));
  }, [nets, v.accounts]);
  async function removeWrong() {
    setCleanStep("busy");
    let done = 0;
    for (const w of wrong) {
      try { await v.trashItem(w.item); done += 1; } catch { /* keep going */ }
    }
    setCleanStep("");
    v.setToast({ text: en ? `${done} misplaced Wi-Fi record(s) removed from Ekip Merkezi.` : `Ekip Merkezi'ne yanlışlıkla eklenen ${done} Wi-Fi kaydı silindi.` });
  }
  const shown = nets.filter((n) => !filter.trim() || n.ssid.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (ssid: string) => { const n = new Set(picked); if (n.has(ssid)) n.delete(ssid); else n.add(ssid); setPicked(n); };
  async function apply() {
    const chosenAll = nets.filter((n) => picked.has(n.ssid) && statusOf(n) !== "same");
    if (!chosenAll.length) return;
    const changed = chosenAll.filter((n) => statusOf(n) === "changed");
    const chosen = chosenAll.filter((n) => statusOf(n) === "new");
    setBusy(`0/${chosenAll.length}`);
    let updated = 0;
    for (const n of changed) {
      const it = haveMap.get(n.ssid.trim().toLowerCase());
      if (!it) continue;
      try {
        await v.saveItem(accountId, { ...it.data, fields: { ...it.data.fields, password: n.password, security: n.security || it.data.fields.security } }, it);
        updated += 1;
      } catch { /* keep going */ }
      setBusy(`${updated}/${chosenAll.length}`);
    }
    const entries = chosen.map((n) => {
      const e = emptyEntry("memo");
      e.template = "wifi";
      e.name = n.ssid;
      e.fields = { ...e.fields, ssid: n.ssid, password: n.password, security: n.security };
      return e;
    });
    const res = entries.length ? await v.importEntries(accountId, entries, (d, t) => setBusy(`${updated + d}/${chosenAll.length}`)) : { saved: 0 };
    setBusy("");
    const parts = [res.saved ? (en ? `${res.saved} added` : `${res.saved} ağ eklendi`) : "", updated ? (en ? `${updated} password(s) updated` : `${updated} ağın şifresi güncellendi`) : ""].filter(Boolean);
    v.setToast({ text: parts.join(" · ") + "." });
    onClose();
  }
  return (
    <div className="modal-back" data-testid="wifi-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="wifi-close" />
        <div className="brand"><span className="badge-icon personal"><Wifi size={18} /></span><h2>{en ? "Wi-Fi from this computer" : "Bilgisayardaki Wi-Fi ağları"}</h2></div>
        <p className="muted">{en
          ? "These are the networks Windows remembers, with their passwords. Open networks (airports, cafés, hotels with a web login page) and company networks that ask for a user name are left out. Ticked ones are saved encrypted in your vault; nothing is sent anywhere."
          : "Windows'un hatırladığı ağlar ve şifreleri. Havaalanı, kafe, otel gibi şifresiz (web sayfasından girilen) ağlar ve kullanıcı adı isteyen şirket ağları listeye alınmadı. İşaretlediklerin kasana şifreli olarak kaydedilir; hiçbir yere gönderilmez."}</p>
        {state === "loading" && <p className="muted"><Loader2 className="spin" size={14} /> {en ? "Reading saved networks…" : "Kayıtlı ağlar okunuyor…"}</p>}
        {state === "error" && <div className="lock-bio-msg error" role="alert">{en ? "Saved networks could not be read on this computer." : "Bu bilgisayardaki kayıtlı ağlar okunamadı."}</div>}
        {state === "ready" && wrong.length > 0 && (
          <div className="wifi-clean" data-testid="wifi-clean">
            <strong>{en ? `${wrong.length} Wi-Fi records went into Ekip Merkezi by mistake` : `Ekip Merkezi'ne yanlışlıkla eklenmiş ${wrong.length} Wi-Fi kaydı var`}</strong>
            <span className="muted">{en
              ? "They were saved as web passwords. Removing them deletes them for good (Ekip Merkezi has no trash); the networks stay in Windows, so you can add them again below. Older records are not touched."
              : "Web şifresi olarak kaydedilmişler. Kaldırınca kalıcı olarak silinir (Ekip Merkezi'nde çöp kutusu yok); ağlar Windows'ta durduğu için aşağıdan yeniden ekleyebilirsin. Önceki kayıtlarına dokunulmaz."}</span>
            <div className="wifi-clean-names">{wrong.slice(0, 40).map((w) => <span key={w.item.id} className="pill">{w.item.data.name}</span>)}{wrong.length > 40 && <span className="pill">+{wrong.length - 40}</span>}</div>
            {cleanStep === "ask" ? (
              <div className="row">
                <button type="button" className="danger" data-testid="wifi-clean-confirm" onClick={() => void removeWrong()}><Trash2 size={14} />{en ? `Yes, delete these ${wrong.length}` : `Evet, bu ${wrong.length} kaydı sil`}</button>
                <button type="button" className="ghost" onClick={() => setCleanStep("")}>{v.t("action.cancel")}</button>
              </div>
            ) : (
              <button type="button" className="ghost" data-testid="wifi-clean-btn" disabled={cleanStep === "busy"} onClick={() => setCleanStep("ask")}>
                {cleanStep === "busy" ? <><Loader2 className="spin" size={14} />{en ? "Deleting…" : "Siliniyor…"}</> : <><Trash2 size={14} />{en ? "Remove them" : "Bunları kaldır"}</>}
              </button>
            )}
          </div>
        )}
        {state === "ready" && personal && (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>{en ? `Will be added to: ${accountName(personal)}` : `Eklenecek kasa: ${accountName(personal)} (kişisel)`}</p>
        )}
        {state === "ready" && (
          <>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <input className="input" style={{ flex: "1 1 200px" }} placeholder={en ? "Filter networks" : "Ağ ara"} value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="wifi-filter" />
              <button type="button" className="ghost" onClick={() => setPicked(new Set([...picked, ...shown.filter((n) => statusOf(n) !== "same").map((n) => n.ssid)]))}>{en ? "Tick all new / changed" : "Yeni ve değişenlerin hepsi"}</button>
              <button type="button" className="ghost" onClick={() => { const n = new Set(picked); shown.forEach((x) => n.delete(x.ssid)); setPicked(n); }}>{en ? "Untick" : "Hiçbiri"}</button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>{en
              ? `${nets.length} networks with a password${skippedOpen ? ` · ${skippedOpen} open / company networks left out` : ""}`
              : `Şifreli ${nets.length} ağ${skippedOpen ? ` · ${skippedOpen} şifresiz / şirket ağı alınmadı` : ""}`}</p>
            <div className="auto-cat-list">
              {shown.map((n) => {
                const st = statusOf(n);
                return (
                  <label key={n.ssid} className={`title-row wifi-row ${st === "same" ? "is-same" : ""}`} data-testid="wifi-row">
                    <input type="checkbox" checked={st !== "same" && picked.has(n.ssid)} disabled={st === "same"} onChange={() => toggle(n.ssid)} />
                    <Wifi size={15} className="muted" />
                    <span className="title-old" title={n.ssid}>{n.ssid}</span>
                    <span className="pill">{n.security}</span>
                    {(() => { const it = haveMap.get(n.ssid.trim().toLowerCase()); const d = it ? Date.parse(it.createdAt || it.updatedAt || "") : NaN; return it && Number.isFinite(d) ? <span className="pill" data-testid="wifi-saved-at" title={en ? "Date it was saved to the vault" : "Kasaya kaydedildiği tarih"}>{en ? "Saved" : "Kasada"} · {new Date(d).toLocaleDateString(en ? "en-GB" : "tr-TR")}</span> : st === "same" ? <span className="pill">{en ? "Already in vault" : "Zaten kasada"}</span> : null; })()}
                    {st === "changed" && <span className="pill warn" data-testid="wifi-changed">{en ? "Password changed — will update" : "Şifresi değişmiş — güncellenecek"}</span>}
                  </label>
                );
              })}
              {!shown.length && <p className="muted">{en ? "No network matches." : "Aramana uyan ağ yok."}</p>}
            </div>
          </>
        )}
        <div className="row">
          <button type="button" className="primary" data-testid="wifi-apply" disabled={state !== "ready" || !nets.some((n) => picked.has(n.ssid) && statusOf(n) !== "same") || !!busy} onClick={() => void apply()}>
            {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Check size={14} />{(() => { const sel = nets.filter((n) => picked.has(n.ssid)); const nNew = sel.filter((n) => statusOf(n) === "new").length; const nUp = sel.filter((n) => statusOf(n) === "changed").length; return [nNew ? (en ? `Add ${nNew}` : `${nNew} ağı ekle`) : "", nUp ? (en ? `update ${nUp}` : `${nUp} şifreyi güncelle`) : ""].filter(Boolean).join(" · ") || (en ? "Nothing to add" : "Eklenecek yok"); })()}</>}
          </button>
          <button type="button" className="ghost" disabled={!!busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

function TitleCleanModal({ accountId, onClose, only }: { accountId: string; onClose: () => void; only?: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const acc = v.accounts.find((a) => a.accountId === accountId);
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  // v1.2.17: bookmarks are tidied from their own section; passwords never mix with them.
  const rows = useMemo(() => (acc?.items || []).filter((it) => !it.deletedAt && (only ? it.data.kind === only : it.data.kind !== "bookmark")).map((it) => ({ it, next: (only === "bookmark" ? bookmarkTitle(it.data.name, it.data.url) : cleanTitle(it.data.name, it.data.url)) || "" })).filter((r) => r.next), [acc, only]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const chosen = rows.filter((r) => !off.has(r.it.id));
  async function apply() {
    setBusy("0");
    const done = await v.bulkRename(accountId, chosen.map((r) => ({ id: r.it.id, name: edits[r.it.id] ?? r.next })), (d, t) => setBusy(`${d}/${t}`));
    setBusy("");
    v.setToast({ text: en ? `${done} titles tidied.` : `${done} kaydın başlığı sadeleştirildi.` });
    onClose();
  }
  return (
    <div className="modal-back" data-testid="title-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="title-close" />
        <div className="brand"><span className="badge-icon personal"><Type size={18} /></span><h2>{en ? "Tidy titles" : "Başlıkları sadeleştir"}</h2></div>
        <p className="muted">{en
          ? only === "bookmark" ? "The site's name comes first and long page titles are shortened. Edit or untick any, then apply. Addresses do not change." : "Titles come from the page that was open when the password was saved. The site's own name is suggested instead; edit or untick any, then apply. Addresses do not change."
          : only === "bookmark" ? "Sitenin adı başa alınır, uzun sayfa başlıkları kısaltılır. İstediğini düzelt ya da işaretini kaldır, sonra uygula. Adresler değişmez." : "Başlıklar, şifre kaydedilirken açık olan sayfadan gelmiş. Yerine sitenin kendi adı öneriliyor; istediğini düzelt ya da işaretini kaldır, sonra uygula. Adresler değişmez."}</p>
        <div className="auto-cat-list">
          {rows.map(({ it, next }) => (
            <label key={it.id} className="title-row" data-testid="title-row">
              <input type="checkbox" checked={!off.has(it.id)} onChange={() => { const n = new Set(off); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); setOff(n); }} />
              <span className="title-old" title={it.data.name}>{it.data.name}</span>
              <ChevronRight size={14} className="muted" />
              <input className="title-new" value={edits[it.id] ?? next} onChange={(e) => setEdits({ ...edits, [it.id]: e.target.value })} onClick={(e) => e.stopPropagation()} />
            </label>
          ))}
        </div>
        <div className="row">
          <button type="button" className="primary" data-testid="title-apply" disabled={!chosen.length || !!busy} onClick={() => void apply()}>
            {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Check size={14} />{en ? `Apply to ${chosen.length}` : `${chosen.length} kayda uygula`}</>}
          </button>
          <button type="button" className="ghost" disabled={!!busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

function DuplicatesModal({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const acc = v.accounts.find((a) => a.accountId === accountId);
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const groups = useMemo(() => findDuplicates(acc?.items || []), [acc]);
  const [busy, setBusy] = useState("");
  const extra = groups.reduce((n, g) => n + g.length - 1, 0);
  async function apply() {
    let done = 0;
    for (const g of groups) for (const it of g.slice(1)) { done += 1; setBusy(`${done}/${extra}`); try { await v.trashItem(it); } catch { /* skip */ } }
    setBusy("");
    v.setToast({ text: en ? `${done} duplicates moved to the trash.` : `${done} mükerrer kayıt çöp kutusuna taşındı (geri alınabilir).` });
    onClose();
  }
  return (
    <div className="modal-back" data-testid="dup-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal stack auto-cat" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="dup-close" />
        <div className="brand"><span className="badge-icon personal"><Copy size={18} /></span><h2>{en ? "Duplicate records" : "Mükerrer kayıtlar"}</h2></div>
        <p className="muted">{en
          ? `${groups.length} sites have the same username saved more than once. The most recently changed one is kept; ${extra} older copies go to the trash, where you can restore them.`
          : `${groups.length} sitede aynı kullanıcı adı birden çok kez kayıtlı. En son değiştirilen kalır; ${extra} eski kopya çöp kutusuna gider, oradan geri alınabilir.`}</p>
        <div className="auto-cat-list">
          {groups.map((g) => (
            <div key={g[0].id} className="auto-cat-group">
              <div className="auto-cat-head"><strong>{g[0].data.name || g[0].data.url}</strong><span className="pill">{g.length}×</span></div>
              <div className="muted small">{primaryLogin(g[0].data)?.user} · {g[0].data.url}</div>
            </div>
          ))}
        </div>
        <div className="row">
          <button type="button" className="primary" data-testid="dup-apply" disabled={!extra || !!busy} onClick={() => void apply()}>
            {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Trash2 size={14} />{en ? `Clean up ${extra}` : `${extra} kopyayı temizle`}</>}
          </button>
          <button type="button" className="ghost" disabled={!!busy} onClick={close}>{v.t("action.cancel")}</button>
        </div>
      </div>
    </div>
  );
}

function QuickCopyBtn({
  value,
  icon,
  title,
  toastLabel,
  testId,
}: {
  value: string;
  icon: ReactNode;
  title: string;
  toastLabel: string;
  testId: string;
}) {
  const v = useVault();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`iconbtn quick-copy-btn ${done ? "ok" : ""}`}
      data-testid={testId}
      title={done ? v.t("ui.copied") : title}
      aria-label={title}
      onClick={(event) => {
        event.stopPropagation();
        void v.copySecret(value, toastLabel).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check size={14} /> : icon}
    </button>
  );
}

function CopyBtn({ value }: { value: string }) {
  const v = useVault();
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <button
      className={`iconbtn ${done ? "ok" : ""}`}
      title={done ? v.t("ui.copied") : v.t("action.copy")}
      onClick={() => {
        void v.copySecret(value).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? <Check /> : <Copy />}
    </button>
  );
}

// v1.2.15: guest Wi-Fi — the phone camera reads this code and joins the network; nobody has to spell the password.

function WifiQrModal({ item, onClose }: { item: OpenItem; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  const ssid = item.data.fields.ssid || item.data.name;
  const password = item.data.fields.password || itemSecret(item);
  const [img, setImg] = useState("");
  const [show, setShow] = useState(false);
  useEffect(() => {
    let alive = true;
    void import("qrcode").then((QR) => QR.toDataURL(wifiQrText(ssid, password, item.data.fields.security || ""), { margin: 1, width: 360, errorCorrectionLevel: "M", color: { dark: "#0b0d10", light: "#ffffff" } }))
      .then((url) => { if (alive) setImg(url); }).catch(() => undefined);
    return () => { alive = false; };
  }, [ssid, password, item.data.fields.security]);
  return (
    <div className="modal-back" data-testid="wifi-qr-modal" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal stack wifi-qr" style={{ position: "relative" }}>
        <ModalCloseBtn onClose={close} testId="wifi-qr-close" />
        <div className="brand"><span className="badge-icon personal"><Wifi size={18} /></span><h2>{en ? "Guest Wi-Fi" : "Misafir Wi-Fi"}</h2></div>
        <p className="muted">{en ? "Your guest opens the phone camera and points it at this code; the phone joins the network by itself." : "Misafirin telefonunun kamerasını bu koda tutsun; telefon ağa kendiliğinden bağlanır. Şifreyi söylemene gerek kalmaz."}</p>
        <div className="wifi-qr-box">{img ? <img src={img} alt={en ? "Wi-Fi QR code" : "Wi-Fi karekodu"} data-testid="wifi-qr-img" /> : <Loader2 className="spin" />}</div>
        <div className="wifi-qr-name"><strong>{ssid}</strong>
          <span className="muted mono">{show ? password : "••••••••"} <button type="button" className="iconbtn" onClick={() => setShow((x) => !x)} title={show ? v.t("ui.hide") : v.t("ui.reveal")}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</button></span>
        </div>
      </div>
    </div>
  );
}

function ItemDetail({ item, onBack }: { item: OpenItem; onBack: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [reveal, setReveal] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [revealedHist, setRevealedHist] = useState<Record<number, boolean>>({});
  const secret = itemSecret(item);
  const login = primaryLogin(item.data);
  const owner = ownerOf(v, item);
  const account = v.accounts.find((row) => row.accountId === owner);
  async function toggleFavorite() {
    // v1.2.5: keep detail star consistent with the row star (favorites view shows favorite || quickAccess).
    const next = !(item.data.favorite || item.data.quickAccess);
    await v.saveItem(owner, { ...item.data, favorite: next, quickAccess: next }, item);
  }
  return (
    <div>
      <button className="ghost mobile-back" onClick={onBack}><ArrowLeft />{v.t("detail.back")}</button>
      <div className="detail-head">
        <ItemGlyph item={item} />
        <div>
          <h2>{item.data.name}</h2>
          <div className="row">
            {account && <span className={`pill ${accountTone(account)}`}>{accountName(account)}</span>}
            <span className="pill">{isExpiryReminderEntry(item.data) ? kindLabel("expiry", en) : isWifiItem(item) ? v.t("nav.wifi") : kindLabel(item.data.kind, en)}</span>
            {item.data.kind === "bank" && <span className="pill currency-pill">{currencyBadge(item.data.fields.currency, en)}</span>}
            <FavoriteMark on={item.data.favorite} />
            <StrengthDot item={item} />
          </div>
        </div>
        <div className="detail-actions">
          <button className="iconbtn" title={v.t("item.favorite")} onClick={() => void toggleFavorite()}><Star className={item.data.favorite || item.data.quickAccess ? "star" : ""} fill={item.data.favorite || item.data.quickAccess ? "currentColor" : "none"} /></button>
          {isWifiItem(item) && (item.data.fields.ssid || item.data.name) && (
            <button className="iconbtn wifi-qr-btn" data-testid="wifi-qr-btn" title={en ? "QR code for guests" : "Misafir için karekod"} onClick={() => setQrOpen(true)}><QrCode /></button>
          )}
          {qrOpen && <WifiQrModal item={item} onClose={() => setQrOpen(false)} />}
          <button className="iconbtn" title={en ? "Expiring Share Link" : "Süreli Paylaş"} onClick={() => setShareOpen(true)}><Share2 /></button>
          <button
            className="iconbtn"
            title={v.t("action.edit")}
            onClick={() => {
              if (isExpiryReminderEntry(item.data)) {
                v.setExpiryEditor({ email: owner, item });
              } else {
                v.setEditor({ email: owner, item, draft: item.data });
              }
            }}
          >
            <Pencil />
          </button>
          {v.view === "trash" ? (
            <button className="iconbtn" title={v.t("action.restore")} onClick={() => void v.restoreItem(item)}><History /></button>
          ) : (
            <button className="iconbtn" title={v.t("action.delete")} onClick={() => void v.trashItem(item)}><Trash2 /></button>
          )}
        </div>
      </div>
      {login?.user && (
        <div className="field-row">
          <span className="field-ico"><User /></span>
          <div><div className="label">{v.t("item.login")}</div><div className="value">{login.user}</div></div>
          <CopyBtn value={login.user} />
        </div>
      )}
      {secret && (
        <div className="field-row">
          <span className="field-ico"><Lock /></span>
          <div><div className="label">{v.t("item.password")}</div><div className={`value ${reveal ? "" : "secret"}`}>{reveal ? secret : "••••••••••••"}</div></div>
          <div className="row">
            <button className="iconbtn" title={reveal ? v.t("ui.hide") : v.t("ui.reveal")} onClick={() => setReveal((on) => !on)}>{reveal ? <EyeOff /> : <Eye />}</button>
            <CopyBtn value={secret} />
          </div>
        </div>
      )}
      {item.data.url && (
        <div className="field-row">
          <span className="field-ico"><Globe /></span>
          <div><div className="label">{v.t("item.url")}</div><div className="value url-short" title={item.data.url} data-testid="detail-url">{shortUrl(item.data.url)}</div></div>
          <div className="row">
            <CopyBtn value={item.data.url} />
            {safeHttpUrl(item.data.url) && <a className="iconbtn" href={item.data.url} target="_blank" rel="noreferrer" title={v.t("action.launch")}><ExternalLink /></a>}
          </div>
        </div>
      )}
      {login?.totp && <TotpDetail secret={login.totp} />}
      {!isExpiryReminderEntry(item.data) && !item.deletedAt && <DetailExpiry item={item} owner={owner} />}
      {Object.entries(item.data.fields || {}).filter(([key, value]) => value && value !== secret && !FIELD_HIDDEN.has(key)).map(([key, value]) => (
        <div key={key} className="field-row">
          <span className="field-ico"><NotebookPen /></span>
          <div><div className="label">{fieldLabel(key, en, item.data.kind)}</div><div className="value">{key.toLowerCase().includes("pass") || key === "cvv" || key === "cardPin" || key === "licenseKey" ? (reveal ? value : "••••••••") : value}</div></div>
          <CopyBtn value={value} />
        </div>
      ))}
      <CustomFieldsDetail item={item} />
      {item.data.note && (
        <div className="field-row">
          <span className="field-ico"><ScrollText /></span>
          <div><div className="label">{v.t("item.comment")}</div><div className="value">{item.data.note}</div></div>
          <CopyBtn value={item.data.note} />
        </div>
      )}
      {item.data.body && (
        <div className="field-row">
          <span className="field-ico"><NotebookPen /></span>
          <div><div className="label">{v.t("nav.memo")}</div><div className="value">{item.data.body}</div></div>
        </div>
      )}
      {(item.data.logins || []).slice(1).map((row) => (
        <div key={row.id} className="field-row">
          <span className="field-ico"><User /></span>
          <div><div className="label">{row.description || v.t("item.login")}</div><div className="value">{row.user}</div></div>
          <div className="row"><CopyBtn value={row.user} /><CopyBtn value={row.pass} /></div>
        </div>
      ))}
      <ItemDates item={item} />
      {login && Array.isArray(login.history) && login.history.length > 0 && (
        <div style={{ marginTop: 14, borderRadius: 12, background: "#111419", border: "1px solid rgba(148,163,184,0.14)", padding: "10px 14px" }}>
          <button
            type="button"
            className="ghost"
            style={{ width: "100%", justifyContent: "space-between", padding: "4px 2px" }}
            onClick={() => setHistoryOpen((o) => !o)}
          >
            <span className="row" style={{ gap: 8, alignItems: "center" }}>
              <History size={15} style={{ color: "#10b981" }} />
              <strong>{en ? `Password History (${login.history.length})` : `Şifre Geçmişi (${login.history.length})`}</strong>
            </span>
            <span className="muted" style={{ fontSize: 12 }}>{historyOpen ? (en ? "Hide" : "Gizle") : (en ? "Show" : "Göster")}</span>
          </button>
          {historyOpen && (
            <div className="stack" style={{ gap: 8, marginTop: 10 }}>
              {login.history.map((hist, idx) => (
                <div
                  key={`${hist.at}-${idx}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: "#161b22",
                    border: "1px solid rgba(148,163,184,0.1)",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 13, wordBreak: "break-all" }}>
                      {revealedHist[idx] ? hist.pass : "••••••••••••"}
                    </div>
                    <small className="muted">{new Date(hist.at).toLocaleString(en ? "en-US" : "tr-TR")}</small>
                  </div>
                  <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="iconbtn"
                      onClick={() => setRevealedHist((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                      title={revealedHist[idx] ? v.t("ui.hide") : v.t("ui.reveal")}
                    >
                      {revealedHist[idx] ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <CopyBtn value={hist.pass} />
                    <button
                      type="button"
                      className="ghost"
                      style={{ padding: "4px 8px", fontSize: 12 }}
                      onClick={() => void (async () => {
                        const updated = {
                          ...item.data,
                          logins: item.data.logins.map((l, i) => (i === 0 ? { ...l, pass: hist.pass } : l)),
                        };
                        await v.saveItem(owner, updated, item);
                        v.setToast({ text: en ? "Previous password restored." : "Eski şifre geri yüklendi.", tone: "ok" });
                      })()}
                    >
                      {en ? "Restore" : "Geri Yükle"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {shareOpen && account && (
        <ShareLinkModal item={item} accountEmail={account.user.email} onClose={() => setShareOpen(false)} />
      )}
    </div>
  );
}

function TotpDetail({ secret }: { secret: string }) {
  const v = useVault();
  const [totp, setTotp] = useState<{ code: string; remain: number } | null>(null);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      if (document.hidden) return; // v1.2.13: no work while the window is hidden / in the tray
      const next = await totpCode(secret);
      if (live && next) setTotp({ code: next.code, remain: next.remain });
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [secret]);
  if (!totp) return null;
  return (
    <div className="field-row">
      <span className="field-ico"><Fingerprint /></span>
      <div><div className="label">{v.t("item.totp")}</div><div className="value">{totp.code} · {totp.remain}s</div></div>
      <CopyBtn value={totp.code} />
    </div>
  );
}

// v1.2.23: a new entry nobody has typed into yet — a screenshot may decide its type (card, identity…).
function editorIsBlank(item: OpenItem | null, d: EntryData) {
  if (item) return false;
  const loginTyped = d.logins.some((l) => l.user.trim() || l.pass.trim());
  const fieldTyped = Object.entries(d.fields).some(([k, val]) => !/^(phoneMobile|phoneHome|companyPhone|currency|accountType|idKind|billSame)$/.test(k) && String(val || "").replace(/^\+90\s*$/, "").trim());
  return !d.name.trim() && !d.url.trim() && !loginTyped && !fieldTyped;
}

function EditorModal() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const editor = v.editor!;
  const [draft, setDraft] = useState<EntryData>(editor.draft);
  const editorDocKey = useMemo(() => editor.item?.id || `new-${Date.now()}`, [editor.item?.id]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const dirty = draftNeedsSave(editor.draft, draft, !editor.item, [v.t("notes.untitled")]);
  const [totp, setTotp] = useState<{ code: string; remain: number } | null>(null);
  const [target, setTarget] = useState(v.accounts.find((a) => a.user.email !== editor.email)?.user.email || "");
  useEffect(() => {
    const secret = draft.logins[0]?.totp;
    if (!secret) return;
    let live = true;
    const tick = async () => {
      if (document.hidden) return; // v1.2.13: no work while the window is hidden / in the tray
      const next = await totpCode(secret);
      if (live && next) setTotp({ code: next.code, remain: next.remain });
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [draft.logins[0]?.totp]);

  useTopEscape(boxRef, closeSaving);

  const login = draft.logins[0];
  // v1.2.22: the login the Security Dashboard pointed at (by id; the first login when the record has no ids).
  const focus = editor.focus || null;
  const focusOn = (row: { id?: string }, index: number) => Boolean(focus && (focus.loginId ? row.id === focus.loginId : index === 0));
  const focusRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (focusRef.current) window.setTimeout(() => focusRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 120);
  }, []);
  const isWifi = draft.kind === "memo" && draft.template === "wifi";
  const showMembership = draft.kind !== "card" && draft.kind !== "bank" && !isWifi;
  const ownerAcc = v.accounts.find((a) => a.accountId === editor.email);
  const ownerCats = ownerAcc?.cats || [];
  // v1.2.7: office vault (Ekip Merkezi) — «Kimler görebilir?» + categories by name in Ekip's personal list.
  const isEkipOwner = ownerAcc?.source === "ekip";
  // v1.2.69: a bookmark is edited with its own categories, the ones its section shows.
  const ownBm = !isEkipOwner && draft.kind === "bookmark";
  const bmOptions = useMemo(() => (ownBm ? [...new Set([...bookmarkCatNames(ownerAcc?.items || []), ...AUTO_CATEGORY_NAMES, ADULT_CATEGORY, bmCatOf(draft)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")) : []), [ownBm, ownerAcc, draft]);
  const shortName = editor.item && !isEkipOwner && draft.url.trim() ? (draft.kind === "bookmark" ? bookmarkTitle(draft.name, draft.url) : draft.kind === "web" ? cleanTitle(draft.name, draft.url) : null) : null;
  const shareInfo = useMemo(() => (isEkipOwner && ownerAcc ? ekipShareInfo(ownerAcc.user.email, editor.item) : null), [isEkipOwner, ownerAcc, editor.item]);
  const sharePicked = decodeSharePick(draft.fields.ekipShare) ?? (shareInfo ? shareInfo.picks.filter((em) => shareInfo.selected.includes(em)) : []);
  const ekipCatValue = (draft.fields.ekipCats || "").split(",")[0]?.trim() || "";
  const nameLabel =
    draft.kind === "web"
      ? (en ? "Site / Account Name" : "Site / Hesap Adı")
      : draft.kind === "app"
        ? (en ? "Application Name" : "Uygulama Adı")
        : draft.kind === "identity"
          ? (en ? "Record Title" : "Kayıt Başlığı")
          : draft.kind === "card"
            ? (en ? "Card Name" : "Kart Adı")
            : draft.kind === "bank"
              ? (en ? "Bank / Account Name" : "Banka / Hesap Adı")
              : draft.kind === "bookmark"
                ? (en ? "Bookmark Title" : "Yer İmi Başlığı")
                : draft.kind === "passkey"
                  ? (en ? "Account / Site Name" : "Hesap / Site Adı")
                  : isWifi
                    ? (en ? "Network Name (Title)" : "Ağ Adı (Başlık)")
                    : (en ? "Note Title" : "Not Başlığı");
  const namePlaceholder =
    draft.kind === "web"
      ? (en ? "e.g. GitHub, Netflix, Amazon" : "Örn. GitHub, Netflix, Sahibinden")
      : draft.kind === "app"
        ? (en ? "e.g. Adobe Creative Cloud, Steam" : "Örn. Adobe Creative Cloud, Steam")
        : draft.kind === "identity"
          ? (en ? "e.g. Personal Identity, Company Info" : "Örn. Kişisel Kimlik, Şirket Bilgileri")
          : draft.kind === "card"
            ? (en ? "e.g. Company Card, Bonus Card" : "Örn. Garanti Bonus, İş Bankası Maximum")
            : draft.kind === "bank"
              ? (en ? "e.g. Personal Checking, USD Account" : "Örn. Garanti BBVA Vadesiz TL")
              : draft.kind === "bookmark"
                ? (en ? "e.g. Design Resources" : "Örn. Tasarım Kaynakları")
                : draft.kind === "passkey"
                  ? (en ? "e.g. Apple ID, Google Account" : "Örn. Apple ID, Google Hesabı")
                  : isWifi
                    ? (en ? "e.g. Home Wi-Fi, Office 5G" : "Örn. Ev Wi-Fi, Ofis 5G")
                    : (en ? "e.g. Secure Note, License Info" : "Örn. Güvenli Not, Lisans Bilgisi");

  // v1.2.64: back, ×, Esc and a click outside all save first; only «Vazgeç» throws the changes away.
  function closeSaving() {
    if (savingRef.current) return;
    if (dirty) handleSaveEntry();
    else v.setEditor(null);
  }

  function handleSaveEntry() {
    if (savingRef.current) return; // a second tap must not save the same new record twice
    let next = { ...draft, name: nameOrFallback(draft, en) };
    if (next.kind === "identity") next = { ...next, fields: cleanIdentityPhones(next.fields) };
    // v1.2.8: a failed save (e.g. office-vault conflict) must be shown, never swallowed.
    savingRef.current = true;
    setSaving(true);
    void v.saveItem(editor.email, next, editor.item).then((ok) => {
      if (ok) v.setToast({ text: en ? "Saved" : "Kaydedildi" });
    }).catch((error: unknown) => {
      const code = error instanceof Error ? error.message : String(error);
      v.setToast({ tone: "error", text: errorText(v.settings.lang, code) });
    }).finally(() => { savingRef.current = false; setSaving(false); });
  }

  return (
    <div className="modal-back edit-back" ref={boxRef} onClick={(e) => { if (e.target === e.currentTarget) closeSaving(); }}>
      <div className="modal modal-flex edit-window editor-modal" data-testid="editor-modal">
        <SaveHead en={en} dirty={dirty} saving={saving} onClose={closeSaving}
          title={editor.item ? (en ? "Edit Entry" : "Kaydı Düzenle") : (en ? "New Entry" : "Yeni Kayıt Ekle")}>
          {/* v1.2.23: read a screenshot on this device and fill the fields (also by Ctrl+V or drag-and-drop) */}
          <span className="shot-head">
            <ShotFill listen base={editorIsBlank(editor.item, draft) ? null : draft} allowed={editorIsBlank(editor.item, draft) ? [] : shotKindsFor(draft)}
              onApply={(next) => setDraft(editorIsBlank(editor.item, draft) ? { ...next, categoryId: draft.categoryId, folderId: draft.folderId } : next)} />
          </span>
        </SaveHead>
        <div className="modal-body-scroll">
        {/* v1.2.16: type tabs only for a brand-new record opened from a general list. Opened from «Banka Hesapları»,
            «Wi-Fi» etc. — or editing an existing record — the type is fixed, so nothing can be lost by switching. */}
        {!(!editor.item && (v.view === "all" || v.view === "quick" || v.view === "vault" || v.view.startsWith("cat:") || v.view.startsWith("catg:"))) ? (
          <div className="kind-fixed" data-testid="kind-fixed">
            {isWifi ? <><Wifi size={14} />Wi-Fi</> : (en ? KIND_LABELS[draft.kind].en : KIND_LABELS[draft.kind].tr)}
          </div>
        ) : (
        <div className="tabs">
          {KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              data-testid={`kind-tab-${kind}`}
              className={`ghost ${draft.kind === kind && !(kind === "memo" && draft.template === "wifi") ? "on" : ""}`}
              onClick={() => setDraft({ ...emptyEntry(kind), name: draft.name })}
            >
              {en ? KIND_LABELS[kind].en : KIND_LABELS[kind].tr}
            </button>
          ))}
          <button
            type="button"
            data-testid="kind-tab-wifi"
            className={`ghost ${isWifi ? "on" : ""}`}
            onClick={() => { const next = emptyEntry("memo"); next.template = "wifi"; next.name = draft.name; setDraft(next); }}
          >
            <Wifi size={14} />Wi-Fi
          </button>
          <button
            type="button"
            data-testid="kind-tab-book"
            className="ghost"
            title={en ? "Opens the book window: cover, author and category fill in by themselves" : "Kitap penceresini açar: kapak, yazar ve kategori kendiliğinden gelir"}
            onClick={() => { const name = draft.name; const account = editor.email; v.setEditor(null); newBook(v, name, account); }}
          >
            <BookOpen size={14} />{en ? "Book" : "Kitap"}
          </button>
        </div>
        )}

        <div className="form-grid">
          <label className="field form-full">
            {nameLabel}
            <input
              value={draft.name}
              placeholder={namePlaceholder}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          {shortName && (
            <div className="field form-full cat-suggest" data-testid="editor-title-suggest">
              <Type size={15} />
              <span>{en ? "Shorter name:" : "Kısa isim önerisi:"} <strong>{shortName}</strong></span>
              <button type="button" className="primary" data-testid="editor-title-accept" onClick={() => setDraft({ ...draft, name: shortName })}>{en ? "Use" : "Kullan"}</button>
            </div>
          )}

          {(draft.kind === "web" || draft.kind === "bookmark" || draft.kind === "passkey") && (
            <label className="field form-full">
              {v.t("item.url")}
              <input
                value={draft.url}
                placeholder="https://..."
                onChange={(e) => setDraft({ ...draft, url: e.target.value })}
              />
            </label>
          )}

          {login && (
            <>
              {/* v1.2.22: sent here from the Security Dashboard — say which login has the problem and frame it */}
              {focus && (
                <div className="form-full login-focus-note" data-testid="login-focus-note" role="status">
                  <ShieldAlert size={16} />
                  <span>{en ? "Problem login" : "Sorunlu giriş"}: <strong>{focus.user || (en ? "(no username)" : "(kullanıcı adı yok)")}</strong> — {focus.reason}
                    {draft.logins.length > 1 ? (en ? `. This record holds ${draft.logins.length} logins; the red-framed one is it.` : `. Bu kayıtta ${draft.logins.length} giriş var; kırmızı çerçeveli olan bu.`) : ""}
                  </span>
                </div>
              )}
              {draft.logins.length > 1 && <div className="form-full login-num" data-testid="login-num">{en ? "Login 1" : "1. giriş"}</div>}
              <label className={`field ${focusOn(login, 0) ? "login-focus" : ""}`}>
                {v.t("item.login")}
                <input value={login.user} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((row, i) => i === 0 ? { ...row, user: e.target.value } : row) })} />
              </label>
              <label className={`field ${focusOn(login, 0) ? "login-focus" : ""}`}>
                {v.t("item.password")}
                <input className="mono" value={login.pass} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((row, i) => i === 0 ? { ...row, pass: e.target.value } : row) })} />
              </label>
              <label className="field">
                {v.t("item.loginDesc")}
                <input value={login.description} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((row, i) => i === 0 ? { ...row, description: e.target.value } : row) })} />
              </label>
              <label className="field">
                {v.t("item.totp")}
                <input
                  className="mono"
                  placeholder={en ? "Paste Google Authenticator setup key if any" : "Varsa Google Authenticator kurulum anahtarını yapıştırın"}
                  value={login.totp}
                  onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((row, i) => i === 0 ? { ...row, totp: e.target.value } : row) })}
                />
              </label>
              {totp && <p className="form-full mono" style={{ margin: 0 }}>{totp.code} · {totp.remain}s</p>}
              <label className="row form-full">
                <input type="checkbox" checked={login.neverExpires} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((row, i) => i === 0 ? { ...row, neverExpires: e.target.checked } : row) })} />
                {v.t("item.neverExpires")}
              </label>
              {!login.neverExpires && (
                <label className="field">
                  {v.t("item.expiresOn")}
                  <input type="date" value={login.expiresOn || ""} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((row, i) => i === 0 ? { ...row, expiresOn: e.target.value } : row) })} />
                </label>
              )}
              <div className="form-full">
                <button type="button" className="ghost" onClick={() => setDraft({ ...draft, logins: [...draft.logins, emptyLogin()] })}><Plus size={14} />{v.t("item.addLogin")}</button>
              </div>
              {draft.logins.slice(1).map((row, index) => (
                <div key={row.id} ref={focusOn(row, index + 1) ? focusRef : undefined} data-testid="extra-login" className={`panel form-full form-grid extra-login ${focusOn(row, index + 1) ? "login-focus" : ""}`} style={{ padding: 10, borderRadius: 12, border: "1px solid var(--line)" }}>
                  <div className="login-num form-full">{en ? `Login ${index + 2}` : `${index + 2}. giriş`}{focusOn(row, index + 1) && <span className="login-focus-badge"><ShieldAlert size={12} />{en ? "this one" : "sorunlu olan bu"}</span>}</div>
                  <input value={row.user} placeholder={v.t("item.login")} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((loginRow, i) => i === index + 1 ? { ...loginRow, user: e.target.value } : loginRow) })} />
                  <input className="mono" value={row.pass} placeholder={v.t("item.password")} onChange={(e) => setDraft({ ...draft, logins: draft.logins.map((loginRow, i) => i === index + 1 ? { ...loginRow, pass: e.target.value } : loginRow) })} />
                </div>
              ))}
              {/* v1.2.15: optional subscription details → «Aboneliklerim» */}
              <details className="form-full sub-box" open={Boolean(draft.fields.subPrice)}>
                <summary><Repeat size={14} />{en ? "Subscription (optional) — fee and renewal" : "Abonelik (isteğe bağlı) — ücret ve yenileme"}</summary>
                <div className="form-grid">
                  <label className="field">
                    {en ? "Fee" : "Ücret"}
                    <input inputMode="decimal" data-testid="sub-price" placeholder={en ? "e.g. 149.99" : "Örn. 149,99"} value={draft.fields.subPrice || ""} onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, subPrice: e.target.value } })} />
                  </label>
                  <label className="field">
                    {en ? "Currency" : "Para birimi"}
                    <select value={draft.fields.subCurrency || "TRY"} onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, subCurrency: e.target.value } })}>
                      {["TRY", "USD", "EUR", "GBP"].map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    {en ? "Billed" : "Ne sıklıkla"}
                    <select value={draft.fields.subCycle || "month"} onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, subCycle: e.target.value } })}>
                      <option value="month">{en ? "Monthly" : "Aylık"}</option>
                      <option value="year">{en ? "Yearly" : "Yıllık"}</option>
                    </select>
                  </label>
                  <label className="field">
                    {en ? "Next renewal" : "Sonraki yenileme"}
                    <input type="date" data-testid="sub-renew" value={draft.fields.subRenew || ""} onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, subRenew: e.target.value } })} />
                  </label>
                </div>
              </details>
            </>
          )}

          {draft.kind === "web" && (
            <label className="field form-full">{v.t("item.tie")}
              <select value={draft.tieWeb} onChange={(e) => setDraft({ ...draft, tieWeb: e.target.value as EntryData["tieWeb"] })}>
                <option value="exact">{v.t("item.tie.exact")}</option>
                <option value="path">{v.t("item.tie.path")}</option>
                <option value="domain">{v.t("item.tie.domain")}</option>
                <option value="site">{v.t("item.tie.site")}</option>
              </select>
            </label>
          )}

          {draft.kind === "app" && (
            <>
              <label className="field form-full">{v.t("item.tie")}
                <select value={draft.tieApp} onChange={(e) => setDraft({ ...draft, tieApp: e.target.value as EntryData["tieApp"] })}>
                  <option value="window">{v.t("item.tie.window")}</option>
                  <option value="title">{v.t("item.tie.title")}</option>
                  <option value="app">{v.t("item.tie.app")}</option>
                  <option value="app-title">{v.t("item.tie.apptitle")}</option>
                </select>
              </label>
              <label className="field">{v.t("item.winExe")}<input className="mono" value={draft.appBindings.winExe} onChange={(e) => setDraft({ ...draft, appBindings: { ...draft.appBindings, winExe: e.target.value } })} /></label>
              <label className="field">{v.t("item.winTitle")}<input value={draft.appBindings.winTitle} onChange={(e) => setDraft({ ...draft, appBindings: { ...draft.appBindings, winTitle: e.target.value } })} /></label>
              <label className="field">{v.t("item.mac")}<input className="mono" value={draft.appBindings.macBundle} onChange={(e) => setDraft({ ...draft, appBindings: { ...draft.appBindings, macBundle: e.target.value } })} /></label>
              <label className="field">{v.t("item.linux")}<input className="mono" value={draft.appBindings.linuxBin} onChange={(e) => setDraft({ ...draft, appBindings: { ...draft.appBindings, linuxBin: e.target.value } })} /></label>
              <label className="field">{v.t("item.android")}<input className="mono" value={draft.appBindings.androidPackage} onChange={(e) => setDraft({ ...draft, appBindings: { ...draft.appBindings, androidPackage: e.target.value } })} /></label>
              <label className="field">{v.t("item.ios")}<input className="mono" value={draft.appBindings.iosBundle} onChange={(e) => setDraft({ ...draft, appBindings: { ...draft.appBindings, iosBundle: e.target.value } })} /></label>
            </>
          )}

          {draft.kind === "identity" && <IdentityFields draft={draft} setDraft={setDraft} />}
          {draft.kind === "card" && <CardFields draft={draft} setDraft={setDraft} />}
          {draft.kind === "bank" && <BankFields draft={draft} setDraft={setDraft} />}

          {draft.kind === "memo" && (
            <>
              {/* v1.2.18: the «Şablon» drop-down was unclear (and duplicated Passport / Wi-Fi / Bank / ID, which have their own
                  sections). Now an optional row: «Hazır alanlar ekle» adds labelled fields for a licence, server, SSH, … */}
              {!isWifi && (
                <div className="field form-full memo-kit" data-testid="memo-kit">
                  <span className="memo-kit-label">{en ? "Add ready fields (optional)" : "Hazır alanlar ekle (isteğe bağlı)"}</span>
                  <div className="memo-kit-row">
                    {MEMO_KITS.map((id) => (
                      <button key={id} type="button" className={`chip-btn ${draft.template === id ? "on" : ""}`} data-testid={`memo-kit-${id}`}
                        onClick={() => setDraft({ ...draft, template: draft.template === id ? "freeform" : id })}>
                        {en ? (TEMPLATE_LABELS[id]?.en || id) : (TEMPLATE_LABELS[id]?.tr || id)}
                      </button>
                    ))}
                    {draft.template && !MEMO_KITS.includes(draft.template) && draft.template !== "freeform" && (
                      <button type="button" className="chip-btn on" onClick={() => setDraft({ ...draft, template: "freeform" })}>
                        {en ? (TEMPLATE_LABELS[draft.template]?.en || draft.template) : (TEMPLATE_LABELS[draft.template]?.tr || draft.template)} ×
                      </button>
                    )}
                  </div>
                </div>
              )}
              {(BUILTIN_TEMPLATES.find((tpl) => tpl.id === draft.template)?.fields || []).map((field) => {
                const meta = TEMPLATE_FIELD_LABELS[field];
                return (
                  <label key={field} className="field">
                    {meta ? (en ? meta.en : meta.tr) : field}
                    <input
                      className={meta?.mono ? "mono" : undefined}
                      placeholder={meta ? (en ? meta.placeholderEn : meta.placeholderTr) : undefined}
                      value={draft.fields[field] || ""}
                      onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, [field]: e.target.value } })}
                    />
                  </label>
                );
              })}
              {!isWifi && <NoteComposer draft={draft} setDraft={setDraft} en={en} docKey={editorDocKey} onError={(text) => v.setToast({ tone: "error", text })} />}
            </>
          )}

          {showMembership && (
            <label className="field form-full">
              {v.t("item.membership")}
              <input type="date" value={draft.fields.membership || ""} onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, membership: e.target.value } })} />
            </label>
          )}

          {!(isEkipOwner ? ekipCatValue : ownBm ? bmCatOf(draft) : draft.categoryId) && (() => {
            // v1.2.69: also while editing a record that has no category, and for sites no rule knows.
            if (NO_PASSWORD_CATS.has(sectionOf({ data: draft })) && !ownBm) return null;
            const sug = suggestCategory(draft) || (editor.item && draft.url.trim() ? fallbackCategory(draft) : null);
            if (!sug) return null;
            return (
              <div className="field form-full cat-suggest" data-testid="editor-cat-suggest">
                <Sparkles size={15} />
                <span>{en ? "Suggested category:" : "Önerilen kategori:"} <strong>{sug}</strong></span>
                <button type="button" className="primary" data-testid="editor-cat-accept" onClick={() => {
                  if (isEkipOwner) { setDraft({ ...draft, fields: { ...draft.fields, ekipCats: sug } }); return; }
                  if (ownBm) { setDraft(withBmCat(draft, sug)); return; }
                  const found = ownerCats.find((c) => c.name.toLocaleLowerCase("tr") === sug.toLocaleLowerCase("tr"));
                  if (found) { setDraft({ ...draft, categoryId: found.id }); return; }
                  const cat = { id: crypto.randomUUID(), name: sug, color: "emerald" } as Category;
                  void v.saveCategories(editor.email, [...ownerCats, cat]).then(() => setDraft((d) => ({ ...d, categoryId: cat.id })));
                }}>{en ? "Accept" : "Kabul et"}</button>
              </div>
            );
          })()}
          <label className="field form-full">
            {en ? "Category" : "Kategori"}
            <select
              data-testid="editor-category-select"
              value={isEkipOwner ? ekipCatValue : ownBm ? bmCatOf(draft) : draft.categoryId || ""}
              onChange={(e) => ownBm ? setDraft(withBmCat(draft, e.target.value)) : isEkipOwner
                ? setDraft({ ...draft, fields: { ...draft.fields, ekipCats: e.target.value } })
                : setDraft({ ...draft, categoryId: e.target.value || null })}
            >
              <option value="">{en ? "Uncategorized" : "Kategorisiz"}</option>
              {ownBm ? bmOptions.map((name) => <option key={name} value={name}>{name}</option>) : ownerCats.map((cat) => (
                <option key={cat.id} value={isEkipOwner ? cat.name : cat.id}>{cat.name}</option>
              ))}
            </select>
          </label>

          {shareInfo && (
            <div className="field form-full share-box" data-testid="ekip-share-box">
              <span>{en ? "Who can see this?" : "Kimler görebilir?"}</span>
              <div className="share-list">
                <span className="share-row fixed"><Check size={14} />{en ? "Admin" : "Yönetici"} <small className="muted">owner@example.com</small></span>
                <span className="share-row fixed"><Check size={14} />{en ? "You" : "Sen"} <small className="muted">{shareInfo.me}</small></span>
                {shareInfo.picks.map((em) => (
                  <label key={em} className="share-row">
                    <input
                      type="checkbox"
                      data-testid="ekip-share-pick"
                      disabled={!shareInfo.canShare}
                      checked={sharePicked.includes(em)}
                      onChange={(e) => {
                        const next = e.target.checked ? [...sharePicked, em] : sharePicked.filter((x) => x !== em);
                        setDraft({ ...draft, fields: { ...draft.fields, ekipShare: encodeSharePick(next) } });
                      }}
                    />
                    {em}
                    {shareInfo.missingKey.includes(em) && <small className="muted">{en ? " · sees it once their vault is set up" : " · kasasını kurunca görür"}</small>}
                  </label>
                ))}
              </div>
              <small className="muted">
                {shareInfo.canShare
                  ? (en ? "Other Ekip Merkezi staff keep their own access in Ekip Merkezi. Removing someone re-encrypts the record." : "Ekip Merkezi'ndeki çalışanların erişimine dokunulmaz. Birini çıkarırsan kayıt yeni anahtarla şifrelenir.")
                  : (en ? "Only the admin or whoever created this record can change this list." : "Bu listeyi yalnız yönetici veya kaydı oluşturan değiştirebilir.")}
              </small>
            </div>
          )}

          <CustomFieldsEditor draft={draft} setDraft={setDraft} en={en} />

          {(draft.kind !== "memo" || isWifi) && (
            <label className="field form-full">
              {v.t("item.comment")}
              <textarea rows={2} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </label>
          )}
        </div>

        <div className="option-pills" data-testid="editor-options">
          <label className="option-pill">
            <input type="checkbox" checked={draft.favorite} onChange={(e) => setDraft({ ...draft, favorite: e.target.checked })} />
            <span>{v.t("item.favorite")}</span>
          </label>
          <label className="option-pill">
            <input type="checkbox" checked={draft.quickAccess} onChange={(e) => setDraft({ ...draft, quickAccess: e.target.checked })} />
            <span>{v.t("item.quick")}</span>
          </label>
          {(draft.kind === "web" || draft.kind === "app" || draft.kind === "passkey") && (
            <label className="option-pill">
              <input type="checkbox" checked={Boolean(draft.bioConfirm)} onChange={(e) => setDraft({ ...draft, bioConfirm: e.target.checked })} />
              <span>{v.t("item.bioConfirm")}</span>
            </label>
          )}
        </div>
        {editor.item && v.accounts.length > 1 && (
          <div className="row">
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {v.accounts.filter((a) => a.user.email !== editor.email).map((a) => <option key={a.user.email} value={a.user.email}>{a.user.displayLabel || a.user.email}</option>)}
            </select>
            <button type="button" className="ghost" onClick={() => editor.item && void v.copyMove(editor.item, target, false).catch(() => undefined)}>{v.t("item.copyTo")}</button>
            <button type="button" className="ghost" onClick={() => editor.item && void v.copyMove(editor.item, target, true).catch(() => undefined)}>{v.t("item.moveTo")}</button>
          </div>
        )}
        </div>
        <div className="modal-foot-sticky" data-testid="editor-modal-footer">
          <button type="button" className="ghost" data-testid="editor-cancel-btn" onClick={() => v.setEditor(null)}>{v.t("action.cancel")}</button>
          <button type="button" className="primary" data-testid="editor-save-btn" disabled={saving} onClick={handleSaveEntry}><Check size={15} />{v.t("action.save")}</button>
        </div>
      </div>
    </div>
  );
}

// v1.2.18: identity form for shopping / invoices — Kişisel or Kurumsal (tax office, tax no, MERSİS …), delivery and
// billing address (each with Turkish address auto-complete), directions for the courier. Extra fields: «+ Alan ekle».
function AddressBlock({ draft, setDraft, prefix, title }: { draft: EntryData; setDraft: (d: EntryData) => void; prefix: "" | "bill"; title: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const k = (name: string) => (prefix ? `${prefix}${name[0].toUpperCase()}${name.slice(1)}` : name);
  const [sugs, setSugs] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const query = draft.fields[k("address1")] || "";
  const hintCity = draft.fields[k("city")] || "";
  const hintState = draft.fields[k("state")] || "";
  useEffect(() => {
    if (!open || query.trim().length < 3) { setSugs([]); return; }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void searchAddressSuggestions(query, ctrl.signal, { city: hintCity, state: hintState }).then((rows) => { if (!ctrl.signal.aborted) setSugs(rows); });
    }, 360);
    return () => { window.clearTimeout(timer); ctrl.abort(); };
  }, [query, open, hintCity, hintState]);
  const setField = (key: string, val: string) => setDraft({ ...draft, fields: { ...draft.fields, [k(key)]: val } });
  function pick(s: AddressSuggestion) {
    setDraft({
      ...draft,
      fields: {
        ...draft.fields,
        [k("address1")]: composeSelectedAddress(s, normalizeTurkishAddressQuery(draft.fields[k("address1")] || "")) || draft.fields[k("address1")] || "",
        [k("city")]: s.city || draft.fields[k("city")] || "",
        [k("state")]: s.state || draft.fields[k("state")] || "",
        [k("zip")]: s.zip || draft.fields[k("zip")] || "",
        [k("country")]: s.country || draft.fields[k("country")] || "",
      },
    });
    setOpen(false);
    setSugs([]);
  }
  return (
    <>
      <div className="form-section-title form-full">{title}</div>
      <div className="field form-full addr-autocomplete">
        <span>{v.t("id.address1")}</span>
        <input
          data-testid={prefix ? "identity-bill-address-input" : "identity-address-input"}
          value={draft.fields[k("address1")] || ""}
          placeholder={en ? "Start typing address for auto-fill & postal code..." : "Adres yazmaya başla — otomatik öneri ve posta kodu gelir..."}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 180)}
          onChange={(e) => { setField("address1", e.target.value); setOpen(true); }}
        />
        {open && sugs.length > 0 && (
          <div className="addr-dropdown" data-testid="identity-address-dropdown">
            {sugs.map((s) => (
              <button key={s.label} type="button" className="addr-option" onMouseDown={(e) => { e.preventDefault(); pick(s); }}>
                <strong>{s.address || s.label}</strong>
                <span className="muted">{[s.state, s.city, s.zip, s.country].filter(Boolean).join(" · ")}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <label className="field">{v.t("id.state")}<input value={draft.fields[k("state")] || ""} onChange={(e) => setField("state", e.target.value)} /></label>
      <label className="field">{v.t("id.city")}<input value={draft.fields[k("city")] || ""} onChange={(e) => setField("city", e.target.value)} /></label>
      <label className="field">{v.t("id.zip")}<input className="mono" value={draft.fields[k("zip")] || ""} placeholder="34000" onChange={(e) => setField("zip", e.target.value)} /></label>
      <label className="field">{v.t("id.country")}<input value={draft.fields[k("country")] || ""} placeholder={en ? "Turkey" : "Türkiye"} onChange={(e) => setField("country", e.target.value)} /></label>
    </>
  );
}

function IdentityFields({ draft, setDraft }: { draft: EntryData; setDraft: (d: EntryData) => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [showEnFields, setShowEnFields] = useState(false);
  const corporate = draft.fields.idKind === "corporate";
  const billSame = draft.fields.billSame !== "0";
  const isNewIdentity = !draft.fields.phoneMobile && !draft.fields.phoneHome && !draft.fields.firstName && !draft.fields.address1;
  const phonePrefilled = useRef(false);
  useEffect(() => {
    // v1.2.4: new identity starts with "+90 " ready in empty phone fields.
    if (phonePrefilled.current || !isNewIdentity) return;
    phonePrefilled.current = true;
    setDraft({ ...draft, fields: { ...draft.fields, phoneMobile: prefillPhoneOnFocus(draft.fields.phoneMobile || ""), phoneHome: prefillPhoneOnFocus(draft.fields.phoneHome || "") } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setField = (key: string, val: string) => setDraft({ ...draft, fields: { ...draft.fields, [key]: val } });
  const phone = (key: string, testId: string, placeholder: string, label: string) => (
    <label className="field">
      {label}
      <input
        data-testid={testId}
        type="tel"
        inputMode="tel"
        value={draft.fields[key] || ""}
        placeholder={placeholder}
        onFocus={() => { if (!(draft.fields[key] || "").trim()) setField(key, prefillPhoneOnFocus("")); }}
        onBlur={() => setField(key, cleanPhoneOnSave(draft.fields[key] || ""))}
        onChange={(e) => setField(key, formatTurkishPhoneInput(e.target.value, draft.fields[key] || ""))}
      />
    </label>
  );

  return (
    <>
      <div className="field form-full id-kind" data-testid="identity-kind">
        <span>{en ? "Identity type" : "Kimlik türü"}</span>
        <div className="seg">
          <button type="button" className={!corporate ? "on" : ""} data-testid="identity-kind-personal" onClick={() => setField("idKind", "personal")}><User size={15} />{en ? "Personal" : "Kişisel"}</button>
          <button type="button" className={corporate ? "on" : ""} data-testid="identity-kind-corporate" onClick={() => setField("idKind", "corporate")}><Building2 size={15} />{en ? "Corporate (invoice)" : "Kurumsal (fatura)"}</button>
        </div>
        <span className="muted small">{en ? "Tip: give it a clear title above, e.g. «Home address» or «Studio — invoice»." : "İpucu: yukarıdaki başlığa anlaşılır bir ad ver; örneğin «Ev adresim» ya da «Stüdyo — fatura»."}</span>
      </div>

      {corporate && (
        <>
          <div className="form-section-title form-full">{en ? "Company (for invoices)" : "Firma (fatura için)"}</div>
          <label className="field form-full">{en ? "Company title" : "Firma unvanı"}<input data-testid="identity-company-title" value={draft.fields.companyTitle || ""} onChange={(e) => setField("companyTitle", e.target.value)} /></label>
          <label className="field">{en ? "Tax office" : "Vergi dairesi"}<input data-testid="identity-tax-office" value={draft.fields.taxOffice || ""} onChange={(e) => setField("taxOffice", e.target.value)} /></label>
          <label className="field">{en ? "Tax number" : "Vergi no"}<input className="mono" inputMode="numeric" data-testid="identity-tax-no" value={draft.fields.taxNo || ""} onChange={(e) => setField("taxNo", e.target.value.replace(/[^\d]/g, "").slice(0, 11))} /></label>
          <label className="field">{en ? "MERSİS no (optional)" : "MERSİS no (isteğe bağlı)"}<input className="mono" inputMode="numeric" value={draft.fields.mersis || ""} onChange={(e) => setField("mersis", e.target.value.replace(/[^\d]/g, "").slice(0, 16))} /></label>
          <label className="field">{en ? "Company e-mail" : "Firma e-postası"}<input type="email" value={draft.fields.companyEmail || ""} onChange={(e) => setField("companyEmail", e.target.value)} /></label>
          {phone("companyPhone", "identity-company-phone", "+90 2xx xxx xx xx", en ? "Company phone" : "Firma telefonu")}
        </>
      )}

      {!corporate && (
        <>
          <div className="field form-full id-sides" data-testid="id-sides">
            <ShotFill base={draft} allowed={["identity"]} onApply={setDraft} testId="id-front" side={en ? "Front" : "Ön yüz"} className="id-side-btn"
              label={en ? "Read the front" : "Ön yüzü oku"} />
            <ShotFill base={draft} allowed={["identity"]} onApply={setDraft} testId="id-back" side={en ? "Back" : "Arka yüz"} className="id-side-btn"
              label={en ? "Read the back" : "Arka yüzü oku"} />
            <span className="muted small">{en ? "ID card, passport or driving licence: read each side; both fill this same record. If a side reads a value differently, you choose." : "Kimlik kartı, pasaport ya da ehliyet: iki yüzü de okut, ikisi de bu aynı kaydı doldurur. Bir yüz farklı okursa hangisinin doğru olduğunu sen seçersin."}</span>
          </div>
        </>
      )}
      <div className="form-section-title form-full">{corporate ? (en ? "Authorised person" : "Yetkili kişi") : (en ? "Personal Information" : "Kişisel Bilgiler")}</div>
      <label className="field">{v.t("id.firstName")}<input value={draft.fields.firstName || ""} onChange={(e) => setField("firstName", e.target.value)} /></label>
      <label className="field">{v.t("id.lastName")}<input value={draft.fields.lastName || ""} onChange={(e) => setField("lastName", e.target.value)} /></label>
      <label className="field">{en ? "National ID / SSN" : "T.C. / Kimlik No"}<input className="mono" inputMode="numeric" value={draft.fields.idNumber || ""} onChange={(e) => setField("idNumber", e.target.value)} /></label>
      {!corporate && <label className="field">{en ? "Birth Date" : "Doğum Tarihi"}<input type="date" value={draft.fields.birthDate || ""} onChange={(e) => setField("birthDate", e.target.value)} /></label>}
      {!corporate && <label className="field">{en ? "Passport No" : "Pasaport No"}<input className="mono" value={draft.fields.passportNo || ""} onChange={(e) => setField("passportNo", e.target.value)} /></label>}
      {corporate && <label className="field">{v.t("id.jobTitle")}<input value={draft.fields.jobTitle || ""} onChange={(e) => setField("jobTitle", e.target.value)} /></label>}

      {!corporate && (
        <>
          {/* v1.2.24: one identity record, filled from both sides of the card (or a passport / licence) */}
          <div className="form-section-title form-full">{en ? "ID document" : "Kimlik belgesi"}</div>
          <label className="field">{en ? "Serial / document no" : "Seri / belge no"}<input className="mono" data-testid="identity-doc-no" value={draft.fields.docNo || ""} onChange={(e) => setField("docNo", e.target.value.toUpperCase())} /></label>
          <label className="field">{en ? "Valid until" : "Son geçerlilik"}<input type="date" data-testid="identity-valid" value={draft.fields.membership || ""} onChange={(e) => setField("membership", e.target.value)} /></label>
          <label className="field">{en ? "Mother's name" : "Anne adı"}<input data-testid="identity-mother" value={draft.fields.motherName || ""} onChange={(e) => setField("motherName", e.target.value)} /></label>
          <label className="field">{en ? "Father's name" : "Baba adı"}<input data-testid="identity-father" value={draft.fields.fatherName || ""} onChange={(e) => setField("fatherName", e.target.value)} /></label>
          <label className="field">{en ? "Gender" : "Cinsiyet"}
            <select data-testid="identity-gender" value={draft.fields.gender || ""} onChange={(e) => setField("gender", e.target.value)}>
              <option value="">—</option><option value="E / M">{en ? "Male (E / M)" : "Erkek (E / M)"}</option><option value="K / F">{en ? "Female (K / F)" : "Kadın (K / F)"}</option>
            </select>
          </label>
        </>
      )}

      <div className="form-section-title form-full">{en ? "Contact" : "İletişim"}</div>
      <label className="field">{v.t("id.email")}<input type="email" value={draft.fields.email || ""} onChange={(e) => setField("email", e.target.value)} /></label>
      {phone("phoneMobile", "identity-phone-mobile", "+90 5xx xxx xx xx", v.t("id.phoneMobile"))}
      {phone("phoneHome", "identity-phone-home", "+90 2xx xxx xx xx", v.t("id.phoneHome"))}

      <AddressBlock draft={draft} setDraft={setDraft} prefix="" title={en ? "Delivery address" : "Teslimat adresi"} />
      <label className="field form-full">{en ? "Directions for the courier (optional)" : "Adres tarifi / kargocu notu (isteğe bağlı)"}
        <input value={draft.fields.addrNote || ""} placeholder={en ? "e.g. ring the bell twice, 3rd floor" : "örn. zile iki kez bas, 3. kat"} onChange={(e) => setField("addrNote", e.target.value)} />
      </label>
      <label className="check-row form-full" data-testid="identity-bill-same">
        <input type="checkbox" checked={billSame} onChange={(e) => setField("billSame", e.target.checked ? "1" : "0")} />
        {en ? "Billing address is the same as the delivery address" : "Fatura adresi teslimat adresiyle aynı"}
      </label>
      {!billSame && <AddressBlock draft={draft} setDraft={setDraft} prefix="bill" title={en ? "Billing address" : "Fatura adresi"} />}

      {!corporate && (
        <>
          <div className="form-section-title form-full">{en ? "Work Information" : "İş Bilgileri"}</div>
          <label className="field">{v.t("id.company")}<input value={draft.fields.company || ""} onChange={(e) => setField("company", e.target.value)} /></label>
          <label className="field">{v.t("id.jobTitle")}<input value={draft.fields.jobTitle || ""} onChange={(e) => setField("jobTitle", e.target.value)} /></label>
        </>
      )}
      <div className="row form-full" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <button type="button" className="ghost" onClick={() => setShowEnFields((prev) => !prev)}>
          {showEnFields ? (en ? "Hide English variants" : "İngilizce karşılıkları gizle") : (en ? "English form variants (optional)" : "İngilizce form karşılıkları (opsiyonel)")}
        </button>
        {showEnFields && (
          <button type="button" className="ghost" onClick={() => setDraft({ ...draft, fields: fillMissingEnglish(draft.fields) })}>
            {v.t("id.fillEn")}
          </button>
        )}
      </div>

      {showEnFields && (
        <>
          {(["firstName", "lastName", "address1", "city", "state", "country", "company", "jobTitle"] as const).map((field) => (
            <label key={field} className="field">
              {v.t(`id.${field}` as Msg)} (EN)
              <input value={draft.fields[`${field}En`] || ""} onChange={(e) => setField(`${field}En`, e.target.value)} />
            </label>
          ))}
        </>
      )}
    </>
  );
}

function CardFields({ draft, setDraft }: { draft: EntryData; setDraft: (d: EntryData) => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const detected = detectCardNetwork(draft.fields.cardNumber || "");
  const badge = detected || draft.fields.cardType || (en ? "CARD" : "KART");
  const setField = (key: string, val: string) => {
    const nextFields = { ...draft.fields, [key]: val };
    if (key === "cardNumber") {
      const net = detectCardNetwork(val);
      if (net) nextFields.cardType = net;
    }
    setDraft({ ...draft, fields: nextFields });
  };
  return (
    <>
      <div className="card-preview form-full">
        <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
          <span>{draft.fields.issuingBank || (en ? "PAYMENT CARD" : "ÖDEME KARTI")}</span>
          <strong>{badge}</strong>
        </div>
        <strong className="mono">{draft.fields.cardNumber || "•••• •••• •••• ••••"}</strong>
        <div>{draft.fields.cardHolder || (en ? "CARDHOLDER NAME" : "KART SAHİBİ")} · {draft.fields.cardExpiry || "AA/YY"}</div>
      </div>

      <label className="field form-full">
        {en ? "Card Number" : "Kart Numarası"}
        <input
          className="mono"
          inputMode="numeric"
          placeholder="0000 0000 0000 0000"
          value={draft.fields.cardNumber || ""}
          onChange={(e) => setField("cardNumber", e.target.value)}
        />
      </label>

      <label className="field form-full">
        {en ? "Name on Card" : "Kart Üzerindeki İsim"}
        <input
          placeholder={en ? "FULL NAME" : "AD SOYAD"}
          value={draft.fields.cardHolder || ""}
          onChange={(e) => setField("cardHolder", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "Expiry (MM/YY)" : "Son Kullanma (AA/YY)"}
        <input
          className="mono"
          placeholder="12/29"
          value={draft.fields.cardExpiry || ""}
          onChange={(e) => setField("cardExpiry", e.target.value)}
        />
      </label>

      <label className="field">
        CVV / CVC
        <input
          className="mono"
          inputMode="numeric"
          placeholder="000"
          value={draft.fields.cvv || ""}
          onChange={(e) => setField("cvv", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "Bank" : "Banka"}
        <input
          placeholder={en ? "e.g. Garanti BBVA" : "Örn. Garanti BBVA, İş Bankası"}
          value={draft.fields.issuingBank || ""}
          onChange={(e) => setField("issuingBank", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "PIN (optional)" : "PIN (opsiyonel)"}
        <input
          className="mono"
          inputMode="numeric"
          placeholder="••••"
          value={draft.fields.cardPin || ""}
          onChange={(e) => setField("cardPin", e.target.value)}
        />
      </label>
    </>
  );
}

function BankFields({ draft, setDraft }: { draft: EntryData; setDraft: (d: EntryData) => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const setField = (key: string, val: string) => setDraft({ ...draft, fields: { ...draft.fields, [key]: val } });
  return (
    <>
      <label className="field">
        {en ? "Bank Name" : "Banka Adı"}
        <input
          placeholder={en ? "e.g. Garanti BBVA, Isbank" : "Örn. Garanti BBVA, İş Bankası"}
          value={draft.fields.bankName || ""}
          onChange={(e) => setField("bankName", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "Account Holder" : "Hesap Sahibi"}
        <input
          placeholder={en ? "Full name or company" : "Ad Soyad veya Şirket Ünvanı"}
          value={draft.fields.holder || ""}
          onChange={(e) => setField("holder", e.target.value)}
        />
      </label>

      <label className="field form-full">
        IBAN
        <input
          className="mono"
          placeholder="TR00 0000 0000 0000 0000 0000 00"
          value={draft.fields.iban || ""}
          onChange={(e) => setField("iban", e.target.value)}
        />
      </label>

      <div className="field form-full">
        <span>{en ? "Currency" : "Para Birimi"}</span>
        <div className="chip-row" data-testid="bank-currency-chips">
          {BANK_CURRENCIES.map((cur) => {
            const activeCur = (draft.fields.currency || "TRY") === cur.code;
            return (
              <button
                key={cur.code}
                type="button"
                data-testid={`bank-currency-${cur.code}`}
                className={activeCur ? "chip-btn active" : "chip-btn"}
                onClick={() => setField("currency", cur.code)}
              >
                {en ? cur.en : cur.tr}
              </button>
            );
          })}
        </div>
      </div>

      <label className="field">
        {en ? "Account Type" : "Hesap Türü"}
        <select
          data-testid="bank-account-type-select"
          value={draft.fields.accountType || "vadesiz"}
          onChange={(e) => setField("accountType", e.target.value)}
        >
          {BANK_ACCOUNT_TYPES.map((t) => (
            <option key={t.id} value={t.id}>{en ? t.en : t.tr}</option>
          ))}
        </select>
      </label>

      <label className="field">
        {en ? "Account Number" : "Hesap Numarası"}
        <input
          className="mono"
          value={draft.fields.accountNo || ""}
          onChange={(e) => setField("accountNo", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "SWIFT / BIC Code" : "SWIFT / BIC Kodu"}
        <input
          className="mono"
          placeholder="TGBATRISXXX"
          value={draft.fields.swift || ""}
          onChange={(e) => setField("swift", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "Branch Name" : "Şube Adı"}
        <input
          value={draft.fields.branch || ""}
          onChange={(e) => setField("branch", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "Branch / Routing Code" : "Şube / Yönlendirme Kodu"}
        <input
          className="mono"
          value={draft.fields.routing || ""}
          onChange={(e) => setField("routing", e.target.value)}
        />
      </label>

      <label className="field">
        {en ? "Bank Phone" : "Müşteri Hizmetleri / Telefon"}
        <input
          placeholder="444 0 333"
          value={draft.fields.phone || ""}
          onChange={(e) => setField("phone", e.target.value)}
        />
      </label>
    </>
  );
}

function DashboardView() {
  return <SecurityDashboard />;
}

function ToggleSwitch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}


function ShortcutsSettingsSection({ en }: { en: boolean }) {
  const v = useVault();
  const [map, setMap] = useState<ShortcutMap>(() => loadShortcuts());
  const [capturing, setCapturing] = useState<ShortcutAction | null>(null);
  const [conflictMsg, setConflictMsg] = useState("");

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(null);
        setConflictMsg("");
        return;
      }
      const combo = formatKeyEvent(e);
      if (!combo) return;
      const conflict = findShortcutConflict(map, capturing, combo);
      if (conflict) {
        const meta = SHORTCUT_META.find((m) => m.id === conflict);
        setConflictMsg(
          en
            ? `"${combo}" is already assigned to "${meta?.en || conflict}".`
            : `"${combo}" zaten "${meta?.tr || conflict}" için atanmış.`,
        );
        return;
      }
      const next: ShortcutMap = {
        ...map,
        [capturing]: capturing.startsWith("global") ? toElectronAccelerator(combo) : combo,
      };
      setMap(next);
      saveShortcuts(next);
      setCapturing(null);
      setConflictMsg("");
      if (window.desktopBridge?.setShortcuts) {
        void window.desktopBridge.setShortcuts({
          globalQuickFill: next.globalQuickFill,
          globalOpenApp: next.globalOpenApp,
          globalLockAll: next.globalLockAll,
        }).then((res) => {
          if (res && !res.ok) {
            v.setToast({
              text: en ? "Some global shortcuts are in use by Windows." : "Bazı global kısayollar Windows tarafından kullanılıyor.",
              tone: "error",
            });
          } else {
            v.setToast({ text: en ? "Shortcut updated." : "Kısayol güncellendi." });
          }
        });
      } else {
        v.setToast({ text: en ? "Shortcut updated." : "Kısayol güncellendi." });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing, map, en, v]);

  async function handleReset() {
    const fresh = resetShortcuts();
    setMap(fresh);
    setCapturing(null);
    setConflictMsg("");
    if (window.desktopBridge?.setShortcuts) {
      await window.desktopBridge.setShortcuts({
        globalQuickFill: fresh.globalQuickFill,
        globalOpenApp: fresh.globalOpenApp,
        globalLockAll: fresh.globalLockAll,
      }).catch(() => undefined);
    }
    v.setToast({ text: en ? "Shortcuts reset to defaults." : "Kısayollar varsayılana sıfırlandı." });
  }

  return (
    <section className="set-card" data-testid="shortcuts-settings">
      <div className="set-card-head">
        <span className="badge-icon personal"><Keyboard size={16} /></span>
        <div>
          <h3>{en ? "Keyboard Shortcuts" : "Klavye Kısayolları"}</h3>
          <p>{en ? "Customize global desktop and in-app shortcuts. Click Change and press a key combination." : "Global masaüstü ve uygulama içi kısayolları özelleştir. Değiştir'e basıp yeni tuş kombinasyonuna bas."}</p>
        </div>
      </div>

      {conflictMsg && <p className="pill" style={{ color: "var(--amber)", borderColor: "rgba(245,158,11,0.4)" }}>{conflictMsg}</p>}

      {SHORTCUT_META.map((item) => {
        const isCap = capturing === item.id;
        return (
          <div key={item.id} className="set-row">
            <div className="set-row-info">
              <strong>{en ? item.en : item.tr}</strong>
              <span>{item.scope === "global" ? (en ? "Global desktop shortcut" : "Global masaüstü kısayolu") : (en ? "In-app shortcut" : "Uygulama içi kısayol")}</span>
            </div>
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <kbd className="kbd-pill" data-testid={`shortcut-kbd-${item.id}`}>
                {isCap ? (en ? "Press keys…" : "Tuşlara bas…") : displayShortcut(map[item.id] || DEFAULT_SHORTCUTS[item.id])}
              </kbd>
              <button
                type="button"
                className={isCap ? "primary" : "ghost"}
                data-testid={`shortcut-edit-${item.id}`}
                onClick={() => { setConflictMsg(""); setCapturing(isCap ? null : item.id); }}
              >
                {isCap ? (en ? "Cancel" : "Vazgeç") : (en ? "Change" : "Değiştir")}
              </button>
            </div>
          </div>
        );
      })}

      <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
        <button type="button" className="ghost" data-testid="shortcuts-reset-btn" onClick={() => void handleReset()}>
          {en ? "Reset to Defaults" : "Varsayılana Sıfırla"}
        </button>
      </div>
    </section>
  );
}

function SettingsView() {
  const v = useVault();
  const [section, setSection] = useState<"security" | "tray" | "browsers" | "shortcuts" | "accounts" | "advanced">("security");
  const s = v.settings;
  const en = s.lang === "en";
  const active = v.accounts.find((a) => a.accountId === v.active);

  const tabs: { id: typeof section; label: string; icon: React.ReactNode }[] = [
    { id: "security", label: en ? "Security & Lock" : "Güvenlik & Kilit", icon: <ShieldCheck size={15} /> },
    { id: "tray", label: en ? "System Tray & Startup" : "Sistem Tepsisi & Başlangıç", icon: <Monitor size={15} /> },
    { id: "browsers", label: en ? "Extensions & Autofill" : "Tarayıcı & Doldurma", icon: <Globe size={15} /> },
    { id: "shortcuts", label: en ? "Keyboard Shortcuts" : "Klavye Kısayolları", icon: <Keyboard size={15} /> },
    { id: "accounts", label: en ? "Accounts & Backup" : "Hesaplar & Yedekleme", icon: <Cloud size={15} /> },
    { id: "advanced", label: en ? "Advanced" : "Gelişmiş", icon: <SlidersHorizontal size={15} /> },
  ];

  const clipOptions = [
    { value: 15, label: en ? "15s" : "15 sn" },
    { value: 30, label: en ? "30s" : "30 sn" },
    { value: 60, label: en ? "60s" : "60 sn" },
    { value: 0, label: en ? "Off" : "Kapalı" },
  ];

  return (
    <div className="settings-shell">
      <div className="settings-head">
        <div className="brand">
          <span className="badge-icon personal"><Settings size={18} strokeWidth={1.75} /></span>
          <div>
            <h2>{v.t("nav.settings")}</h2>
            <p>{en ? "Security, system tray, browser autofill, and account preferences." : "Güvenlik, sistem tepsisi, tarayıcı doldurma ve hesap tercihlerin."}</p>
          </div>
        </div>
        <div className="seg" aria-label="Theme">
          {(["dark", "light", "system"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={s.theme === mode ? "on" : ""}
              onClick={() => v.setSettings({ ...s, theme: mode })}
            >
              {v.t(mode === "dark" ? "theme.dark" : mode === "light" ? "theme.light" : "theme.system")}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-nav" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={section === tab.id}
            className={`settings-tab ${section === tab.id ? "on" : ""}`}
            onClick={() => setSection(tab.id)}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {section === "security" && (
        <div className="set-grid">
          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Lock size={16} /></span>
              <div>
                <h3>{en ? "Vault Lock & Biometrics" : `Kasa Kilidi & ${bioName()}`}</h3>
                <p>{en ? "Control how and when your vault locks on this device." : "Kasanın bu cihazda ne zaman kilitleneceğini ve biyometrik açılışı yönet."}</p>
              </div>
            </div>

            <DigestToggle />
            <div className="set-row">
              <div className="set-row-info">
                <strong>{v.t("set.autoLock")}</strong>
                <span>{en ? "Automatically lock vault after inactivity or keep unlocked until restart." : "Hareketsizlik sonrası otomatik kilitle veya bilgisayar yeniden başlayana kadar açık tut."}</span>
              </div>
              <select
                value={s.autoLockMode === "until_device_restart" || s.autoLockMode === "never" ? "until_device_restart" : String(s.autoLockMinutes)}
                onChange={(e) => {
                  if (e.target.value === "until_device_restart") {
                    v.setSettings({ ...s, autoLockMode: "until_device_restart", lockOnSleep: false });
                    return;
                  }
                  v.setSettings({ ...s, autoLockMode: "idle", autoLockMinutes: Number(e.target.value), lockOnSleep: true });
                }}
              >
                <option value="until_device_restart">{v.t("set.lockUntilRestart")}</option>
                <option value="1">{v.t("set.lock1")}</option>
                <option value="5">{v.t("set.lock5")}</option>
                <option value="15">{v.t("set.lock15")}</option>
                <option value="30">{v.t("set.lock30")}</option>
                <option value="60">{v.t("set.lock60")}</option>
                <option value="240">{v.t("set.lock240")}</option>
              </select>
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{v.t("set.lockOnSleep")}</strong>
                <span>{en ? "Lock immediately when the computer goes to sleep or screen locks." : "Bilgisayar uyku moduna geçtiğinde veya ekran kilitlendiğinde kasayı kilitle."}</span>
              </div>
              <ToggleSwitch
                checked={s.lockOnSleep}
                onChange={(next) => v.setSettings({ ...s, lockOnSleep: next })}
                label={v.t("set.lockOnSleep")}
              />
            </div>

            <BiometricSettingsRow active={active} en={en} />
          </section>

          {active && active.source === "local" && <PasswordSecurityCard account={active} />}
          {active && <CryptoV2SecurityCard account={active} />}
          {active && active.source !== "ekip" && active.source !== "demo" && <SecretKeyCard account={active} />}
          <OtherComputerGuide />

          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Copy size={16} /></span>
              <div>
                <h3>{en ? "Clipboard Auto-Clear" : "Pano Otomatik Temizleme"}</h3>
                <p>{en ? "Automatically wipe copied passwords and verification codes if unchanged." : "Kopyalanan şifre ve doğrulama kodlarını süre dolunca panodan otomatik temizler."}</p>
              </div>
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{en ? "Clear clipboard after" : "Panoyu temizleme süresi"}</strong>
                <span>{en ? "Only clears if the clipboard still holds the copied secret." : "Yalnızca panoda hâlâ kopyaladığın şifre varsa temizler; başka metinleri silmez."}</span>
              </div>
              <div className="seg" role="group" aria-label="Clipboard clear timeout">
                {clipOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={s.clipboardSeconds === opt.value ? "on" : ""}
                    onClick={() => v.setSettings({ ...s, clipboardSeconds: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{v.t("set.askPaste")}</strong>
                <span>{en ? "Show a confirmation dialog before copying secrets." : "Şifre kopyalamadan önce onay penceresi göster."}</span>
              </div>
              <ToggleSwitch
                checked={s.askBeforePaste}
                onChange={(next) => v.setSettings({ ...s, askBeforePaste: next })}
                label={v.t("set.askPaste")}
              />
            </div>
          </section>

          {/* v1.2.15: the old «PIN, 2FA & Mail ile Kurtarma» card was removed. The PIN duplicated the master
              password (which may itself be a short PIN) and Windows Hello; the 2FA setup showed its backup codes in a
              2-second toast (lock-out risk) and overwrote the vault settings; mail recovery is in the card above.
              A 2FA that was already switched on keeps working. */}
        </div>
      )}

      {section === "tray" && (
        <div className="set-grid">
          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Monitor size={16} /></span>
              <div>
                <h3>{en ? "Background & System Tray" : "Arka Plan & Sistem Tepsisi"}</h3>
                <p>{en ? "Keep 169 Password Manager ready in the Windows notification area like Sticky Password." : "Pencereyi kapatsan bile sağ alttaki sistem tepsisinde arka planda çalışmaya devam eder."}</p>
              </div>
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{ON_MAC ? (en ? "Start quietly in the menu bar when the Mac starts" : "Mac açılınca menü çubuğunda sessiz başlat") : (en ? "Start silently in system tray with Windows" : "Windows açılışında tepside sessiz başlat")}</strong>
                <span>{en ? "Launches minimized in the background without popping up a window until you click the tray or browser icon." : "Bilgisayar açıldığında pencere çıkarmadan sistem tepsisinde sessizce hazır bekler."}</span>
              </div>
              <ToggleSwitch
                checked={s.startOnBoot}
                onChange={(next) => v.setSettings({ ...s, startOnBoot: next })}
                label={v.t("set.boot")}
              />
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{en ? "Minimize to tray on close" : "Kapatınca sistem tepsisine küçült"}</strong>
                <span>{en ? "Clicking X hides the window to the tray. Right-click the tray icon and choose Quit to exit completely." : "X düğmesine basınca uygulama kapanmaz, sistem tepsisinde çalışır. Tamamen kapatmak için tepsi ikonuna sağ tıklayıp Çıkış Yap seçin."}</span>
              </div>
              <span className="pill personal">{en ? "Always Active" : "Her Zaman Aktif"}</span>
            </div>

            <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
              <div className="tray-preview">
                <span className="dot-locked" />
                <span>{en ? "Gray icon = Vault locked (click in browser to wake unlock)" : "Gri ikon = Kasa kilitli (tarayıcıda tıklayınca kilit ekranı açılır)"}</span>
              </div>
              <div className="tray-preview">
                <span className="dot-active" />
                <span>{en ? "Emerald icon = Vault unlocked & ready" : "Yeşil ikon = Kasa açık ve otomatik doldurmaya hazır"}</span>
              </div>
            </div>
          </section>
        </div>
      )}

      {section === "browsers" && hasPhoneBio() && <PhoneAutofillCard en={en} />}
      {section === "browsers" && (
        <div className="set-grid">
          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Globe size={16} /></span>
              <div>
                <h3>{en ? "Autofill Behavior" : "Otomatik Doldurma Tercihleri"}</h3>
                <p>{en ? "Control how logins, addresses, and cards fill across browsers." : "Tarayıcılarda şifre, adres ve kart doldurma davranışını özelleştir."}</p>
              </div>
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{v.t("set.autoLogin")}</strong>
                <span>{en ? "Show matching accounts directly inside login fields." : "Giriş alanlarında eşleşen hesapları doğrudan göster."}</span>
              </div>
              <ToggleSwitch checked={s.autoLoginAll} onChange={(next) => v.setSettings({ ...s, autoLoginAll: next })} label={v.t("set.autoLogin")} />
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{v.t("set.autofill")}</strong>
                <span>{en ? "Enable one-click identity and address autofill (TR / EN)." : "Kimlik ve adres bilgilerini TR / EN uyumlu tek tıkla doldur."}</span>
              </div>
              <ToggleSwitch checked={s.autofillAll} onChange={(next) => v.setSettings({ ...s, autofillAll: next })} label={v.t("set.autofill")} />
            </div>

            <div className="set-row">
              <div className="set-row-info">
                <strong>{v.t("set.autofillConfirm")}</strong>
                <span>{en ? "Require biometric confirmation before autofilling sensitive logins." : "Hassas hesapları doldurmadan önce biyometrik onay iste."}</span>
              </div>
              <select value={s.autofillConfirm} onChange={(e) => v.setSettings({ ...s, autofillConfirm: e.target.value as typeof s.autofillConfirm })}>
                <option value="instant">{v.t("set.autofillInstant")}</option>
                <option value="biometric_sensitive">{v.t("set.autofillSensitive")}</option>
                <option value="biometric_all">{v.t("set.autofillAll")}</option>
              </select>
            </div>
          </section>

          <section className="set-card">
            <ExtensionsView />
        <OtherComputerGuide />
          </section>
        </div>
      )}

      {section === "shortcuts" && <ShortcutsSettingsSection en={en} />}

      {section === "accounts" && (
        <div className="set-grid">
          {active && (
            <section className="set-card">
              <div className="set-card-head">
                <span className="badge-icon personal"><User size={16} /></span>
                <div>
                  <h3>{en ? "Active Account & Sync" : "Aktif Hesap & Eşitleme"}</h3>
                  <p>{active.user.email}</p>
                </div>
              </div>
              <AccountPanel account={active} />
              <div className="set-row">
                <div className="set-row-info">
                  <strong>{v.t("set.sync")}</strong>
                  <span>{en ? "Encrypted cloud sync across your devices." : "Cihazların arasında şifreli bulut eşitlemesi."}</span>
                </div>
                <select value={s.syncMode} onChange={(e) => v.setSettings({ ...s, syncMode: e.target.value as typeof s.syncMode })}>
                  <option value="cloud">{v.t("set.syncCloud")}</option>
                  <option value="wifi">{v.t("set.syncWifi")}</option>
                  <option value="manual">{v.t("set.syncManual")}</option>
                  <option value="off">{v.t("set.syncOff")}</option>
                </select>
              </div>
            </section>
          )}

          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Database size={16} /></span>
              <div>
                <h3>{en ? "Encrypted Backups" : "Şifreli Yedekler"}</h3>
                <p>{en ? "Create or restore local encrypted vault backups." : "Kasanın şifreli yedeğini al veya geri yükle."}</p>
              </div>
            </div>
            <BackupView />
          </section>

          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Sparkles size={16} /></span>
              <div>
                <h3>{en ? "Version & Updates" : "Sürüm & Güncellemeler"}</h3>
                <p>{en ? "Check for desktop installer and web updates." : "Masaüstü ve web güncellemelerini tek tıkla denetle."}</p>
              </div>
            </div>
            <AboutUpdates />
          </section>
        </div>
      )}

      {section === "advanced" && (
        <div className="set-grid">
          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><Keyboard size={16} /></span>
              <div>
                <h3>{v.t("set.hotkeys")}</h3>
                <p>{en ? "Shortcuts are edited in one place only: the Shortcuts tab." : "Kısayollar tek yerden düzenlenir: Kısayollar sekmesi."}</p>
              </div>
            </div>
            {/* v1.2.17: the old fixed list showed outdated keys — one editor only, in the Shortcuts tab */}
            <button type="button" className="ghost" data-testid="goto-shortcuts" onClick={() => setSection("shortcuts")}>
              <Keyboard size={15} />{en ? "Edit shortcuts" : "Kısayolları düzenle"}
            </button>
          </section>

          <section className="set-card">
            <div className="set-card-head">
              <span className="badge-icon personal"><SlidersHorizontal size={16} /></span>
              <div>
                <h3>{en ? "Ignored Sites & Trusted Domains" : "Yoksayılan & Güvenilen Siteler"}</h3>
                <p>{en ? "Fine-tune autofill exclusions and display scaling." : "Otomatik doldurma hariç tutmalarını ve arayüz ölçeğini ayarla."}</p>
              </div>
            </div>
            <label className="field">{v.t("set.ignoredSites")}<ListEditor values={s.ignoredSites} onChange={(ignoredSites) => v.setSettings({ ...s, ignoredSites })} /></label>
            <label className="field">{v.t("set.trusted")}<ListEditor values={s.trustedSites} onChange={(trustedSites) => v.setSettings({ ...s, trustedSites })} /></label>
            {/* v1.2.17: «Ölçek» was unclear — it is the text size of the whole app */}
            <div className="field">
              <span>{v.settings.lang === "en" ? "Text size" : "Yazı boyutu"}</span>
              <span className="muted" style={{ fontSize: 12 }}>{v.settings.lang === "en" ? "Makes all text and buttons in the app smaller or larger." : "Uygulamadaki tüm yazıları ve düğmeleri küçültür ya da büyütür."}</span>
              <div className="text-size-row" role="radiogroup" data-testid="text-size">
                {([[90, "Küçük", "Small"], [100, "Normal", "Normal"], [112, "Büyük", "Large"], [125, "Çok büyük", "Extra large"]] as const).map(([val, tr, enL]) => (
                  <button key={val} type="button" role="radio" aria-checked={Math.abs((s.scale || 100) - val) < 4} className={Math.abs((s.scale || 100) - val) < 4 ? "text-size-opt on" : "text-size-opt"} onClick={() => v.setSettings({ ...s, scale: val })}>
                    <span style={{ fontSize: `${(14.5 * val) / 100}px`, fontWeight: 700 }}>Aa</span>
                    <small>{v.settings.lang === "en" ? enL : tr}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="row" style={{ gap: 16 }}>
              <a href="https://pm.example.com/privacy" target="_blank" rel="noopener noreferrer">{v.t("set.privacy")}</a>
              <a href="https://pm.example.com/terms" target="_blank" rel="noopener noreferrer">{v.t("set.terms")}</a>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function AboutUpdates() {
  const v = useVault();
  const [version, setVersion] = useState("");
  useEffect(() => {
    void window.desktopBridge?.getVersion?.().then(setVersion).catch(() => undefined);
  }, []);
  return (
    <div className="stack">
      <p>{v.t("app.name")}</p>
      <p className="muted">{v.t("update.version")}: {version || WEB_BUILD_ID}</p>
      <button className="primary" onClick={() => window.dispatchEvent(new Event("pm169-check-updates"))}>{v.t("set.updates")}</button>
    </div>
  );
}

function ListEditor({ values, onChange }: { values: string[]; onChange: (next: string[]) => void }) {
  const v = useVault();
  const [text, setText] = useState("");
  return (
    <div className="stack">
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={v.t("set.mask")} />
      <button className="ghost" onClick={() => { if (text.trim()) onChange([...values, text.trim()]); setText(""); }}><Plus />{v.t("set.add")}</button>
      {values.map((value) => <button key={value} className="ghost" onClick={() => onChange(values.filter((row) => row !== value))}>{value} ×</button>)}
    </div>
  );
}

function PinSetter() {
  const v = useVault();
  const [pin, setPin] = useState("");
  return (
    <div className="row">
      <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder={v.t("auth.pin")} />
      <button className="ghost" onClick={() => v.active && void v.setPin(v.active, pin)}><Keyboard />{v.t("set.pinSet")}</button>
    </div>
  );
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function backupCodes(count: number, length = 8) {
  return Array.from({ length: count }, () => {
    let out = "";
    while (out.length < length) {
      // rejection sampling: 256 is a multiple of 32, so every byte maps evenly
      for (const b of crypto.getRandomValues(new Uint8Array(length))) {
        if (out.length < length) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
      }
    }
    return out;
  });
}

function TwoFactor() {
  const v = useVault();
  const account = v.accounts.find((row) => row.accountId === v.active && !row.locked);
  const [secret, setSecret] = useState("");
  if (!account?.vaultRaw || !account.token) return null;
  return (
    <div className="stack">
      <button className="ghost" onClick={() => setSecret(randomBase32())}><Fingerprint />{v.t("set.twofa")}</button>
      {secret && <p>{secret}</p>}
      <button className="primary" disabled={!secret.trim()} onClick={() => void (async () => {
        if (!secret.trim()) return;
        // v1.2.48: backup codes from the system's secure random source (8 characters, no look-alike letters).
        const codes = backupCodes(8);
        const hashes = await Promise.all(codes.map((code) => sha256Hex(code)));
        const key = await aesFromRaw(account.vaultRaw!);
        const box = await encryptJson(key, { totpSecret: secret, totpEnabled: true, backupHashes: hashes, masterChangedAt: new Date().toISOString() });
        await api("blobs/settings", { method: "PUT", token: account.token!, body: box });
        v.setToast({ text: codes.join(" ") });
        await v.refresh(account.user.email);
      })()}>{v.t("action.save")}</button>
    </div>
  );
}

function AccountPanel({ account }: { account: Account }) {
  const v = useVault();
  const [sure, setSure] = useState(false);
  const [password, setPassword] = useState("");
  return (
    <div className="stack">
      <div className="locked-account">
        <AccountGlyph account={account} />
        <div>
          <strong>{account.user.email}</strong>
          <div className="muted">{account.user.role || "member"} · {account.user.accountKind || "personal"}</div>
        </div>
      </div>
      {account.user.accountKind === "office" && <p className="muted">{v.t("office.shared")}</p>}
      {account.source !== "ekip" && <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={v.t("auth.master")} />}
      {account.source !== "ekip" && <button className="danger" data-testid="delete-account" disabled={!password || Boolean(v.busy)} onClick={() => {
        if (!sure) { setSure(true); return; }
        setSure(false);
        void v.deleteAccount(account.accountId, password).catch(() => undefined);
      }}><Trash2 />{v.t(sure ? "set.deleteSure" : "set.delete")}</button>}
      {account.source !== "ekip" && <p className="muted">{v.t("set.deleteHint")}</p>}
      <button className="ghost" onClick={() => void v.logout(account.accountId)}>{v.t("action.logout")}</button>
    </div>
  );
}

const MAC_DMG_URL = "https://github.com/your-org/your-releases-repo/releases/download/v1.2.66/169-Password-Manager-mac-arm64.dmg";

function EcoView() {
  const v = useVault();
  const lang = v.settings.lang;
  const channels: { title: string; body: string; href?: string }[] = [
    { title: "iOS App Store", body: "Capacitor iOS + Autofill" },
    { title: "Google Play", body: "Capacitor Android + AutofillService" },
    { title: "Microsoft Store", body: lang === "tr" ? "Windows · x64 (incelemede)" : "Windows · x64 (in review)" },
    { title: lang === "tr" ? "Windows bağımsız .exe" : "Windows standalone .exe", body: "NSIS + portable · x64 + arm64" },
    // v1.2.35: Mac ships as a signed, notarized .dmg on GitHub Releases (Mac App Store sandbox blocks the extension bridge).
    // Link the .dmg, never the .zip: third-party unarchivers mark extracted apps so macOS refuses to open them.
    { title: lang === "tr" ? "macOS (Apple imzalı .dmg)" : "macOS (Apple-signed .dmg)", body: "Apple Silicon arm64", href: MAC_DMG_URL },
    { title: lang === "tr" ? "Linux / NVIDIA DGX Spark" : "Linux / NVIDIA DGX Spark", body: "AppImage + deb · arm64 + x64" },
    { title: "Chrome / Edge / Opera / Brave / Vivaldi", body: "Chromium MV3" },
    { title: "Firefox / Tor Browser", body: "Gecko, Tor-safe" },
    { title: "Safari", body: "Safari Web Extension" },
  ];
  return (
    <div>
      <h2>{v.t("eco.title")}</h2>
      <p className="muted">{v.t("eco.body")}</p>
      <div className="eco-grid">
        {channels.map((channel) => (
          <article key={channel.title} className="eco-card">
            <span className="badge-icon personal"><MonitorSmartphone size={16} strokeWidth={1.75} /></span>
            <strong>{channel.title}</strong>
            <p className="muted">{channel.body}</p>
            {channel.href && <a className="ghost" href={channel.href} target="_blank" rel="noopener noreferrer">{lang === "tr" ? "İndir" : "Download"}</a>}
          </article>
        ))}
      </div>
    </div>
  );
}

// v1.2.15: browser passwords → vault. Chrome / Edge lock their saved passwords so other programs cannot read
// them; the browser's own «export» gives a file, we read it here, show only what is missing, then remind to delete it.
const BROWSER_STEPS: { id: string; name: string; addr: string; tr: string; en: string }[] = [
  { id: "chrome", name: "Google Chrome", addr: "chrome://password-manager/settings", tr: "Adres çubuğuna yapıştır → «Şifreleri dışa aktar» → İndir.", en: "Paste into the address bar → «Export passwords» → Download." },
  { id: "edge", name: "Microsoft Edge", addr: "edge://wallet/passwords", tr: "Adres çubuğuna yapıştır → sağ üstte ⋯ → «Şifreleri dışa aktar».", en: "Paste into the address bar → ⋯ at the top right → «Export passwords»." },
  { id: "opera", name: "Opera / Brave / Vivaldi", addr: "chrome://password-manager/settings", tr: "Chrome ile aynı: «Şifreleri dışa aktar».", en: "Same as Chrome: «Export passwords»." },
  { id: "firefox", name: "Mozilla Firefox", addr: "about:logins", tr: "Adres çubuğuna yapıştır → sağ üstte ⋯ → «Girişleri dışa aktar».", en: "Paste into the address bar → ⋯ at the top right → «Export logins»." },
];

function loginKey(e: EntryData) {
  const host = siteHost(e.url || "").replace(/^www\./, "").toLowerCase();
  return `${host}|${(primaryLogin(e)?.user || "").trim().toLowerCase()}`;
}

function BrowserPasswordsCard() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const target = v.accounts.find((a) => a.accountId === v.active && !a.locked && a.source !== "ekip") || v.accounts.find((a) => !a.locked && a.source !== "ekip");
  const [browser, setBrowser] = useState("chrome");
  const [rows, setRows] = useState<{ e: EntryData; state: "new" | "same" | "changed" }[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState(0);
  const step = BROWSER_STEPS.find((b) => b.id === browser) || BROWSER_STEPS[0];
  async function readFile(file: File) {
    if (!target) return;
    try {
      const text = await file.text();
      const parsed = parseImport(detectFormat(text, file.name), text, file.name).entries.filter((e) => e.kind === "web" || e.kind === "app");
      const have = new Map<string, string>();
      for (const it of target.items) if (!it.deletedAt) have.set(loginKey(it.data), entryPassword(it.data));
      const list = parsed.map((e) => {
        const k = loginKey(e);
        const pw = have.get(k);
        return { e, state: pw === undefined ? "new" as const : pw === entryPassword(e) ? "same" as const : "changed" as const };
      });
      setRows(list);
      setPicked(new Set(list.map((r, i) => (r.state === "new" ? i : -1)).filter((i) => i >= 0)));
      setDone(0);
    } catch {
      v.setToast({ text: v.t("import.failed"), tone: "error" });
    }
  }
  async function apply() {
    if (!target || !rows) return;
    const entries = rows.filter((_, i) => picked.has(i)).map((r) => r.e);
    setBusy(`0/${entries.length}`);
    try {
      const res = await v.importEntries(target.accountId, entries, (d, t) => setBusy(`${d}/${t}`));
      setDone(res.saved);
      setRows(null);
    } catch {
      v.setToast({ text: v.t("import.failed"), tone: "error" });
    } finally {
      setBusy("");
    }
  }
  const counts = rows ? { n: rows.filter((r) => r.state === "new").length, s: rows.filter((r) => r.state === "same").length, c: rows.filter((r) => r.state === "changed").length } : null;
  return (
    <section className="panel browser-import" data-testid="browser-import">
      <div className="brand"><span className="badge-icon personal"><Globe size={18} /></span><h3 style={{ margin: 0 }}>{en ? "Passwords saved in your browser" : "Tarayıcıda kayıtlı şifreler"}</h3></div>
      <p className="muted">{en
        ? "Browsers lock their saved passwords so other programs cannot read them. Let the browser save them to a file, choose that file here; only what is missing from your vault is offered."
        : "Tarayıcılar kayıtlı şifreleri başka programların okuyamayacağı şekilde kilitler. Tarayıcıya şifreleri bir dosyaya kaydettir, o dosyayı burada seç; yalnızca kasanda olmayanlar önerilir."}</p>
      {target && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{en ? `Will be added to: ${accountName(target)}` : `Eklenecek kasa: ${accountName(target)}`}</p>}
      <div className="browser-steps">
        <div className="seg" role="group">
          {BROWSER_STEPS.map((b) => <button key={b.id} type="button" className={browser === b.id ? "on" : ""} onClick={() => setBrowser(b.id)}>{b.name}</button>)}
        </div>
        <ol>
          <li>{en ? "Open the browser and paste this address:" : "Tarayıcıyı aç ve bu adresi yapıştır:"} <code>{step.addr}</code> <button type="button" className="iconbtn" title={en ? "Copy address" : "Adresi kopyala"} onClick={() => void navigator.clipboard.writeText(step.addr).then(() => v.setToast({ text: en ? "Address copied" : "Adres kopyalandı" }))}><Copy size={14} /></button></li>
          <li>{en ? step.en : step.tr} {en ? "Windows may ask for your PIN / Hello." : "Windows PIN / Hello isteyebilir."}</li>
          <li>{en ? "Choose the downloaded file (.csv):" : "İnen dosyayı (.csv) seç:"} <label className="ghost file-pick"><Upload size={14} />{en ? "Choose file" : "Dosyayı seç"}<input type="file" accept=".csv,text/csv" data-testid="browser-file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} /></label></li>
        </ol>
      </div>
      {rows && counts && (
        <>
          <p className="pill" style={{ width: "fit-content" }}>{en
            ? `${counts.n} new · ${counts.s} already in vault · ${counts.c} with a different password`
            : `${counts.n} yeni · ${counts.s} zaten kasada · ${counts.c} farklı şifreli`}</p>
          <div className="auto-cat-list" data-testid="browser-rows">
            {rows.map((r, i) => (
              <label key={i} className="title-row wifi-row">
                <input type="checkbox" checked={picked.has(i)} onChange={() => { const n = new Set(picked); if (n.has(i)) n.delete(i); else n.add(i); setPicked(n); }} />
                <Globe size={15} className="muted" />
                <span className="title-old" title={r.e.url}>{r.e.name || siteHost(r.e.url)} <span className="muted">· {primaryLogin(r.e)?.user || ""}</span></span>
                <span className="pill">{siteHost(r.e.url)}</span>
                {r.state !== "new" && <span className={`pill ${r.state === "changed" ? "warn" : ""}`}>{r.state === "same" ? (en ? "Already in vault" : "Zaten kasada") : (en ? "Different password" : "Şifresi farklı")}</span>}
              </label>
            ))}
          </div>
          {counts.c > 0 && <p className="muted" style={{ fontSize: 13 }}>{en ? "«Different password» ones are unticked: tick one only if the browser has the newer password (it is added as a separate record)." : "«Şifresi farklı» olanlar işaretsiz geldi: yalnızca tarayıcıdaki şifre daha yeniyse işaretle (ayrı kayıt olarak eklenir)."}</p>}
          <div className="row">
            <button type="button" className="primary" data-testid="browser-apply" disabled={!picked.size || !!busy || !target} onClick={() => void apply()}>
              {busy ? <><Loader2 className="spin" size={14} />{busy}</> : <><Check size={14} />{en ? `Add ${picked.size}` : `${picked.size} kaydı ekle`}</>}
            </button>
            <button type="button" className="ghost" disabled={!!busy} onClick={() => setRows(null)}>{v.t("action.cancel")}</button>
          </div>
        </>
      )}
      {done > 0 && (
        <div className="wifi-clean" data-testid="browser-cleanup">
          <strong>{en ? `${done} passwords added. Two last steps for safety:` : `${done} şifre eklendi. Güvenlik için son iki adım:`}</strong>
          <span>{en ? "1. Delete the downloaded .csv file and empty the Recycle Bin — it contains all passwords in plain text." : "1. İndirdiğin .csv dosyasını sil ve Geri Dönüşüm Kutusu'nu boşalt — içinde bütün şifreler açık yazıyla duruyor."}</span>
          <span>{en ? `2. Optional: in ${step.name} remove the saved passwords and turn off «Offer to save passwords», so only 169 keeps them.` : `2. İsteğe bağlı: ${step.name} içinde kayıtlı şifreleri sil ve «Şifreleri kaydetmeyi öner»i kapat; şifrelerin yalnızca 169'da dursun.`}</span>
        </div>
      )}
    </section>
  );
}

function ImportView() {
  const v = useVault();
  const [format, setFormat] = useState<ImportFormat>("sticky");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const active = v.accounts.find((a) => a.accountId === v.active && !a.locked);
  const activeJob = v.vaultJob && active && v.vaultJob.accountId === active.accountId ? v.vaultJob : null;
  const jobBusy = Boolean(activeJob);
  const busyHint = v.settings.lang === "en" ? "A background vault task is already running" : "Arka planda bir kasa işlemi sürüyor";
  const preview = useMemo(() => {
    if (!text.trim()) return null;
    try {
      const parsed = parseImport(format, text, filename);
      const accounts = parsed.entries.filter((item) => item.kind === "web" || item.kind === "app").length;
      const folders = new Set(parsed.entries.map((item) => item.fields.importedFolder).filter(Boolean)).size;
      const notes = parsed.entries.filter((item) => item.kind === "memo").length;
      return { count: parsed.entries.length, accounts, folders, notes };
    } catch {
      return { count: 0, accounts: 0, folders: 0, notes: 0 };
    }
  }, [text, format, filename]);
  const dupes = active ? v.duplicateCount(active.accountId) : 0;
  async function runImport() {
    if (!active || jobBusy) return;
    try {
      const parsed = parseImport(format, text, filename);
      if (!parsed.entries.length) {
        v.setToast({ text: v.t("import.previewEmpty", { file: filename || "dosya" }), tone: "error" });
        return;
      }
      const result = await v.importEntries(active.accountId, parsed.entries);
      const done = v.t("import.done", { n: result.saved });
      v.setToast({ text: result.skipped ? `${done} ${v.t("import.skipped", { n: result.skipped })}` : done });
    } catch {
      v.setToast({ text: v.t("import.failed"), tone: "error" });
    }
  }
  return (
    <div className="stack">
      <div className="brand"><span className="badge-icon personal"><Upload size={18} strokeWidth={1.75} /></span><h2 style={{ margin: 0 }}>{v.t("nav.import")}</h2></div>
      <BrowserPasswordsCard />
      <select data-testid="import-format-select" value={format} onChange={(e) => setFormat(e.target.value as ImportFormat)} disabled={jobBusy}>
        {IMPORT_FORMATS.map((item) => (
          <option key={item} value={item}>
            {v.settings.lang === "en" ? IMPORT_FORMAT_LABELS[item].en : IMPORT_FORMAT_LABELS[item].tr}
          </option>
        ))}
      </select>
      {format === "sticky" && <p className="muted">{v.t("import.stickyHint")}</p>}
      <input type="file" disabled={jobBusy} accept=".xml,.json,.csv,.txt,text/plain,text/csv,application/json,text/xml" onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setFilename(file.name);
        if (file.name.toLowerCase().includes("sticky") || /\.(xml|json|csv|txt)$/i.test(file.name)) setFormat("sticky");
        void file.text().then(setText).catch(() => v.setToast({ text: v.t("import.failed"), tone: "error" }));
      }} />
      <textarea value={text} disabled={jobBusy} onChange={(e) => setText(e.target.value)} rows={8} />
      {preview && (
        <p className={preview.count ? "pill" : "muted"}>
          {preview.count
            ? v.t("import.preview", { file: filename || "metin", accounts: preview.accounts, folders: preview.folders, notes: preview.notes })
            : v.t("import.previewEmpty", { file: filename || "metin" })}
        </p>
      )}
      {activeJob && (
        <>
          <p>{activeJob.label}</p>
          <div className="update-progress" aria-valuemin={0} aria-valuemax={activeJob.total || 1} aria-valuenow={activeJob.done}>
            <span style={{ width: `${vaultJobPercent(activeJob)}%` }} />
          </div>
        </>
      )}
      <button className="primary" title={jobBusy ? busyHint : undefined} disabled={jobBusy || !active || !preview?.count} onClick={() => void runImport()}><Upload />{jobBusy ? activeJob?.label : v.t("import.run")}</button>
      <p className="muted">{dupes ? v.t("import.dupes", { n: dupes }) : v.t("import.dupesNone")}</p>
      <div className="row">
        <button className="ghost" title={jobBusy ? busyHint : undefined} disabled={jobBusy || !active || !dupes} onClick={() => void (async () => {
          if (!active || jobBusy) return;
          try {
            const removed = await v.removeDuplicates(active.accountId);
            v.setToast({ text: v.t("import.dupesDone", { n: removed }) });
          } catch {
            v.setToast({ text: v.t("err.generic"), tone: "error" });
          }
        })()}>{v.t("import.dupesClear")}</button>
        <button className="danger" data-testid="clear-vault-btn" title={jobBusy ? busyHint : undefined} disabled={jobBusy || !active} onClick={() => setConfirmClear(true)}>{v.t("import.clearVault")}</button>
      </div>
      {confirmClear && (
        <div className="stack">
          <p>{v.t("import.clearAsk")}</p>
          <div className="row">
            <button className="danger" data-testid="clear-vault-confirm-btn" title={jobBusy ? busyHint : undefined} disabled={jobBusy} onClick={() => void (async () => {
              if (!active || jobBusy) return;
              setConfirmClear(false);
              try {
                const removed = await v.clearVaultItems(active.accountId);
                v.setToast({ text: v.t("import.clearDone", { n: removed }) });
              } catch {
                v.setToast({ text: v.t("err.generic"), tone: "error" });
              }
            })()}>{v.t("import.clearYes")}</button>
            <button className="ghost" disabled={jobBusy} onClick={() => setConfirmClear(false)}>{v.t("action.cancel")}</button>
          </div>
        </div>
      )}
      {/* v1.2.11: office passwords leave the app only through the admin (the owner). Office mails / Ekip accounts of others cannot export. */}
      {!canExportAccount(active) ? (
        <p className="muted export-locked" data-testid="export-locked"><Lock size={14} />{v.settings.lang === "en"
          ? "Office passwords can only be exported by the administrator."
          : "Ofis şifrelerini yalnızca yönetici dışa aktarabilir. Bu hesapla dışa aktarma kapalı."}</p>
      ) : (
      <ExportCsvButton active={active} jobBusy={jobBusy} />
      )}
      <p className="muted">{v.t("export.warn")}</p>
    </div>
  );
}

/** v1.2.48: every password leaves as plain text in a CSV, so the owner is confirmed first
 *  (Windows Hello / Touch ID / phone biometrics, or the master password when none is set up). */
function ExportCsvButton({ active, jobBusy }: { active?: Account | null; jobBusy: boolean }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [ask, setAsk] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  function download() {
    if (!active) return;
    if (!canExportAccount(active)) return;
    const rows = [["name", "url", "user", "pass"]];
    for (const item of active.items || []) rows.push([item.data.name, item.data.url, primaryLogin(item.data)?.user || "", itemSecret(item)]);
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "169-export.csv";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  async function confirm(password?: string) {
    if (!active) return;
    setBusy(true);
    setErr("");
    try {
      await v.confirmOwner(active.user.email, password);
      setAsk(false);
      setPw("");
      download();
    } catch (error) {
      const code = error instanceof Error ? error.message : "generic";
      if (password === undefined && (code === "biometric_unenrolled" || code === "biometric_unavailable")) { setAsk(true); return; }
      setAsk(true);
      setErr(code === "bad_password" ? (en ? "Wrong master password." : "Ana şifre yanlış.") : (en ? "Could not confirm it is you." : "Kimliğin doğrulanamadı."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack" data-testid="export-csv">
      <button className="ghost" data-testid="export-csv-btn" disabled={jobBusy || busy || !active} onClick={() => void confirm()}>
        {busy ? <Loader2 className="spin" size={15} /> : <Download />}{v.t("export.csv")}
      </button>
      {ask && (
        <form className="row" data-testid="export-csv-ask" onSubmit={(e) => { e.preventDefault(); if (pw) void confirm(pw); }}>
          <div className="input-wrap"><Lock /><input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder={en ? "Master password to export" : "Dışa aktarmak için ana şifre"} aria-label={en ? "Master password" : "Ana şifre"} /></div>
          <button className="primary" type="submit" disabled={!pw || busy}>{en ? "Confirm" : "Onayla"}</button>
          <button className="ghost" type="button" onClick={() => { setAsk(false); setPw(""); setErr(""); }}>{v.t("action.cancel")}</button>
        </form>
      )}
      {err && <p className="muted small" role="alert" style={{ color: "var(--danger, #f87171)" }}>{err}</p>}
    </div>
  );
}

/** v1.2.11: personal vaults export freely; office (Ekip / office mails) only for the admin. */
export function canExportAccount(account?: { source?: string; user: { email: string } } | null) {
  if (!account) return false;
  const email = account.user.email.toLowerCase();
  if ((EKIP_OFFICE_EMAILS as readonly string[]).includes(email)) return false;
  if (account.source === "ekip") return email === EKIP_ADMIN_EMAIL;
  return true;
}

function ShareView() {
  const v = useVault();
  const [email, setEmail] = useState("");
  const items = v.accounts.flatMap((a) => a.locked ? [] : a.items.filter((item) => !item.deletedAt));
  return (
    <div className="stack">
      <h2>{v.t("nav.share")}</h2>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder={v.t("share.email")} />
      {items.map((item) => (
        <div key={item.id} className="item">
          <ItemGlyph item={item} />
          <div><strong>{item.data.name}</strong><div className="muted">{item.acl.map((row) => `${row.email} ${row.permission}`).join(", ")}</div></div>
          <div className="row">
            <button className="ghost" onClick={() => void v.shareItem(item, email, "view")}>{v.t("share.view")}</button>
            <button className="ghost" onClick={() => void v.shareItem(item, email, "edit")}>{v.t("share.edit")}</button>
            <button className="ghost" onClick={() => void v.revokeShare(item, email)}>{v.t("share.revoke")}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function EmergencyView() {
  const v = useVault();
  const account = v.accounts.find((a) => a.accountId === v.active && a.token && !a.locked);
  const [email, setEmail] = useState("");
  const [rows, setRows] = useState<{ owned: { id: string; contactEmail: string; status: string }[]; incoming: { id: string; ownerEmail: string; status: string }[] }>({ owned: [], incoming: [] });
  useEffect(() => {
    if (!account?.token) return;
    void api<typeof rows>("emergency", { token: account.token }).then(setRows).catch(() => undefined);
  }, [account?.token]);
  return (
    <div className="stack">
      <h2>{v.t("nav.emergency")}</h2>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder={v.t("share.email")} />
      <button className="primary" onClick={() => account?.token && void api("emergency", { token: account.token, body: { contactEmail: email, waitHours: 24 } })}><LifeBuoy />{v.t("nav.emergency")}</button>
      {rows.owned.map((row) => <p key={row.id}>{row.contactEmail} · {row.status}</p>)}
      {rows.incoming.map((row) => (
        <button key={row.id} className="ghost" onClick={() => account?.token && void api(`emergency/${row.id}/request`, { token: account.token, body: {} })}>{row.ownerEmail} · {v.t("em.request")}</button>
      ))}
      {account && (
        <div className="panel" style={{ padding: 14, borderRadius: 14, marginTop: 8 }}>
          <h3 style={{ margin: "0 0 6px" }}>{v.settings.lang === "en" ? "Entries Included in Emergency Access" : "Acil Erişime Dahil Kayıtlar"}</h3>
          <p className="muted" style={{ margin: "0 0 12px" }}>
            {v.settings.lang === "en"
              ? "Choose which vault items trusted emergency contacts can access if an emergency request is approved."
              : "Acil durum talebi onaylandığında güvendiğin kişinin görebileceği kritik kayıtları buradan seçebilirsin."}
          </p>
          <div className="stack" style={{ gap: 6, maxHeight: 320, overflowY: "auto" }}>
            {account.items.filter((i) => !i.deletedAt).slice(0, 60).map((item) => (
              <label key={item.id} className="row" style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid var(--line)" }}>
                <input
                  type="checkbox"
                  checked={item.data.includeEmergency !== false}
                  onChange={(e) => void v.saveItem(account.accountId, { ...item.data, includeEmergency: e.target.checked }, item)}
                />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {item.data.name || "(adsız)"}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function BackupView() {
  const v = useVault();
  const activeAccount = v.accounts.find((a) => a.accountId === v.active && !a.locked) || v.accounts.find((a) => !a.locked) || null;
  return (
    <div className="stack">
      <h2>{v.t("nav.backups")}</h2>
      {activeAccount && <OfflineBackupsCard account={activeAccount} />}
      <SnapshotsPanel />
    </div>
  );
}

function ConnectView() {
  const v = useVault();
  const account = v.accounts.find((a) => a.accountId === v.active && a.token && a.vaultRaw && !a.locked);
  const [code, setCode] = useState("");
  const [claim, setClaim] = useState("");
  return (
    <div className="stack">
      <h2>{v.t("nav.connect")}</h2>
      <button className="primary" onClick={() => void (async () => {
        if (!account?.token || !account.vaultRaw) return;
        const key = await aesFromRaw(account.vaultRaw);
        const box = await encryptJson(key, { email: account.user.email });
        const made = await api<{ code: string }>("handoff", { token: account.token, body: box });
        setCode(made.code);
      })()}><Link2 />{v.t("qr.make")}</button>
      {code && <p>{code}</p>}
      <input value={claim} onChange={(e) => setClaim(e.target.value)} />
      <button className="ghost" onClick={() => account?.token && void api("handoff/claim", { token: account.token, body: { code: claim } })}>{v.t("qr.claim")}</button>
    </div>
  );
}

function AuditView() {
  const v = useVault();
  const account = v.accounts.find((a) => a.accountId === v.active && a.token);
  const [events, setEvents] = useState<{ id: string; type: string; detail: string; createdAt: string | null }[]>([]);
  useEffect(() => {
    if (!account?.token) return;
    void api<{ events: typeof events }>("audit", { token: account.token }).then((data) => setEvents(data.events));
  }, [account?.token]);
  return <div className="stack"><h2>{v.t("nav.audit")}</h2>{events.map((event) => <p key={event.id}>{event.createdAt} · {event.type} {event.detail}</p>)}</div>;
}

// v1.2.45: beta requests from the first screen («Davet kodum yok — beta için başvur»). Approve = personal member.
function AccessRequestsCard({ token }: { token: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [rows, setRows] = useState<{ email: string; name: string; note: string; platform: string; createdAt: string }[]>([]);
  const [busy, setBusy] = useState("");
  const [approved, setApproved] = useState<{ email: string; name: string; code: string } | null>(null);
  const reload = useCallback(async () => {
    const data = await api<{ requests: typeof rows }>("access-requests", { token });
    setRows(data.requests);
  }, [token]);
  useEffect(() => { void reload().catch(() => undefined); }, [reload]);
  async function decide(row: (typeof rows)[number], approve: boolean) {
    setBusy(row.email);
    try {
      // Approve = a fresh one-time invite code for this person (7 days), then the request leaves the list.
      let code = "";
      if (approve) {
        code = generateInviteCode();
        await api("invites", { token, body: { code, note: (row.name || row.email).slice(0, 60) } });
      }
      await api("access-requests", { token, body: { email: row.email, approve } });
      if (approve) setApproved({ email: row.email, name: row.name, code });
      v.setToast({ text: approve ? (en ? "Approved — send the invite code" : "Onaylandı — davet kodunu gönder") : (en ? "Request removed" : "Başvuru silindi") });
      await reload();
    } catch {
      v.setToast({ text: v.t("err.generic"), tone: "error" });
    } finally {
      setBusy("");
    }
  }
  const when = (iso: string) => (iso ? new Date(iso).toLocaleString(en ? "en-GB" : "tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "");
  const place = (p: string) => (p === "desktop" ? (en ? "computer app" : "bilgisayar uygulaması") : p === "phone" ? (en ? "phone" : "telefon") : "web");
  const message = (row: { name: string; code: string }) => `${row.name ? (en ? `Hi ${row.name},\n` : `Merhaba ${row.name},\n`) : ""}${en ? "your request is approved. " : "başvurun onaylandı. "}${inviteMessage(row.code, en)}`;
  const mail = (row: { email: string; name: string; code: string }) =>
    `mailto:${row.email}?subject=${encodeURIComponent(en ? "169 Password Manager — your invite code" : "169 Password Manager — davet kodun")}&body=${encodeURIComponent(message(row))}`;
  return (
    <section className="panel invite-card" data-testid="access-requests">
      <div className="brand">
        <span className="badge-icon personal"><Send size={18} /></span>
        <h3 style={{ margin: 0 }}>{en ? "Beta requests" : "Beta başvuruları"}</h3>
        {rows.length > 0 && <span className="pill warn" data-testid="access-count">{rows.length}</span>}
      </div>
      <p className="muted">{en
        ? "People without an invite code apply from the first screen with their name, e-mail and a note. Approve to create a one-time invite code and send it to them; with it they sign up with any e-mail. Nobody has verified the address yet: someone may have typed another person's e-mail, so do not approve people you do not know. At most 30 requests a day."
        : "Davet kodu olmayanlar ilk ekrandan adını, e-postasını ve kısa bir not bırakır. Onaylarsan tek kullanımlık davet kodu üretilir; e-postayla gönderirsin, kişi o kodla her adresle kayıt olur. Adresi kimse doğrulamadı: başkası birinin adresini yazmış olabilir, tanımadığını onaylama. Günde en çok 30 başvuru alınır."}</p>
      {approved && (
        <div className="invite-fresh" data-testid="access-approved">
          <span className="muted">{en ? `${approved.email} is approved. Their invite code — shown only now:` : `${approved.email} onaylandı. Davet kodu — yalnızca şimdi görünür:`}</span>
          <strong className="mono invite-code" data-testid="access-code">{approved.code}</strong>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <a className="primary btn-link" href={mail(approved)}><Mail size={14} />{en ? "Send e-mail" : "E-postayla haber ver"}</a>
            <button type="button" className="ghost" onClick={() => void navigator.clipboard.writeText(message(approved)).then(() => v.setToast({ text: en ? "Message copied" : "Mesaj kopyalandı" }))}><Copy size={14} />{en ? "Copy message" : "Mesajı kopyala"}</button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="muted" style={{ margin: 0 }} data-testid="access-empty">{en ? "No requests waiting." : "Bekleyen başvuru yok."}</p>
      ) : (
        <div className="invite-list">
          {rows.map((r) => (
            <div key={r.email} className="invite-row access-row" data-testid="access-row">
              <span className="item-meta">
                <strong>{r.name || r.email}</strong>
                <span className="muted">{r.email} · {when(r.createdAt)} · {place(r.platform)}</span>
                <span className="pill warn access-unverified" data-testid="access-unverified" title={en ? "Anyone can type any address. Approve only people you know: the code goes to this address." : "Herkes istediği adresi yazabilir. Yalnız tanıdığın kişileri onayla: kod bu adrese gider."}>{en ? "E-mail not verified" : "E-posta doğrulanmadı"}</span>
                {r.note && <span className="access-note">{r.note}</span>}
              </span>
              <button type="button" className="primary" disabled={Boolean(busy)} onClick={() => void decide(r, true)} data-testid="access-approve">
                {busy === r.email ? <Loader2 className="spin" size={14} /> : <Check size={14} />}{en ? "Approve" : "Onayla"}
              </button>
              <button type="button" className="ghost" disabled={Boolean(busy)} onClick={() => void decide(r, false)} data-testid="access-reject">{en ? "Reject" : "Reddet"}</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// v1.2.17: invite codes — the invited person creates their own account; no need to add their e-mail here.
function InviteCodesCard({ token }: { token: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [rows, setRows] = useState<{ id: string; note: string; createdAt: string; expiresAt: string; used: boolean; usedBy: string; usedAt: string }[]>([]);
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState<{ code: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    const data = await api<{ invites: typeof rows }>("invites", { token });
    // v1.2.45: a used code has done its job (the person is a member now, see the member list): it leaves the list
    // by itself. Only codes still waiting (or expired, to delete) stay here.
    const used = data.invites.filter((r) => r.used);
    setRows(data.invites.filter((r) => !r.used));
    for (const r of used) void api("invites", { method: "DELETE", token, body: { id: r.id } }).catch(() => undefined);
  }, [token]);
  useEffect(() => { void reload().catch(() => undefined); }, [reload]);
  async function create() {
    setBusy(true);
    try {
      const code = generateInviteCode();
      await api("invites", { token, body: { code, note: note.trim() } });
      setFresh({ code, note: note.trim() });
      setNote("");
      await reload();
    } catch {
      v.setToast({ text: v.t("err.generic"), tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString(en ? "en-GB" : "tr-TR") : "");
  const copy = (text: string, msg: string) => void navigator.clipboard.writeText(text).then(() => v.setToast({ text: msg }));
  return (
    <section className="panel invite-card" data-testid="invite-card">
      <div className="brand"><span className="badge-icon personal"><Ticket size={18} /></span><h3 style={{ margin: 0 }}>{en ? "Invite codes" : "Davet kodları"}</h3></div>
      <p className="muted">{en
        ? "Create a one-time code and send it. The person opens 169, chooses «I have an invite code», signs up with any e-mail (Gmail, iCloud, Outlook, Yahoo…) or with Google and creates their own vault. The code works once, for 7 days; after that their account stays active. Their vault is theirs alone."
        : "Tek kullanımlık bir kod üret ve gönder. Kişi 169'u açar, «Davet kodum var»ı seçer, herhangi bir e-postayla (Gmail, iCloud, Outlook, Yahoo…) ya da Google ile kayıt olur ve kendi kasasını oluşturur. Kod bir kez ve 7 gün geçerli; sonra hesabı kalıcı olarak aktif kalır. Kasası yalnızca kendisinindir."}</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <input className="input" style={{ flex: "1 1 220px" }} value={note} maxLength={60} onChange={(e) => setNote(e.target.value)} placeholder={en ? "Who is it for? (e.g. my brother)" : "Kimin için? (örn. kardeşim)"} data-testid="invite-note" />
        <button type="button" className="primary" disabled={busy} onClick={() => void create()} data-testid="invite-create">{busy ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}{en ? "Create invite code" : "Davet kodu oluştur"}</button>
      </div>
      {fresh && (
        <div className="invite-fresh" data-testid="invite-fresh">
          <span className="muted">{fresh.note ? (en ? `Code for ${fresh.note} — shown only now:` : `${fresh.note} için kod — yalnızca şimdi görünür:`) : (en ? "New code — shown only now:" : "Yeni kod — yalnızca şimdi görünür:")}</span>
          <strong className="mono invite-code" data-testid="invite-code">{fresh.code}</strong>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="ghost" onClick={() => copy(fresh.code, en ? "Code copied" : "Kod kopyalandı")}><Copy size={14} />{en ? "Copy code" : "Kodu kopyala"}</button>
            <button type="button" className="primary" onClick={() => copy(inviteMessage(fresh.code, en), en ? "Message copied — paste it into WhatsApp" : "Mesaj kopyalandı — WhatsApp'a yapıştır")} data-testid="invite-copy-msg"><Share2 size={14} />{en ? "Copy ready message" : "Hazır mesajı kopyala"}</button>
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <div className="invite-list">
          {rows.map((r) => {
            const expired = !r.used && r.expiresAt && Date.parse(r.expiresAt) < Date.now();
            return (
              <div key={r.id} className="invite-row" data-testid="invite-row">
                <span className="item-meta"><strong>{r.note || (en ? "Invite" : "Davet")}</strong><span className="muted">{en ? `Created ${day(r.createdAt)}` : `Oluşturma ${day(r.createdAt)}`}{!r.used && !expired ? (en ? ` · valid until ${day(r.expiresAt)}` : ` · ${day(r.expiresAt)} tarihine kadar geçerli`) : ""}</span></span>
                {r.used ? <span className="pill open">{en ? `Used by ${r.usedBy}` : `Kullanıldı · ${r.usedBy}`}</span> : expired ? <span className="pill warn">{en ? "Expired" : "Süresi doldu"}</span> : <span className="pill">{en ? "Waiting" : "Bekliyor"}</span>}
                <button type="button" className="iconbtn" title={r.used ? (en ? "Remove from list" : "Listeden kaldır") : (en ? "Cancel this code" : "Bu kodu iptal et")} onClick={() => void api("invites", { method: "DELETE", token, body: { id: r.id } }).then(reload).catch(() => undefined)}><Trash2 size={15} /></button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AdminView() {
  const v = useVault();
  const account = v.accounts.find((row) => row.accountId === v.active && row.token && !row.locked && row.user.role === "admin")
    || v.accounts.find((row) => row.token && !row.locked && row.user.role === "admin");
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [canSetRoles, setCanSetRoles] = useState(false);
  const failed = () => v.setToast({ text: v.t("err.generic"), tone: "error" });
  async function reload() {
    if (!account?.token) return;
    const data = await api<{ members: typeof members; restrictSignup: boolean; canSetRoles?: boolean }>("office/members", { token: account.token });
    setMembers(data.members);
    setCanSetRoles(data.canSetRoles === true);
  }
  useEffect(() => { void reload().catch(() => undefined); }, [account?.token]);
  if (!account?.token) return <p className="muted">{v.t("admin.zk")}</p>;
  return (
    <div className="stack">
      <div className="brand"><span className="badge-icon office"><Users size={18} strokeWidth={1.75} /></span><h2 style={{ margin: 0 }}>{v.t("admin.title")}</h2></div>
      <p className="muted">{v.t("admin.zk")}</p>
      <p className="muted">{v.t("admin.restrict")}</p>
      <AccessRequestsCard token={account.token} />
      <InviteCodesCard token={account.token} />
      <AdminMembers
        t={v.t}
        members={members}
        onAdd={(row) => api("office/members", { token: account.token!, body: row }).then(() => reload()).catch(failed)}
        onToggle={(member) => void api("office/members", { method: "PATCH", token: account.token!, body: { email: member.email, disabled: !member.disabled } }).then(() => reload()).catch(failed)}
        onRemove={(member) => void api("office/members", { method: "DELETE", token: account.token!, body: { email: member.email } }).then(() => reload()).catch(failed)}
        canSetRoles={canSetRoles}
        onRole={(member, role) => void api("office/members", { method: "PATCH", token: account.token!, body: { email: member.email, role } })
          .then(() => { v.setToast({ text: v.t(role === "admin" ? "admin.madeAdmin" : "admin.madeMember") }); return reload(); }).catch(failed)}
      />
    </div>
  );
}

type AdminMember = { email: string; role: string; accountKind: string; disabled: boolean; registered: boolean; owner?: boolean };
/** Allowed e-mails: the add form and the list. Each row stacks on a narrow screen. */
export function AdminMembers({ t, members, onAdd, onToggle, onRemove, canSetRoles = false, onRole }: {
  t: ReturnType<typeof useVault>["t"];
  members: AdminMember[];
  onAdd: (row: { email: string; role: string; accountKind: string }) => Promise<unknown>;
  onToggle: (member: AdminMember) => void;
  onRemove: (member: AdminMember) => void;
  /** v1.2.46: only the three owners make or unmake admins */
  canSetRoles?: boolean;
  onRole?: (member: AdminMember, role: "admin" | "member") => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [kind, setKind] = useState("personal");
  return (
    <>
      <form className="admin-add" onSubmit={(e) => { e.preventDefault(); if (email.trim()) void onAdd({ email: email.trim(), role, accountKind: kind }).then(() => setEmail("")); }}>
        <input type="email" autoCapitalize="none" autoCorrect="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("auth.email")} aria-label={t("auth.email")} />
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label={t("admin.roleMember")}>
          <option value="member">{t("admin.roleMember")}</option>
          {canSetRoles && <option value="admin">{t("admin.roleAdmin")}</option>}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t("admin.kindPersonal")}>
          <option value="personal">{t("admin.kindPersonal")}</option>
          <option value="office">{t("admin.kindOffice")}</option>
        </select>
        <button type="submit" className="primary"><Plus size={16} />{t("admin.add")}</button>
      </form>
      <div className="admin-table">
        {members.map((member) => {
          const office = member.accountKind === "office";
          return (
            <div key={member.email} className="member-row" data-testid="member-row">
              <span className={`badge-icon ${office ? "office" : "personal"}`}>
                {office ? <Building2 size={16} strokeWidth={1.75} /> : <User size={16} strokeWidth={1.75} />}
              </span>
              <div className="member-main">
                <strong>{member.email}</strong>
                <div className="member-tags">
                  <span className={`pill ${office ? "office" : "personal"}`}>{t(member.role === "admin" ? "admin.roleAdmin" : "admin.roleMember")} · {t(office ? "admin.kindOffice" : "admin.kindPersonal")}</span>
                  <span className="pill">{t(member.registered ? "admin.registered" : "admin.pending")}</span>
                  {member.disabled && <span className="pill lock">{t("admin.disabled")}</span>}
                  {member.owner && <span className="pill" data-testid="member-owner">{t("admin.owner")}</span>}
                </div>
              </div>
              {member.owner ? (
                <div className="member-acts"><span className="muted" style={{ fontSize: 13 }}>{t("admin.ownerFixed")}</span></div>
              ) : (
                <div className="member-acts">
                  {canSetRoles && onRole && (member.role === "admin"
                    ? <button type="button" className="ghost" data-testid="member-make-member" onClick={() => onRole(member, "member")}><User size={15} />{t("admin.makeMember")}</button>
                    : <button type="button" className="ghost" data-testid="member-make-admin" onClick={() => onRole(member, "admin")}><ShieldCheck size={15} />{t("admin.makeAdmin")}</button>)}
                  {(canSetRoles || member.role !== "admin") && <>
                    <button type="button" className="ghost" onClick={() => onToggle(member)}>{t(member.disabled ? "admin.enable" : "admin.disable")}</button>
                    <button type="button" className="danger" onClick={() => onRemove(member)}><Trash2 size={15} />{t("admin.remove")}</button>
                  </>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function TeamView() {
  const v = useVault();
  const account = v.accounts.find((a) => a.accountId === v.active && a.token && !a.locked);
  const [name, setName] = useState("");
  const [requests, setRequests] = useState<{ id: string; email: string }[]>([]);
  const [confirmCodes, setConfirmCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    void v.reloadTeams();
    if (!account?.token) return;
    void api<{ requests: typeof requests }>("reset-requests", { token: account.token }).then((data) => setRequests(data.requests)).catch(() => undefined);
  }, [account?.token]);
  return (
    <div className="stack">
      <h2>{v.t("nav.teams")}</h2>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <button className="primary" onClick={() => account?.token && void api("teams", { token: account.token, body: { name } }).then(() => v.reloadTeams())}><Plus />{v.t("action.add")}</button>
      {v.teams.map((team) => <p key={team.id}>{team.name} · {team.members.map((m) => `${m.email} (${m.role})`).join(", ")}</p>)}
      {requests.map((row) => (
        <div key={row.id} className="row">
          <span>{row.email}</span>
          <input value={confirmCodes[row.id] || ""} onChange={(e) => setConfirmCodes((prev) => ({ ...prev, [row.id]: e.target.value }))} placeholder={v.t("reset.confirm")} />
          <button className="ghost" onClick={() => account?.token && void api(`reset-requests/${row.id}/approve`, { token: account.token, body: { confirmCode: confirmCodes[row.id] || "" } }).then(() => v.reloadTeams())}>{v.t("em.approve")}</button>
        </div>
      ))}
    </div>
  );
}

function GeneratorPanel() {
  const v = useVault();
  const [opts, setOpts] = useState<GenOptions>(DEFAULT_GEN);
  const [value, setValue] = useState(() => generatePassword(DEFAULT_GEN).password);
  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <div className="brand"><span className="badge-icon personal"><KeyRound size={18} strokeWidth={1.75} /></span><h2 style={{ margin: 0 }}>{v.t("nav.generator")}</h2></div>
      <div className="gen-value">{value}</div>
      <label className="field">{v.t("gen.length")}<input type="range" min={4} max={99} value={opts.length} onChange={(e) => setOpts({ ...opts, length: Number(e.target.value) })} /></label>
      <label className="row"><input type="checkbox" checked={opts.symbols} onChange={(e) => setOpts({ ...opts, symbols: e.target.checked })} />{v.t("gen.symbols")}</label>
      <label className="row"><input type="checkbox" checked={opts.passphrase} onChange={(e) => setOpts({ ...opts, passphrase: e.target.checked })} />{v.t("gen.phrase")}</label>
      <div className="row">
        <button className="primary" onClick={() => { const next = generatePassword(opts).password; setValue(next); v.pushHistory(next); }}><KeyRound />{v.t("action.generate")}</button>
        <button className="ghost" onClick={() => void v.copySecret(value)}><Copy />{v.t("action.copy")}</button>
      </div>
      <div className="muted">{v.genHistory.join(" · ")}</div>
    </div>
  );
}

function GeneratorModal({ onClose }: { onClose: () => void }) {
  const v = useVault();
  return (
    <div className="modal-back">
      <div className="modal stack">
        <GeneratorPanel />
        <button className="ghost" onClick={onClose}>{v.t("action.cancel")}</button>
      </div>
    </div>
  );
}

// v1.2.15: words in a window title that say nothing about the site (browser names, tabs…).
const PALETTE_NOISE = new Set(["google", "chrome", "microsoft", "edge", "mozilla", "firefox", "opera", "brave", "vivaldi", "safari", "yeni", "sekme", "new", "tab", "and", "more", "pages", "sayfa", "profile", "profil", "personal", "kişisel", "work", "iş", "giriş", "login", "sign", "oturum", "aç"]);

/** Records that fit the window that was in front (e.g. «Gmail - Google Chrome» → Gmail records). */
export function matchWindow(target: { title: string; process: string } | null, items: OpenItem[]) {
  if (!target) return [] as OpenItem[];
  const words = `${target.title} ${target.process}`.toLocaleLowerCase("tr").split(/[^a-z0-9çğıöşü]+/i).filter((w) => w.length >= 3 && !PALETTE_NOISE.has(w));
  if (!words.length) return [];
  const scored: [number, OpenItem][] = [];
  for (const it of items) {
    if (it.deletedAt) continue;
    const name = (it.data.name || "").toLocaleLowerCase("tr");
    const host = siteHost(it.data.url || "").toLocaleLowerCase("tr");
    let score = 0;
    for (const w of words) {
      if (host && (host === w || host.split(".").includes(w))) score += 10;
      else if (name.split(/[^a-z0-9çğıöşü]+/i).includes(w)) score += 6;
      else if (host.includes(w) || name.includes(w)) score += 2;
    }
    if (score) scored.push([score, it]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 5).map(([, it]) => it);
}

// v1.2.15: quick search from anywhere (Ctrl+Shift+Space): type, Enter copies the password; Ctrl+Enter types the
// user name and password into the window you were in; the app then steps back so you return to your work.
// v1.2.21: the browser extension's «Hesabı düzenle…» opens the app with ?edit=<itemId>; once the record's vault is open,
// its editor opens and the parameter is removed from the address bar.
function EditDeepLink() {
  const v = useVault();
  const [want, setWant] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const id = new URLSearchParams(window.location.search).get("edit") || "";
    return /^[\w-]{1,128}$/.test(id) ? id : "";
  });
  useEffect(() => {
    if (!want) return;
    for (const acc of v.accounts) {
      if (acc.locked) continue;
      const item = acc.items.find((it) => it.id === want && !it.deletedAt);
      if (!item) continue;
      v.setEditor({ email: acc.accountId, item, draft: item.data });
      setWant("");
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("edit");
        window.history.replaceState(null, "", url.toString());
      } catch { /* address bar cleanup is cosmetic */ }
      return;
    }
  }, [want, v.accounts, v]);
  return null;
}
function QuickLaunch({ mode = "search", fromGlobal = false, onClose }: { mode?: "search" | "fill"; fromGlobal?: boolean; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<{ title: string; process: string } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const desktop = typeof window !== "undefined" ? window.pm169Desktop : undefined;
  const canFill = Boolean(fromGlobal && desktop?.paletteFill && target);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    if (!fromGlobal || !desktop?.paletteTarget) return;
    let alive = true;
    void desktop.paletteTarget().then((t) => { if (alive) setTarget(t); }).catch(() => undefined);
    return () => { alive = false; };
  }, [fromGlobal, desktop]);
  const pool = useMemo(() => v.accounts.flatMap((a) => (a.locked ? [] : a.items.filter((it) => !it.deletedAt))), [v.accounts]);
  const accountOf = useCallback((it: OpenItem) => v.accounts.find((a) => a.items.some((x) => x.id === it.id)), [v.accounts]);
  const sections = useMemo(() => {
    if (q.trim()) return [{ title: "", rows: rankQuick(q, pool) }];
    const fit = matchWindow(target, pool);
    const used = topUsed(pool, 6).filter((it) => !fit.some((f) => f.id === it.id));
    const fav = pool.filter((it) => it.data.favorite || it.data.quickAccess).filter((it) => !fit.some((f) => f.id === it.id) && !used.some((u) => u.id === it.id)).slice(0, 6);
    return [
      { title: en ? "For this window" : "Bu pencere için", rows: fit },
      { title: en ? "Used most" : "Sık kullandıkların", rows: used },
      { title: en ? "Favorites" : "Favoriler", rows: fav },
    ].filter((s) => s.rows.length);
  }, [q, pool, target, en]);
  const flat = sections.flatMap((s) => s.rows);
  const cur = flat[Math.min(index, Math.max(0, flat.length - 1))];
  useEffect(() => { setIndex(0); }, [q]);
  const finish = useCallback(() => { onClose(); if (fromGlobal) void desktop?.paletteDone?.(); }, [onClose, fromGlobal, desktop]);
  const close = useCallback(() => onClose(), [onClose]);
  useDismissable(close);
  async function copy(it: OpenItem, what: "pass" | "user") {
    noteUse(it.id);
    const value = what === "pass" ? itemSecret(it) : primaryLogin(it.data)?.user || it.data.fields.ssid || "";
    if (!value) return;
    await v.copySecret(value, what === "pass" ? (en ? "Password copied" : "Şifre kopyalandı") : (en ? "Username copied" : "Kullanıcı adı kopyalandı"));
    finish();
  }
  function open(it: OpenItem) {
    noteUse(it.id);
    if (it.data.url && safeHttpUrl(siteHref(it.data.url))) window.open(siteHref(it.data.url), "_blank", "noopener");
    onClose();
  }
  async function fill(it: OpenItem) {
    if (!desktop?.paletteFill) return;
    noteUse(it.id);
    onClose();
    // v1.2.21: a card types number, expiry and CVV (Tab between them) — the order most payment forms use.
    const card = it.data.kind === "card" ? [it.data.fields.cardNumber || "", it.data.fields.cardExpiry || "", it.data.fields.cvv || ""].map((x) => x.trim()) : null;
    const res = card
      ? await desktop.paletteFill({ username: "", password: "", fields: card.filter((x, i) => i === 0 || x) })
      : await desktop.paletteFill({ username: primaryLogin(it.data)?.user || "", password: itemSecret(it) });
    if (!res?.ok) v.setToast({ text: en ? "Could not type into that window. The password is not copied; try again or copy it." : "O pencereye yazılamadı. Tekrar dene ya da şifreyi kopyala.", tone: "error" });
  }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, flat.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Escape") { e.preventDefault(); finish(); }
    else if (e.key === "Enter" && cur) {
      e.preventDefault();
      if ((e.ctrlKey || e.metaKey || mode === "fill") && canFill) void fill(cur);
      else if (e.altKey) open(cur);
      else if (e.shiftKey) void copy(cur, "user");
      else void copy(cur, "pass");
    }
  }
  let n = -1;
  return (
    <div className="modal-back palette-back" data-testid="palette" onClick={(e) => { if (e.target === e.currentTarget) finish(); }}>
      <div className="palette" role="dialog" aria-label={en ? "Quick search" : "Hızlı arama"}>
        <div className="palette-search">
          <Search size={18} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={en ? "Search all vaults…" : "Tüm kasalarda ara…"} data-testid="palette-input" />
          {target && <span className="palette-target" title={target.title}>{en ? "Window: " : "Pencere: "}{target.title || target.process}</span>}
        </div>
        <div className="palette-list">
          {!flat.length && <div className="qr-empty">{q.trim() ? (en ? "No match" : "Eşleşen kayıt yok") : (en ? "Type a name or address." : "Bir ad ya da adres yaz.")}</div>}
          {sections.map((s) => (
            <div key={s.title || "results"}>
              {s.title && <div className="palette-sec">{s.title}</div>}
              {s.rows.map((it) => {
                n += 1;
                const i = n;
                const acc = accountOf(it);
                const user = primaryLogin(it.data)?.user || it.data.fields.ssid || "";
                return (
                  <div key={it.id} className={`palette-row ${i === index ? "on" : ""}`} data-testid="palette-row" onMouseEnter={() => setIndex(i)} onClick={() => void copy(it, "pass")}>
                    <ItemGlyph item={it} />
                    <span className="palette-main"><strong>{it.data.name || siteHost(it.data.url)}</strong><span className="muted">{user || siteHost(it.data.url)}</span></span>
                    {acc && v.accounts.filter((a) => !a.locked).length > 1 && <span className="pill">{accountName(acc)}</span>}
                    <span className="palette-acts" onClick={(e) => e.stopPropagation()}>
                      {user && <button type="button" className="iconbtn" title={en ? "Copy username (Shift+Enter)" : "Kullanıcı adını kopyala (Shift+Enter)"} onClick={() => void copy(it, "user")}><User size={14} /></button>}
                      {itemSecret(it) && <button type="button" className="iconbtn" title={en ? "Copy password (Enter)" : "Şifreyi kopyala (Enter)"} onClick={() => void copy(it, "pass")}><KeyRound size={14} /></button>}
                      {it.data.url && <button type="button" className="iconbtn" title={en ? "Open site (Alt+Enter)" : "Siteyi aç (Alt+Enter)"} onClick={() => open(it)}><ExternalLink size={14} /></button>}
                      {canFill && (it.data.kind !== "card" || it.data.fields.cardNumber) && <button type="button" className="iconbtn palette-fill" data-testid="palette-fill" title={it.data.kind === "card" ? (en ? "Type card number, expiry and CVV into the window (Ctrl+Enter)" : "Kart numarası, son kullanma ve CVV'yi pencereye yaz (Ctrl+Enter)") : (en ? "Type into the window (Ctrl+Enter)" : "Pencereye yaz (Ctrl+Enter)")} onClick={() => void fill(it)}><Keyboard size={14} /></button>}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palette-help muted">
          {en ? "↑↓ choose · Enter password · Shift+Enter username · Alt+Enter open site" : "↑↓ seç · Enter şifre · Shift+Enter kullanıcı adı · Alt+Enter siteyi aç"}
          {canFill ? (en ? " · Ctrl+Enter type into the window" : " · Ctrl+Enter pencereye yaz") : ""} · Esc
        </div>
      </div>
    </div>
  );
}

function VirtualKeyboard({ onClose, onType }: { onClose: () => void; onType: (ch: string) => void }) {
  const v = useVault();
  const keys = useMemo(() => {
    const base = "abcdefghijkmnopqrstuvwxyz23456789".split("");
    if (!v.settings.vkRandomize) return base;
    return [...base].sort(() => Math.random() - 0.5);
  }, [v.settings.vkRandomize]);
  return (
    <div className="modal-back">
      <div className="modal stack">
        <div className="vk">
          {keys.map((key) => <button key={key} onClick={() => onType(key)}>{v.settings.vkAntiSpy ? "•" : key}</button>)}
          <button onClick={() => onType("back")}>⌫</button>
        </div>
        <button className="ghost" onClick={onClose}>{v.t("action.cancel")}</button>
      </div>
    </div>
  );
}
