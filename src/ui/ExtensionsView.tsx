"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, ExternalLink, KeyRound, Pencil, Puzzle, RefreshCw, ShieldCheck, Store, Trash2 } from "lucide-react";
import { useVault } from "@/ui/state";

type BrowserRow = {
  id: string; name: string; installed: boolean; family?: "chromium" | "firefox" | "safari";
  // v1.2.56 (desktop): the copy of the extension the app put in its own folder for this browser
  extInstalled?: string; extLatest?: string; extOutdated?: boolean; extRefreshed?: { from: string; to: string } | null;
};

type PairingStatus = {
  activeCode: string | null;
  expiresAt: number | null;
  pairedCount: number;
  sessions: { sessionId: string; clientLabel: string; pairedAt: string }[];
};

type NativeStatus = {
  hostName: string;
  ipcReady: boolean;
  platform: string;
};

type ExtDesktopBridge = {
  detectBrowsers?: () => Promise<BrowserRow[]>;
  installExtension?: (id: string) => Promise<{ ok: boolean; path?: string; browser?: string; signed?: boolean }>;
  startBridgePairing?: () => Promise<{ code: string; expiresAt: number; ttlMs: number }>;
  getBridgePairingStatus?: () => Promise<PairingStatus>;
  revokeBridgeSessions?: () => Promise<boolean>;
  getNativeMessagingStatus?: () => Promise<NativeStatus>;
};

const WEB_BROWSERS: BrowserRow[] = [
  { id: "chrome", name: "Google Chrome", installed: true, family: "chromium" },
  { id: "edge", name: "Microsoft Edge", installed: true, family: "chromium" },
  { id: "brave", name: "Brave", installed: true, family: "chromium" },
  { id: "vivaldi", name: "Vivaldi", installed: true, family: "chromium" },
  { id: "firefox", name: "Firefox", installed: true, family: "firefox" },
  { id: "tor", name: "Tor Browser", installed: true, family: "firefox" },
  { id: "safari", name: "Safari", installed: true, family: "safari" },
];

// v1.2.19: each browser card can carry its store page (Edge Add-ons, Firefox Add-ons, Chrome Web Store, App Store…).
// Once the extension is published, paste the link here; the card then opens the store page. Kept on this device.
const STORE_KEY = "pm169.storeLinks";
function readStoreLinks(): Record<string, string> {
  try { const v = JSON.parse(window.localStorage.getItem(STORE_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
export function validStoreUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === "https:" ? u.toString() : "";
  } catch { return ""; }
}

export function ExtensionsView() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [browsers, setBrowsers] = useState<BrowserRow[]>(WEB_BROWSERS);
  const [guide, setGuide] = useState<{ browser: string; path: string } | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  useEffect(() => { setLinks(readStoreLinks()); }, []);
  function saveLink(id: string, raw: string) {
    const url = validStoreUrl(raw);
    if (raw.trim() && !url) { v.setToast({ tone: "error", text: en ? "Enter a valid https:// link." : "Geçerli bir https:// bağlantısı yaz." }); return; }
    const next = { ...links };
    if (url) next[id] = url; else delete next[id];
    setLinks(next);
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    setEditing(null);
  }
  const [pairing, setPairing] = useState<PairingStatus>({ activeCode: null, expiresAt: null, pairedCount: 0, sessions: [] });
  const [nativeStatus, setNativeStatus] = useState<NativeStatus>({
    hostName: "com.onaltiyadokuz.passwordmanager",
    ipcReady: false,
    platform: "web",
  });

  const desktop: ExtDesktopBridge | undefined =
    typeof window !== "undefined"
      ? ((window as unknown as { pm169Desktop?: ExtDesktopBridge; desktopBridge?: ExtDesktopBridge }).pm169Desktop ||
          (window as unknown as { desktopBridge?: ExtDesktopBridge }).desktopBridge)
      : undefined;

  async function refreshBridgeState() {
    if (desktop?.getBridgePairingStatus) {
      const st = await desktop.getBridgePairingStatus().catch(() => null);
      if (st) setPairing(st);
    }
    if (desktop?.getNativeMessagingStatus) {
      const ns = await desktop.getNativeMessagingStatus().catch(() => null);
      if (ns) setNativeStatus(ns);
    }
  }

  useEffect(() => {
    if (desktop?.detectBrowsers) {
      void desktop.detectBrowsers().then((rows) => {
        if (Array.isArray(rows) && rows.length) setBrowsers(rows);
      }).catch(() => undefined);
    }
    void refreshBridgeState();
  }, []);

  async function startPairing() {
    if (!desktop?.startBridgePairing) {
      // Demo/web preview fallback so UI can be inspected cleanly
      const demoCode = String(Math.floor(100000 + Math.random() * 900000));
      setPairing((prev) => ({ ...prev, activeCode: demoCode, expiresAt: Date.now() + 5 * 60 * 1000 }));
      return;
    }
    const res = await desktop.startBridgePairing();
    setPairing((prev) => ({ ...prev, activeCode: res.code, expiresAt: res.expiresAt }));
    v.setToast({
      text: en
        ? "6-digit pairing code created (valid for 5 minutes)."
        : "6 haneli eşleştirme kodu oluşturuldu (5 dakika geçerli).",
    });
  }

  async function revokeAll() {
    if (desktop?.revokeBridgeSessions) {
      await desktop.revokeBridgeSessions();
    }
    setPairing({ activeCode: null, expiresAt: null, pairedCount: 0, sessions: [] });
    v.setToast({
      text: en ? "All paired browser extensions revoked." : "Tüm eşleşmiş tarayıcı eklentilerinin yetkisi kaldırıldı.",
    });
  }

  async function install(browser: BrowserRow) {
    if (desktop?.installExtension) {
      const result = await desktop.installExtension(browser.id);
      if (result?.ok && result.path) {
        setGuide({ browser: result.browser || browser.name, path: result.path });
        return;
      }
      if (result?.ok && result.signed) {
        if (browser.family === "firefox") v.setToast({ text: en ? "Firefox opened: press «Add» to install the 169 add-on." : "Firefox açıldı: 169 eklentisi için «Ekle»ye bas.", tone: "ok" });
        else if (browser.id === "edge") v.setToast({ text: en ? "Edge opened the store page: allow «extensions from other stores», then press «Get» / «Add to Chrome»." : "Edge mağaza sayfasını açtı: «Diğer mağazalardan uzantılara izin ver»e, sonra «Chrome'a ekle»ye bas.", tone: "ok" });
        else v.setToast({ text: en ? `${browser.name} opened the store page: press «Add to Chrome».` : `${browser.name} mağaza sayfasını açtı: «Chrome'a ekle»ye bas, bitti.`, tone: "ok" });
        return;
      }
    }
    if (browser.family === "safari") {
      v.setToast({ text: en ? "Safari needs the Mac app version; it is being prepared." : "Safari eklentisi Mac uygulamasıyla gelecek; hazırlanıyor." });
      return;
    }
    // v1.2.35: Firefox gets the Mozilla-signed .xpi (a plain link, no download attribute, so Firefox offers to install it).
    if (browser.family === "firefox") {
      window.location.href = "/downloads/169-firefox-extension.xpi";
      return;
    }
    // v1.2.60: the Chrome Web Store copy is public — Chromium browsers install from there (no zip, no developer mode).
    window.open("https://chromewebstore.google.com/detail/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "_blank", "noopener,noreferrer");
  }

  const browsersGrid = (
      <div className="eco-grid">
        {browsers.map((browser) => (
          <article key={browser.id} className="eco-card" data-testid={`eco-${browser.id}`}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
              <strong>{browser.name}</strong>
              <button type="button" className="iconbtn small" data-testid="store-link-edit" title={en ? "Store page link" : "Mağaza sayfası bağlantısı"} aria-label={en ? "Store page link" : "Mağaza sayfası bağlantısı"} onClick={() => setEditing({ id: browser.id, value: links[browser.id] || "" })}><Pencil size={13} /></button>
            </div>
            <p className="muted">{links[browser.id] ? (en ? "Published in the store" : "Mağazada yayında") : browser.installed ? v.t("ext.ready") : v.t("ext.missing")}</p>
            {browser.extRefreshed ? (
              <p className="ext-ver warn" data-testid={`ext-refreshed-${browser.id}`}>
                {en
                  ? `Extension updated (${browser.extRefreshed.from} → ${browser.extRefreshed.to}). Close and reopen ${browser.name} to load it.`
                  : `Eklenti güncellendi (${browser.extRefreshed.from} → ${browser.extRefreshed.to}). Yeni sürüm için tarayıcıyı kapatıp aç.`}
              </p>
            ) : browser.extOutdated ? (
              <p className="ext-ver warn" data-testid={`ext-outdated-${browser.id}`}>
                {en ? `Extension is out of date (${browser.extInstalled}). Press «Install» to update it.` : `Eklenti eski (${browser.extInstalled}). Güncellemek için «Kur»a bas.`}
              </p>
            ) : browser.extInstalled ? (
              <p className="ext-ver ok">{en ? `Extension ${browser.extInstalled} · up to date` : `Eklenti ${browser.extInstalled} · güncel`}</p>
            ) : null}
            {editing?.id === browser.id && (
              <div className="store-edit">
                <input autoFocus data-testid="store-link-input" value={editing.value} placeholder="https://microsoftedge.microsoft.com/addons/…" onChange={(e) => setEditing({ id: browser.id, value: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") saveLink(browser.id, editing.value); if (e.key === "Escape") setEditing(null); }} />
                <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                  <button type="button" className="ghost small" onClick={() => setEditing(null)}>{en ? "Cancel" : "Vazgeç"}</button>
                  <button type="button" className="primary small" data-testid="store-link-save" onClick={() => saveLink(browser.id, editing.value)}>{en ? "Save" : "Kaydet"}</button>
                </div>
              </div>
            )}
            {links[browser.id] ? (
              <>
                <a className="button primary" data-testid="store-open" href={links[browser.id]} target="_blank" rel="noopener noreferrer"><Store size={14} /> {en ? "Open store page" : "Mağaza sayfasını aç"} <ExternalLink size={12} /></a>
                <button className="ghost small" disabled={!browser.installed} onClick={() => void install(browser)}>{en ? "Install manually" : "Elle kur"}</button>
              </>
            ) : (
              <button className="primary" disabled={!browser.installed} onClick={() => void install(browser)}>
                {desktop ? v.t("ext.install") : <><Download size={14} /> {v.t("ext.download")}</>}
              </button>
            )}
          </article>
        ))}
      </div>
  );

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "center", gap: 8 }}>
        <Puzzle size={20} />
        <h2 style={{ margin: 0 }}>{v.t("nav.extensions")}</h2>
      </div>
      <p className="muted ext-intro" data-testid="ext-intro">{en
        ? "Install the extension with one click. It works while this app is open — no password or pairing code in the browser. Closed app = sleeping extension, just like Sticky Password."
        : "Eklentiyi tek tıkla kur. Bu uygulama açıkken eklenti de açık olur; tarayıcıda şifre ya da eşleştirme kodu gerekmez. Uygulama kapalıysa eklenti de uyur (Sticky Password gibi)."}</p>
      {browsersGrid}

      <details className="card ext-advanced" data-testid="ext-advanced">
        <summary>{en ? "Advanced: connection details and the old pairing code" : "Gelişmiş: bağlantı ayrıntıları ve eski eşleştirme kodu"}</summary>
      {/* Native Messaging Status Card */}
      <section className="card stack" data-testid="native-messaging-card" style={{ padding: 14, border: "1px solid rgba(110,231,183,0.3)" }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div className="row" style={{ alignItems: "center", gap: 8 }}>
            <ShieldCheck size={17} />
            <strong>{en ? "Native Messaging Host (Primary Bridge)" : "Native Messaging Köprüsü (Birincil Yol)"}</strong>
          </div>
          <span className={`pill ${nativeStatus.ipcReady ? "open" : ""}`}>
            <CheckCircle2 size={12} />{" "}
            {nativeStatus.ipcReady
              ? en ? "IPC Active" : "IPC Hazır"
              : en ? "Registered via Windows Installer" : "Windows Kurulumunda Otomatik Kayıtlı"}
          </span>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {en
            ? "Installed automatically into HKCU for Chrome, Edge, and Firefox during setup. Uses 4-byte framed stdio + HMAC-SHA256 internal IPC."
            : "Kurulum sırasında Chrome, Edge ve Firefox için HKCU kayıt defterine otomatik eklenir. 4-bayt çerçeveli stdio + HMAC-SHA256 iç IPC kullanır."}
        </p>
        <code style={{ fontSize: 12 }}>{nativeStatus.hostName}</code>
      </section>

      {/* 6-Digit Manual Pairing Card */}
      <section className="card stack" data-testid="bridge-pairing-card" style={{ padding: 14, border: "1px solid rgba(255,255,255,0.12)" }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div className="row" style={{ alignItems: "center", gap: 8 }}>
            <KeyRound size={17} />
            <strong>{en ? "Manual 6-Digit Extension Pairing (AES-256-GCM + HMAC)" : "6 Haneli Manuel Eklenti Eşleştirme (AES-256-GCM + HMAC)"}</strong>
          </div>
          <span className="pill">
            {en ? "Paired" : "Eşleşmiş"}: {pairing.pairedCount}
          </span>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {en
            ? "All unauthenticated localhost routes are removed. Enter this single-use 6-digit code in the browser extension to establish a mutually authenticated AES-256-GCM + HMAC-SHA256 session."
            : "Tüm doğrulamasız yerel uç noktalar kaldırıldı. Tarayıcı eklentisiyle karşılıklı AES-256-GCM + HMAC-SHA256 oturumu kurmak için tek kullanımlık 6 haneli kod üretin."}
        </p>
        {pairing.activeCode && (
          <div className="row" style={{ alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 10, background: "rgba(110,231,183,0.1)" }}>
            <code data-testid="pairing-code-display" style={{ fontSize: 24, letterSpacing: 6, fontWeight: 700 }}>
              {pairing.activeCode}
            </code>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                void navigator.clipboard.writeText(pairing.activeCode || "");
                v.setToast({ text: en ? "6-digit code copied" : "6 haneli kod kopyalandı" });
              }}
            >
              <Copy size={14} /> {en ? "Copy" : "Kopyala"}
            </button>
          </div>
        )}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="primary" data-testid="generate-pairing-btn" onClick={() => void startPairing()}>
            <RefreshCw size={14} /> {en ? "Generate 6-Digit Pairing Code" : "6 Haneli Eşleştirme Kodu Üret"}
          </button>
          {pairing.pairedCount > 0 && (
            <button type="button" className="ghost" onClick={() => void revokeAll()}>
              <Trash2 size={14} /> {en ? "Revoke All" : "Tüm Eşleşmeleri İptal Et"}
            </button>
          )}
        </div>
      </section>

      </details>
      <ol className="stack">
        <li>{v.t("ext.step1")}</li>
        <li>{v.t("ext.step2")}</li>
        <li>{v.t("ext.step3")}</li>
      </ol>
      {guide && (
        <div className="modal-back" onClick={() => setGuide(null)}>
          <div className="modal stack" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head-sticky"><h2 style={{ margin: 0 }}>{v.t("ext.overlayTitle")}</h2><button type="button" className="iconbtn modal-close-btn" aria-label={v.settings.lang === "en" ? "Close" : "Kapat"} onClick={() => setGuide(null)}>×</button></div>
            <p>{v.t("ext.overlay1", { browser: guide.browser })}</p>
            <p>{v.t("ext.overlay2")}</p>
            <code>{guide.path}</code>
            <button className="ghost" onClick={() => void navigator.clipboard.writeText(guide.path)}>{v.t("ext.copyPath")}</button>
            <button className="primary" onClick={() => setGuide(null)}>{v.t("action.save")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
