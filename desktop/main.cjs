const { app, BrowserWindow, Tray, Menu, Notification, globalShortcut, ipcMain, nativeImage, clipboard, session, powerMonitor, safeStorage, systemPreferences, shell, dialog, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { activeWindow, autotype } = require("./autofill/bridge.cjs");
const { DEFAULT_EMBEDDED_PORT, startEmbeddedServer } = require("./embeddedServer.cjs");
const { isValidBridgeHost, isAllowedBridgeOrigin, createBridgePairingManager } = require("./bridgeCrypto.cjs");
const { saveRotatingBackup, listRotatingBackups, readBackupSlot, readLatestBackup, clearRotatingBackups } = require("./offlineBackup.cjs");
const { writeSecretToClipboard, clearClipboardIfExactMatch } = require("./clipboardGuard.cjs");
const { createPinAttemptStore } = require("./pinAttempts.cjs");
const { detectBrowsers, installExtension, macHostManifests, registerChromiumHosts, refreshInstalledExtensions } = require("./extensions.cjs");
const { detectBookmarkBrowsers, importBrowserBookmarks, exportBrowserBookmarks } = require("./bookmarks.cjs");
const { readSavedWifi } = require("./wifiImport.cjs");
const http = require("node:http");
const nodeCrypto = require("node:crypto");
const crypto = require("node:crypto");
const { readManifest, newer, hasPackageFor, packageVersion, downloadAndVerify, installAndRelaunch } = require("./updater.cjs");
const mac = require("./mac.cjs");
const { createPasskeyProvider } = require("./passkeyProvider.cjs");


const LIVE_URL = "https://your-firebase-project.web.app";
const BRIDGE_HOST = "127.0.0.1";
const BRIDGE_PORT = 16945;
const EMBEDDED_UI_PORT = DEFAULT_EMBEDDED_PORT;
let nativeIpcServer = null;
let nativeIpcPort = 0;
let nativeIpcSecret = "";
const bridgePairing = createBridgePairingManager();

let win = null;
let tray = null;
let bridgeServer = null;
let staticAppServer = null;
let embeddedUiUrl = "";
let isQuitting = false;
let appUrl = process.env.PM169_APP_URL || process.env.ELECTRON_START_URL || "";
let vaultState = { unlocked: false, accountCount: 0, lang: "tr" };
let bridgeEntries = [];
// v1.2.58: vault names only (id, label, kind, locked) for the extension's «save into…» choice.
let bridgeVaults = [];

// v1.2.35: Microsoft Store (MSIX) build. Windows starts it through the package's StartupTask, which passes no
// arguments, so a launch in the first minutes after sign-in counts as the silent start-up (tray only).
const STORE_BUILD = Boolean(process.windowsStore);
const STORE_LOGIN_START = STORE_BUILD && require("node:os").uptime() < 240;
// v1.2.59: «--passkey» = Windows started us for a passkey request; the window opens only if the vault needs unlocking.
const START_HIDDEN = process.argv.includes("--hidden") || process.argv.includes("--passkey") || STORE_LOGIN_START || (mac.isMac ? mac.openedAtLogin() : Boolean(app.getLoginItemSettings && app.getLoginItemSettings().wasOpenedAsHidden));
if (mac.isMac && START_HIDDEN) app.dock.hide();

if (process.platform === "win32" && typeof app.setAppUserModelId === "function") {
  app.setAppUserModelId("com.onaltiyadokuz.passwordmanager");
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showMainWindow({ focusUnlock: !vaultState.unlocked });
  });
}

function embeddedOutDir() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "web-out") : "",
    path.join(__dirname, "..", "out"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) return dir;
  }
  return "";
}

async function startEmbeddedUiServer() {
  if (embeddedUiUrl) return embeddedUiUrl;
  const rootDir = embeddedOutDir();
  if (!rootDir) return "";
  const handle = await startEmbeddedServer({ rootDir, port: EMBEDDED_UI_PORT, host: "127.0.0.1" });
  staticAppServer = handle.server;
  embeddedUiUrl = handle.url;
  return embeddedUiUrl;
}

function resolvedUrl() {
  if (appUrl) return appUrl;
  if (embeddedUiUrl) return embeddedUiUrl;
  return app.isPackaged ? LIVE_URL : "http://127.0.0.1:3000";
}

function desktopUserAgent() {
  const chrome = (/Chrome\/[\d.]+/.exec(String(app.userAgentFallback || "")) || ["Chrome/134.0.0.0"])[0];
  if (process.platform === "darwin") {
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`;
  }
  if (process.platform === "linux") {
    return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`;
  }
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome} Safari/537.36`;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isAppUrl(url) {
  try {
    const target = new URL(url);
    const home = new URL(resolvedUrl());
    return target.origin === home.origin;
  } catch {
    return false;
  }
}

function isAuthUrl(url) {
  if (!url || url === "about:blank") return true;
  const host = hostOf(url);
  return (
    host === "your-firebase-project.firebaseapp.com" ||
    host === "your-firebase-project.web.app" ||
    host === "pm.example.com" ||
    host === "your-team-firebase-project.firebaseapp.com" ||
    host === "your-team-firebase-project.web.app" ||
    host === "accounts.google.com" ||
    host === "apis.google.com" ||
    host === "accounts.youtube.com" ||
    host.endsWith(".google.com") ||
    host.endsWith(".googleusercontent.com") ||
    host.endsWith(".gstatic.com")
  );
}

function authWindowOptions() {
  const width = 520;
  const height = 660;
  const bounds = win ? win.getBounds() : { x: 80, y: 60, width: 1280, height: 840 };
  return {
    width,
    height,
    x: Math.round(bounds.x + (bounds.width - width) / 2),
    y: Math.round(bounds.y + (bounds.height - height) / 2),
    parent: win || undefined,
    modal: Boolean(win),
    frame: true,
    autoHideMenuBar: true,
    title: "Google ile Giriş Yap — 169 Password Manager",
    backgroundColor: "#0b0d10",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };
}

function watchAuthWindow(contents) {
  const popup = contents.getOwnerBrowserWindow();
  if (popup) popup.setTitle("Google ile Giriş Yap — 169 Password Manager");
  contents.setUserAgent(desktopUserAgent());
  contents.setWindowOpenHandler(({ url }) => handleWindowOpen(url));
  contents.on("will-navigate", (event, url) => {
    if (isAuthUrl(url) || isAppUrl(url)) return;
    event.preventDefault();
  });
  contents.on("did-navigate", (_event, url) => {
    if (isAppUrl(url) && contents.getOwnerBrowserWindow()) contents.getOwnerBrowserWindow().close();
  });
}

function handleWindowOpen(url) {
  if (isAuthUrl(url)) {
    return { action: "allow", overrideBrowserWindowOptions: authWindowOptions() };
  }
  if (isAppUrl(url)) {
    return { action: "allow", overrideBrowserWindowOptions: { parent: win || undefined, autoHideMenuBar: true } };
  }
  if (/^https?:/i.test(url)) shell.openExternal(url);
  return { action: "deny" };
}

function showMainWindow(options = {}) {
  if (!win || win.isDestroyed()) return;
  if (mac.isMac) mac.showDock();
  if (win.isMinimized()) win.restore();
  win.show();
  if (mac.isMac) app.focus({ steal: true });
  win.focus();
  if (options.focusUnlock) {
    win.webContents.send("pm169:focus-unlock");
  }
}

// v1.2.37: locked / sign-in = small popup-like window; the normal big window only once a vault is open.
const COMPACT_SIZE = { width: 460, height: 620 };
// v1.2.45: 470 → 420. The lock card is ~270 px tall; 470 left ~85 px empty above and below (the owner: «çok boşluk»).
const UNLOCK_SIZE = { width: 520, height: 420 };
const NORMAL_SIZE = { width: 1280, height: 840 };
let lockedScreen = "signin";
function compactSize() {
  return lockedScreen === "unlock" ? UNLOCK_SIZE : COMPACT_SIZE;
}
let windowMode = "compact";
let normalBounds = null;
let normalMaximized = false;
// Leaving full screen is animated (macOS): wait for it, then shrink.
let leavingFullScreen = false;
let wantUnlocked = false;

function centeredBounds(size, around) {
  const area = screen.getDisplayMatching(around || { x: 0, y: 0, width: 1, height: 1 }).workArea;
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height };
}

function applyWindowMode(unlocked) {
  if (!win || win.isDestroyed()) return;
  wantUnlocked = Boolean(unlocked);
  const want = unlocked ? "normal" : "compact";
  if (windowMode === want) return;
  const current = win.getBounds();
  if (want === "compact") {
    if (win.isFullScreen() || leavingFullScreen) {
      if (!leavingFullScreen) {
        leavingFullScreen = true;
        win.once("leave-full-screen", () => { leavingFullScreen = false; applyWindowMode(wantUnlocked); });
        win.setFullScreen(false);
        // Safety net: if the event never comes (hidden window), try again once anyway.
        setTimeout(() => { if (leavingFullScreen && win && !win.isDestroyed() && !win.isFullScreen()) { leavingFullScreen = false; applyWindowMode(wantUnlocked); } }, 2000);
      }
      return;
    }
    normalMaximized = win.isMaximized();
    if (win.isMaximized()) win.unmaximize();
    normalBounds = win.getBounds();
    windowMode = "compact";
    win.setMaximizable(false);
    win.setFullScreenable(false);
    win.setMinimumSize(360, 380);
    win.setBounds(centeredBounds(compactSize(), current));
    win.setResizable(false);
  } else {
    windowMode = "normal";
    win.setResizable(true);
    win.setMaximizable(true);
    win.setFullScreenable(true);
    win.setMinimumSize(380, 640);
    win.setBounds(normalBounds || centeredBounds(NORMAL_SIZE, current));
    if (normalMaximized) win.maximize();
  }
}
function createWindow() {
  const first = centeredBounds(COMPACT_SIZE, screen.getCursorScreenPoint ? { ...screen.getCursorScreenPoint(), width: 1, height: 1 } : null);
  win = new BrowserWindow({
    x: first.x,
    y: first.y,
    width: first.width,
    height: first.height,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    minWidth: 380,
    minHeight: 420,
    show: !START_HIDDEN,
    backgroundColor: "#0b0d10",
    title: "169 Password Manager",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // v1.2.13: lighter — no spell-check dictionaries (a password manager does not need them); timers slow down while hidden in the tray.
      spellcheck: false,
      backgroundThrottling: true,
    },
  });
  win.webContents.setUserAgent(desktopUserAgent());
  win.webContents.setWindowOpenHandler(({ url }) => handleWindowOpen(url));
  win.webContents.on("did-create-window", (child) => watchAuthWindow(child.webContents));
  win.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url) || String(url || "").startsWith("data:text/html")) return;
    event.preventDefault();
    if (isAuthUrl(url)) {
      const popup = new BrowserWindow(authWindowOptions());
      watchAuthWindow(popup.webContents);
      popup.loadURL(url);
      return;
    }
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
  win.webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    showLoadError(code, description, url);
  });
  win.on("close", (event) => {
    if (!isQuitting && !app.isQuiting) {
      event.preventDefault();
      if (mac.isMac) mac.hideWindow(win);
      else win.hide();
    }
  });
  if (!START_HIDDEN) {
    win.show();
  }
}

function showLoadError(code, description, url) {
  if (!win || win.isDestroyed()) return;
  if (String(url || "").startsWith("data:text/html")) return;
  const retry = resolvedUrl().replace(/'/g, "");
  const detail = String(description || code || url || "").replace(/[<>&]/g, "");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>169 Password Manager</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#eef3f7;font-family:sans-serif}main{max-width:420px;padding:28px;text-align:center}button{margin-top:16px;padding:12px 18px;border:0;border-radius:12px;background:#10b981;color:#04110c;font-weight:700;cursor:pointer}</style></head>
<body><main><h1>169 Password Manager</h1><p>Uygulama açılamadı. Bağlantıyı kontrol edip yeniden dene.</p><p>The app could not open. Check the connection and try again.</p><p>${detail}</p><button onclick="location.href='${retry}'">Tekrar Dene</button></main></body></html>`;
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
}

async function loadMainWindow() {
  if (!win || win.isDestroyed()) return;
  try {
    // pragma: no-cache: never serve a stale cached index.html from disk after reinstalling the same version.
    await win.loadURL(resolvedUrl(), { extraHeaders: "pragma: no-cache\n" });
  } catch (err) {
    showLoadError(err && err.errno, err && err.message, resolvedUrl());
  }
}

function loadTrayIcon(unlocked) {
  const file = unlocked ? "tray-unlocked.png" : "tray-locked.png";
  const primary = path.join(__dirname, "build", file);
  const fallback = path.join(__dirname, "build", "icon.png");
  // v1.2.7: real 16px tray art (+ @2x picked automatically by Electron on HiDPI screens) — do not resize it.
  if (fs.existsSync(primary)) {
    const tray = nativeImage.createFromPath(primary);
    if (!tray.isEmpty()) return tray;
  }
  const img = nativeImage.createFromPath(fallback);
  if (img.isEmpty()) return nativeImage.createEmpty();
  return img.resize({ width: 16, height: 16, quality: "best" });
}

function refreshTray() {
  if (!tray) return;
  const en = vaultState.lang === "en";
  const unlocked = Boolean(vaultState.unlocked);
  if (mac.isMac) mac.setAppMenu(vaultState.lang, { show: () => showMainWindow({ focusUnlock: !vaultState.unlocked }), lock: lockAll });
  tray.setImage(loadTrayIcon(unlocked));
  tray.setToolTip(
    unlocked
      ? (en ? "169 Password Manager — Unlocked" : "169 Password Manager — Açık")
      : (en ? "169 Password Manager — Locked" : "169 Password Manager — Kilitli"),
  );
  const template = [
    {
      label: en ? "Open 169 Password Manager" : "169 Password Manager'ı Aç",
      click: () => showMainWindow({ focusUnlock: !unlocked }),
    },
    unlocked
      ? {
          label: en ? "Lock Vault" : "Kasayı Kilitle",
          click: () => lockAll(),
        }
      : {
          label: en ? "Unlock Vault" : "Kasayı Aç",
          click: () => showMainWindow({ focusUnlock: true }),
        },
    { type: "separator" },
    {
      label: en ? "Quit" : "Çıkış Yap",
      click: () => {
        isQuitting = true;
        app.isQuiting = true;
        app.quit();
      },
    },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function decodeBase32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = String(secret || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotp(secret) {
  const key = decodeBase32(secret);
  if (!key.length) return null;
  const step = 30;
  const nowSec = Math.floor(Date.now() / 1000);
  const counter = Math.floor(nowSec / step);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = nodeCrypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const num = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return { code: String(num % 1000000).padStart(6, "0"), remain: step - (nowSec % step) };
}

function hostFromUrl(raw) {
  try {
    const s = String(raw || "").trim();
    if (!s) return "";
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function hostMatches(entryUrl, originHost) {
  const eh = hostFromUrl(entryUrl);
  if (!eh || !originHost) return false;
  return eh === originHost || originHost.endsWith(`.${eh}`) || eh.endsWith(`.${originHost}`);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) req.destroy();
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

function executeBridgeAction(action, body = {}) {
  if (action === "status" || action === "ping") {
    return {
      ok: true,
      unlocked: Boolean(vaultState.unlocked),
      appVersion: app.getVersion(),
      accountCount: Number(vaultState.accountCount) || 0,
      protocol: 2,
    };
  }
  if (action === "wake-unlock") {
    showMainWindow({ focusUnlock: true });
    return { ok: true, unlocked: Boolean(vaultState.unlocked) };
  }
  if (action === "launch-app") {
    showMainWindow({ focusUnlock: !vaultState.unlocked });
    return { ok: true, launched: false, unlocked: Boolean(vaultState.unlocked) };
  }
  // v1.2.60: Sticky-like extension window — search the whole vault (names only, never secrets) …
  if (action === "search-entries") {
    if (!vaultState.unlocked) return { ok: true, unlocked: false, entries: [] };
    const q = String(body.q || "").toLocaleLowerCase("tr-TR").trim().slice(0, 80);
    if (!q) return { ok: true, unlocked: true, entries: [] };
    const hits = bridgeEntries
      .filter((e) => `${e.name} ${e.user} ${hostFromUrl(e.url)}`.toLocaleLowerCase("tr-TR").includes(q))
      .slice(0, 30)
      .map((e) => ({ id: e.id, name: e.name, user: e.user, host: hostFromUrl(e.url), hasPass: Boolean(e.pass), hasTotp: Boolean(e.totp), account: e.account }));
    return { ok: true, unlocked: true, entries: hits };
  }
  // … and copy one value through the same guarded clipboard as the app (cleared again, kept out of Win+V history).
  if (action === "copy-secret") {
    if (!vaultState.unlocked) return { ok: false, locked: true };
    const entry = bridgeEntries.find((e) => e.id === String(body.id || ""));
    const field = String(body.field || "");
    if (!entry || !["user", "pass", "totp"].includes(field)) return { ok: false, error: "not_found" };
    let value = field === "user" ? entry.user : field === "pass" ? entry.pass : "";
    if (field === "totp") { const gen = entry.totp ? generateTotp(entry.totp) : null; value = gen ? gen.code : ""; }
    if (!value) return { ok: false, error: "empty" };
    writeSecretToClipboard(clipboard, value, process.platform);
    if (field !== "user") {
      const seconds = Math.max(10, Math.min(600, Number(vaultState.clipboardSeconds) || 30));
      setTimeout(() => { try { clearClipboardIfExactMatch(clipboard, value); } catch { /* ignore */ } }, seconds * 1000);
      return { ok: true, clearsIn: seconds };
    }
    return { ok: true };
  }
  if (action === "save-note") {
    if (!vaultState.unlocked) {
      showMainWindow({ focusUnlock: true });
      return { ok: false, locked: true };
    }
    const title = String(body.title || "").slice(0, 200).trim();
    const text = String(body.text || "").slice(0, 20000);
    if (!title && !text.trim()) return { ok: false, error: "empty" };
    if (win && !win.isDestroyed()) {
      win.webContents.send("pm169:bridge-save-note", {
        title, text, url: String(body.url || "").slice(0, 2000),
        account: bridgeVaults.some((v) => v.id === String(body.account || "")) ? String(body.account) : "",
      });
    }
    return { ok: true };
  }
  if (action === "entries-for-origin") {
    if (!vaultState.unlocked) return { ok: true, unlocked: false, entries: [] };
    const originHost = hostFromUrl(body.origin || body.url || "");
    const matched = bridgeEntries
      .filter((e) => hostMatches(e.url, originHost))
      .map((e) => ({ id: e.id, name: e.name, user: e.user, pass: e.pass, hasTotp: Boolean(e.totp) }));
    // The vault that already keeps this site's records, else the first open personal one.
    const keeps = bridgeEntries.find((e) => e.account && hostMatches(e.url, originHost) && bridgeVaults.some((v) => v.id === e.account && !v.locked));
    const personal = bridgeVaults.find((v) => !v.locked && v.kind !== "ekip") || bridgeVaults.find((v) => !v.locked);
    const suggest = (keeps && keeps.account) || (personal && personal.id) || "";
    return { ok: true, unlocked: true, entries: matched, vaults: bridgeVaults, suggest };
  }
  if (action === "totp") {
    if (!vaultState.unlocked) return { ok: true, unlocked: false, codes: [] };
    const originHost = hostFromUrl(body.origin || body.url || "");
    const matched = bridgeEntries.filter((e) => e.totp && (!originHost || hostMatches(e.url, originHost)));
    const source = matched.length ? matched : bridgeEntries.filter((e) => e.totp);
    const codes = source
      .map((e) => {
        const gen = generateTotp(e.totp);
        return gen ? { id: e.id, name: e.name, user: e.user, code: gen.code, remain: gen.remain } : null;
      })
      .filter(Boolean);
    return { ok: true, unlocked: true, codes };
  }
  if (action === "save-credential") {
    if (!vaultState.unlocked) {
      showMainWindow({ focusUnlock: true });
      return { ok: false, locked: true };
    }
    if (win && !win.isDestroyed() && body && body.password) {
      win.webContents.send("pm169:bridge-save-credential", {
        origin: String(body.origin || ""),
        url: String(body.url || ""),
        title: String(body.title || ""),
        username: String(body.username || ""),
        password: String(body.password || ""),
        account: bridgeVaults.some((v) => v.id === String(body.account || "")) ? String(body.account) : "",
      });
    }
    return { ok: true };
  }
  return { ok: false, error: "unknown_action" };
}

function nativeIpcConfigPath() {
  return path.join(app.getPath("userData"), "native-ipc.json");
}

function startNativeIpcServer() {
  if (nativeIpcServer) return;
  nativeIpcSecret = crypto.randomBytes(32).toString("hex");
  const seenNonces = new Map();
  const server = http.createServer((req, res) => {
    const jsonHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
    if (req.method !== "POST" || req.url !== "/native-rpc") {
      res.writeHead(404, jsonHeaders);
      res.end(JSON.stringify({ ok: false, error: "not_found" }));
      return;
    }
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) req.destroy();
    });
    req.on("end", () => {
      const ts = Number(req.headers["x-pm169-ts"] || 0);
      const nonce = String(req.headers["x-pm169-nonce"] || "");
      const sig = String(req.headers["x-pm169-sig"] || "");
      const now = Date.now();
      if (!Number.isFinite(ts) || Math.abs(now - ts) > 30000 || nonce.length < 16) {
        res.writeHead(401, jsonHeaders);
        res.end(JSON.stringify({ ok: false, error: "invalid_native_auth" }));
        return;
      }
      for (const [k, exp] of seenNonces.entries()) {
        if (exp < now) seenNonces.delete(k);
      }
      if (seenNonces.has(nonce)) {
        res.writeHead(401, jsonHeaders);
        res.end(JSON.stringify({ ok: false, error: "replay_detected" }));
        return;
      }
      const expectedSig = crypto
        .createHmac("sha256", Buffer.from(nativeIpcSecret, "utf8"))
        .update(`${ts}|${nonce}|${raw}`, "utf8")
        .digest("hex");
      const a = Buffer.from(sig, "utf8");
      const b = Buffer.from(expectedSig, "utf8");
      if (!a.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.writeHead(401, jsonHeaders);
        res.end(JSON.stringify({ ok: false, error: "invalid_native_sig" }));
        return;
      }
      seenNonces.set(nonce, now + 60000);
      let msg = {};
      try { msg = raw ? JSON.parse(raw) : {}; } catch { msg = {}; }
      const reply = executeBridgeAction(String(msg.action || msg.type || ""), msg.payload || msg);
      res.writeHead(200, jsonHeaders);
      res.end(JSON.stringify(reply));
    });
  });
  server.on("error", () => { /* ignore */ });
  server.listen(0, "127.0.0.1", () => {
    const addr = server.address();
    nativeIpcPort = typeof addr === "object" && addr ? addr.port : 0;
    try {
      fs.mkdirSync(app.getPath("userData"), { recursive: true });
      fs.writeFileSync(
        nativeIpcConfigPath(),
        JSON.stringify({ port: nativeIpcPort, secret: nativeIpcSecret, pid: process.pid }),
        { mode: 0o600 }
      );
    } catch { /* ignore */ }
  });
  nativeIpcServer = server;
}

function startLocalBridge() {
  if (bridgeServer) return;
  const server = http.createServer((req, res) => {
    const origin = String(req.headers.origin || "");
    const host = String(req.headers.host || "");
    const url = new URL(req.url || "/", `http://${BRIDGE_HOST}:${BRIDGE_PORT}`);
    const headers = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    };
    if (origin && isAllowedBridgeOrigin(origin)) {
      headers["access-control-allow-origin"] = origin;
    }

    // Strict Host header validation (blocks DNS rebinding)
    if (!isValidBridgeHost(host)) {
      res.writeHead(403, headers);
      res.end(JSON.stringify({ ok: false, error: "invalid_host" }));
      return;
    }
    if (!isAllowedBridgeOrigin(origin)) {
      res.writeHead(403, headers);
      res.end(JSON.stringify({ ok: false, error: "forbidden_origin" }));
      return;
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    // Only manual 6-digit pairing endpoint is callable before a paired session exists
    if (req.method === "POST" && url.pathname === "/pair/finish") {
      void readJsonBody(req).then((body) => {
        const result = bridgePairing.finishPairing({
          code: body.code,
          clientNonce: body.clientNonce,
          clientLabel: body.clientLabel,
        });
        res.writeHead(result.status, headers);
        res.end(JSON.stringify(result));
      });
      return;
    }

    // All operational calls MUST use mutual AES-256-GCM + HMAC-SHA256 encrypted /bridge/rpc
    if (req.method === "POST" && url.pathname === "/bridge/rpc") {
      void readJsonBody(req).then((envelope) => {
        try {
          const { session, payload } = bridgePairing.decryptFromClient(envelope);
          const reply = executeBridgeAction(String(payload.action || ""), payload.body || {});
          const encryptedReply = bridgePairing.encryptToClient(session, reply);
          res.writeHead(200, headers);
          res.end(JSON.stringify(encryptedReply));
        } catch (err) {
          res.writeHead(401, headers);
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "unauthorized" }));
        }
      });
      return;
    }

    // All legacy unauthenticated routes (/status, /wake-unlock, /entries-for-origin, /totp, /save-credential)
    // are permanently removed and rejected with 401.
    res.writeHead(401, headers);
    res.end(JSON.stringify({ ok: false, error: "authentication_required" }));
  });
  server.on("error", () => { /* ignore EADDRINUSE */ });
  server.listen(BRIDGE_PORT, BRIDGE_HOST);
  bridgeServer = server;
}

function versionStampPath() {
  return path.join(app.getPath("userData"), "app-version.json");
}

async function clearHttpCache() {
  await Promise.race([
    Promise.all([
      session.defaultSession.clearCache(),
      session.defaultSession.clearStorageData({ storages: ["cachestorage", "serviceworkers"] }),
    ]),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

async function clearCacheOnVersionChange() {
  const current = app.getVersion();
  await clearHttpCache();
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(versionStampPath(), JSON.stringify({ version: current }));
}

let cancelGoogleWait = null;

function cancelGoogleSignIn() {
  if (cancelGoogleWait) cancelGoogleWait(new Error("google_cancelled"));
}

function startGoogleSignIn() {
  cancelGoogleSignIn();
  return new Promise((resolve, reject) => {
    const state = crypto.randomBytes(16).toString("hex");
    let settled = false;
    let timer = null;
    const finish = (error, tokens) => {
      if (settled) return;
      settled = true;
      cancelGoogleWait = null;
      if (timer) clearTimeout(timer);
      server.close();
      if (error) reject(error);
      else resolve(tokens);
    };
    cancelGoogleWait = (error) => finish(error);
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname !== "/auth/callback") {
        res.writeHead(404);
        res.end();
        return;
      }
      if (url.searchParams.get("state") !== state) {
        res.writeHead(403);
        res.end("invalid");
        return;
      }
      const idToken = url.searchParams.get("idToken") || "";
      const accessToken = url.searchParams.get("accessToken") || "";
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<!doctype html><meta charset=utf-8><title>169</title><p>Giriş tamamlandı. 169 Password Manager penceresine dönebilirsin.</p>");
      showMainWindow();
      if (!idToken) finish(new Error("google_failed"));
      else finish(null, { idToken, accessToken });
    });
    timer = setTimeout(() => finish(new Error("google_timeout")), 180000);
    server.on("error", (error) => finish(error));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const target = `https://your-firebase-project.firebaseapp.com/desktop-auth?port=${port}&state=${encodeURIComponent(state)}`;
      shell.openExternal(target);
    });
  });
}

// v1.2.4: Ekip Merkezi Google sign-in via the system browser on the local embedded UI
// (http://localhost:<port>/ekip-auth). localhost is authorized on the Ekip Firebase project;
// Google popups inside Electron / on your-firebase-project.web.app are not.
let cancelEkipGoogleWait = null;

function cancelEkipGoogleSignIn() {
  if (cancelEkipGoogleWait) cancelEkipGoogleWait(new Error("google_cancelled"));
}

async function startEkipGoogleSignIn() {
  cancelEkipGoogleSignIn();
  const base = await startEmbeddedUiServer().catch(() => "");
  if (!base) throw new Error("ekip_google_local");
  const origin = base.replace("127.0.0.1", "localhost");
  return new Promise((resolve, reject) => {
    const state = crypto.randomBytes(16).toString("hex");
    let settled = false;
    let timer = null;
    const finish = (error, tokens) => {
      if (settled) return;
      settled = true;
      cancelEkipGoogleWait = null;
      if (timer) clearTimeout(timer);
      server.close();
      if (error) reject(error);
      else resolve(tokens);
    };
    cancelEkipGoogleWait = (error) => finish(error);
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname !== "/auth/callback") {
        res.writeHead(404);
        res.end();
        return;
      }
      if (url.searchParams.get("state") !== state) {
        res.writeHead(403);
        res.end("invalid");
        return;
      }
      const idToken = url.searchParams.get("idToken") || "";
      const accessToken = url.searchParams.get("accessToken") || "";
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<!doctype html><meta charset=utf-8><title>169</title><p>Ekip Merkezi bağlantısı tamamlandı. 169 Password Manager penceresine dönebilirsin.</p>");
      showMainWindow();
      if (!idToken && !accessToken) finish(new Error("google_failed"));
      else finish(null, { idToken, accessToken });
    });
    timer = setTimeout(() => finish(new Error("google_timeout")), 180000);
    server.on("error", (error) => finish(error));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      shell.openExternal(`${origin}/ekip-auth?port=${port}&state=${encodeURIComponent(state)}`);
    });
  });
}

function lockAll() {
  bridgeEntries = [];
  bridgeVaults = [];
  vaultState = { ...vaultState, unlocked: false };
  refreshTray();
  if (win && !win.isDestroyed()) win.webContents.send("pm169:lock");
}

function sleepLock() {
  if (win && !win.isDestroyed()) win.webContents.send("pm169:sleep");
}

function startupFile() {
  return path.join(app.getPath("userData"), "startup.json");
}

function readStartupPref() {
  try {
    const parsed = JSON.parse(fs.readFileSync(startupFile(), "utf8"));
    if (typeof parsed.openAtLogin === "boolean") return parsed.openAtLogin;
  } catch {
    /* first launch defaults to on */
  }
  return true;
}

function applyStartup(enabled) {
  const openAtLogin = Boolean(enabled);
  // Store build: start-up is the package StartupTask (on/off in Windows Settings > Apps > Startup).
  if (STORE_BUILD) { /* nothing to register */ }
  else if (mac.isMac) mac.setOpenAtLogin(openAtLogin);
  else app.setLoginItemSettings({
    openAtLogin,
    openAsHidden: true,
    args: openAtLogin ? ["--hidden"] : [],
  });
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(startupFile(), JSON.stringify({ openAtLogin }));
  return openAtLogin;
}

function bioFile() {
  return path.join(app.getPath("userData"), "quick-unlock.json");
}

function readBioStore() {
  try {
    return JSON.parse(fs.readFileSync(bioFile(), "utf8"));
  } catch {
    return {};
  }
}

function writeBioStore(store) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(bioFile(), JSON.stringify(store));
}

// v1.1.7: Windows Hello is invoked from the renderer through Chromium's native
// WebAuthn platform authenticator (webauthn.dll). No PowerShell, no temporary
// .ps1 files (which antivirus tools such as Kaspersky may block or delete).
// The main process only keeps the DPAPI-protected (safeStorage) secret store.

async function bioAvailable() {
  if (process.platform === "darwin") return Boolean(systemPreferences.canPromptTouchID && systemPreferences.canPromptTouchID());
  if (process.platform === "win32") return true;
  return false;
}

async function bioVerify(reason) {
  if (process.platform === "darwin") {
    await systemPreferences.promptTouchID(reason || "169 Password Manager");
    return true;
  }
  throw new Error("biometric_unavailable");
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // v1.2.39: the silent installer relaunches with --updated; confirm the update finished.
  if (process.argv.includes("--updated")) {
    setTimeout(() => {
      const en = vaultState.lang === "en";
      showDesktopNotification({
        title: en ? "Update complete" : "Güncelleme tamamlandı",
        body: en ? `169 Password Manager ${app.getVersion()} is ready.` : `169 Password Manager ${app.getVersion()} hazır.`,
      });
    }, 1500);
  }
  app.userAgentFallback = desktopUserAgent();
  const allowedPermission = (permission) =>
    permission === "clipboard-sanitized-write" ||
    permission === "clipboard-read" ||
    // Needed so Chromium can show the native Windows Hello / platform passkey dialog (WebAuthn).
    permission === "publickey-credentials-get" ||
    permission === "publickey-credentials-create";
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowedPermission(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowedPermission(permission));
  await startEmbeddedUiServer().catch(() => "");
  createWindow();
  applyStartup(readStartupPref());
  startNativeIpcServer();
  startLocalBridge();
  registerChromiumHosts();
  // v1.2.59: Windows passkey manager. Only a Store (MSIX) install has the package identity Windows needs to
  // start the helper, so only there is 169 added to Settings > Accounts > Passkeys > Advanced options.
  passkeyProvider.start().then((ok) => {
    if (ok && STORE_BUILD) return passkeyProvider.register();
    return null;
  }).catch(() => undefined);
  // v1.2.56: an app-folder extension copy older than the one this app ships is replaced (the browser loads it on restart).
  try { refreshInstalledExtensions(); } catch { /* best effort */ }
  if (mac.isMac) mac.refreshBrowserHosts(macHostManifests());
  await clearCacheOnVersionChange().catch(() => undefined);
  // Always drop stale HTTP/SW caches on embedded startup. Never touch indexdb/localstorage
  // (remembered accounts and offline backups must be preserved).
  await clearHttpCache().catch(() => undefined);
  if (embeddedUiUrl) {
    await session.defaultSession.clearStorageData({ storages: ["serviceworkers", "cachestorage"] }).catch(() => undefined);
  }
  await loadMainWindow();
  tray = new Tray(loadTrayIcon(false));
  refreshTray();
  tray.on("click", () => showMainWindow({ focusUnlock: !vaultState.unlocked }));
  tray.on("double-click", () => showMainWindow({ focusUnlock: !vaultState.unlocked }));
  applyGlobalShortcuts(loadSavedShortcuts());
  powerMonitor.on("suspend", sleepLock);
  powerMonitor.on("lock-screen", sleepLock);
});

// macOS: a click on the Dock icon brings the closed (hidden) window back.
const launchedAt = Date.now();
app.on("activate", (_event, hasVisibleWindows) => {
  // A silent start with the Mac also reports «activate»; it must stay in the menu bar.
  if (hasVisibleWindows || (START_HIDDEN && Date.now() - launchedAt < 5000)) return;
  showMainWindow({ focusUnlock: !vaultState.unlocked });
});

app.on("before-quit", () => {
  isQuitting = true;
  app.isQuiting = true;
});
app.on("window-all-closed", (event) => event.preventDefault());
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  passkeyProvider.stop();
  if (bridgeServer) {
    try { bridgeServer.close(); } catch { /* ignore */ }
    bridgeServer = null;
  }
  if (nativeIpcServer) {
    try { nativeIpcServer.close(); } catch { /* ignore */ }
    nativeIpcServer = null;
  }
  try { fs.unlinkSync(nativeIpcConfigPath()); } catch { /* ignore */ }
  if (staticAppServer) {
    try { staticAppServer.close(); } catch { /* ignore */ }
    staticAppServer = null;
  }
});

// v1.2.59: Windows passkey manager.
const passkeyProvider = createPasskeyProvider({
  app,
  getWindow: () => win,
  isUnlocked: () => vaultState.unlocked,
  showWindow: () => showMainWindow({ focusUnlock: !vaultState.unlocked }),
  log: (msg) => console.warn(msg),
});
ipcMain.handle("pm169:passkey-answer", (_event, id, value) => passkeyProvider.answer(id, value && typeof value === "object" ? value : {}));
ipcMain.handle("pm169:passkey-sync", (_event, list) => (vaultState.unlocked ? passkeyProvider.syncCredentials(list) : { ok: false }));
ipcMain.handle("pm169:passkey-status", () => passkeyProvider.status());
ipcMain.handle("pm169:passkey-register", () => (STORE_BUILD ? passkeyProvider.register() : { ok: false, error: "store_only" }));
ipcMain.handle("pm169:passkey-show", () => { passkeyProvider.showForPasskey(); return true; });

ipcMain.handle("pm169:active-window", () => activeWindow());
ipcMain.handle("pm169:autotype", async (_event, payload) => autotype(payload || {}));
ipcMain.handle("pm169:platform", () => process.platform);
ipcMain.handle("pm169:clipboard-write-secret", (_event, value) => {
  if (mac.isMac) return mac.copySecret(value);
  return writeSecretToClipboard(clipboard, value, process.platform);
});
ipcMain.handle("pm169:clipboard-clear", (_event, expected) => {
  return clearClipboardIfExactMatch(clipboard, expected).cleared;
});
ipcMain.handle("pm169:sync-bridge-entries", (_event, entries) => {
  if (!vaultState.unlocked || !Array.isArray(entries)) {
    bridgeEntries = [];
    return true;
  }
  bridgeEntries = entries.slice(0, 5000).map((e) => ({
    id: String(e.id || ""),
    account: String(e.account || ""),
    name: String(e.name || ""),
    url: String(e.url || ""),
    user: String(e.user || ""),
    pass: String(e.pass || ""),
    totp: String(e.totp || ""),
  }));
  return true;
});
ipcMain.handle("pm169:set-vault-state", (_event, next) => {
  if (next && !next.unlocked) bridgeEntries = [];
  if (next && typeof next === "object") {
    bridgeVaults = next.unlocked && Array.isArray(next.vaults)
      ? next.vaults.slice(0, 20).map((v) => ({ id: String(v.id || "").slice(0, 200), label: String(v.label || "").slice(0, 120), kind: ["personal", "office", "ekip"].includes(v.kind) ? v.kind : "personal", locked: Boolean(v.locked) })).filter((v) => v.id)
      : [];
    vaultState = {
      unlocked: Boolean(next.unlocked),
      accountCount: Number(next.accountCount) || 0,
      lang: next.lang === "en" ? "en" : "tr",
      clipboardSeconds: Number(next.clipboardSeconds) || 30,
    };
    refreshTray();
    applyWindowMode(vaultState.unlocked);
  }
  return true;
});
// v1.2.37: the renderer says which locked screen is showing: «unlock» (remembered account → small Sticky-style
// password + Hello window) or «signin» (first sign-in, taller). Only resizes while the window is compact.
ipcMain.handle("pm169:set-locked-screen", (_event, kind) => {
  const next = kind === "unlock" ? "unlock" : "signin";
  if (next === lockedScreen) return true;
  lockedScreen = next;
  if (win && !win.isDestroyed() && windowMode === "compact") {
    const b = win.getBounds();
    const s = compactSize();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    win.setResizable(true);
    win.setBounds({ x: Math.round(cx - s.width / 2), y: Math.round(cy - s.height / 2), width: s.width, height: s.height });
    win.setResizable(false);
  }
  return true;
});ipcMain.handle("pm169:detect-browsers", () => detectBrowsers());
ipcMain.handle("pm169:install-extension", (_event, browserId) => installExtension(String(browserId || "")));
ipcMain.handle("pm169:get-app-url", () => resolvedUrl());
ipcMain.handle("pm169:set-app-url", (_event, url) => {
  const next = String(url || "").trim().replace(/\/$/, "");
  if (!next) {
    appUrl = "";
  } else {
    const parsed = new URL(next);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) throw new Error("invalid_api");
    appUrl = next;
  }
  if (win) win.loadURL(resolvedUrl());
  return resolvedUrl();
});
ipcMain.handle("pm169:set-startup", (_event, enabled) => applyStartup(enabled));
ipcMain.handle("pm169:get-startup", () => readStartupPref());
ipcMain.handle("pm169:bio-status", async () => ({
  available: await bioAvailable(),
  enrolled: Object.keys(readBioStore()).length > 0,
  platform: process.platform,
}));
ipcMain.handle("pm169:bio-enable", async (_event, email, secret) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("safe_storage_unavailable");
  // Legacy handler: on Windows, user verification now happens in the renderer via WebAuthn.
  if (process.platform === "darwin") await bioVerify("169 Password Manager biyometri");
  const store = readBioStore();
  store[String(email || "").toLowerCase()] = safeStorage.encryptString(String(secret || "")).toString("base64");
  writeBioStore(store);
  return true;
});
ipcMain.handle("pm169:bio-unlock", async (_event, email, reason) => {
  const packed = readBioStore()[String(email || "").toLowerCase()];
  if (!packed) throw new Error("biometric_unenrolled");
  if (process.platform === "darwin") await bioVerify(reason || "169 Password Manager");
  else throw new Error("biometric_unavailable");
  return safeStorage.decryptString(Buffer.from(packed, "base64"));
});
ipcMain.handle("pm169:google-sign-in", () => startGoogleSignIn());
ipcMain.handle("pm169:google-cancel", () => {
  cancelGoogleSignIn();
  return true;
});
ipcMain.handle("pm169:ekip-google-sign-in", () => startEkipGoogleSignIn());
ipcMain.handle("pm169:ekip-google-cancel", () => {
  cancelEkipGoogleSignIn();
  return true;
});
ipcMain.handle("pm169:version", () => app.getVersion());
ipcMain.handle("pm169:check-updates", async () => {
  const manifest = await readManifest();
  // Store build: Microsoft Store installs updates; never offer the in-app installer.
  if (STORE_BUILD) return { ...manifest, desktopUpdate: false, storeBuild: true, currentVersion: app.getVersion() };
  return {
    ...manifest,
    desktopUpdate: hasPackageFor(manifest) && newer(packageVersion(manifest), app.getVersion()),
    desktopVersion: packageVersion(manifest),
    currentVersion: app.getVersion(),
  };
});
ipcMain.handle("pm169:download-update", async (event) => {
  if (STORE_BUILD) return { ok: false, error: "store" };
  const manifest = await readManifest();
  if (!hasPackageFor(manifest) || !newer(packageVersion(manifest), app.getVersion())) return { ok: false, error: "current" };
  await downloadAndVerify(manifest, (percent) => event.sender.send("pm169:update-progress", percent));
  return { ok: true };
});
ipcMain.handle("pm169:install-update", async () => {
  const dest = require("./updater.cjs").installerPath();
  // v1.2.39: between "app closes" and "new version opens" there are ~20-40 s of silent install; tell the user so
  // they do not wonder what happened. The toast stays in the Windows notification centre after the app quits.
  if (process.platform === "win32") {
    const en = vaultState.lang === "en";
    showDesktopNotification({
      title: en ? "Installing the update…" : "Güncelleme kuruluyor…",
      body: en ? "169 Password Manager will open again by itself in a moment. No need to do anything." : "169 Password Manager birazdan kendiliğinden yeniden açılacak. Bir şey yapmana gerek yok.",
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  await installAndRelaunch(dest);
  isQuitting = true;
  app.isQuiting = true;
  app.quit();
});
ipcMain.handle("pm169:reload", async () => {
  await clearHttpCache().catch(() => undefined);
  if (win) await win.webContents.reloadIgnoringCache();
  return true;
});
// v1.1.7 DPAPI secret store used after the renderer verified Windows Hello via WebAuthn.
ipcMain.handle("pm169:bio-store-save", (_event, email, secret) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("safe_storage_unavailable");
  const store = readBioStore();
  store[String(email || "").toLowerCase()] = safeStorage.encryptString(String(secret || "")).toString("base64");
  writeBioStore(store);
  return true;
});
ipcMain.handle("pm169:bio-store-read", (_event, email) => {
  if (mac.isMac) return null; // on macOS the secret is only given out by bio-unlock, after Touch ID
  const packed = readBioStore()[String(email || "").toLowerCase()];
  if (!packed) return null;
  if (!safeStorage.isEncryptionAvailable()) throw new Error("safe_storage_unavailable");
  try {
    return safeStorage.decryptString(Buffer.from(packed, "base64"));
  } catch {
    return null;
  }
});
ipcMain.handle("pm169:bio-clear", (_event, email) => {
  const store = readBioStore();
  delete store[String(email || "").toLowerCase()];
  writeBioStore(store);
  return true;
});


// v1.2.0: Secret Key DPAPI store, Offline Encrypted Cache mirror, and Bridge Pairing Token
function secretKeyFile() {
  return path.join(app.getPath("userData"), "secret-keys.json");
}

function readSecretKeyStore() {
  try {
    return JSON.parse(fs.readFileSync(secretKeyFile(), "utf8"));
  } catch {
    return {};
  }
}

function writeSecretKeyStore(store) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(secretKeyFile(), JSON.stringify(store), { mode: 0o600 });
}

ipcMain.handle("pm169:secret-key-save", (_event, email, key) => {
  const store = readSecretKeyStore();
  const norm = String(email || "").toLowerCase();
  const val = String(key || "");
  if (!norm || !val) return false;
  // v1.2.48: never write the Secret Key as plain text. Without the OS key store (DPAPI / Keychain / libsecret)
  // it stays in memory for this session only.
  if (!safeStorage.isEncryptionAvailable()) return false;
  store[norm] = { encrypted: safeStorage.encryptString(val).toString("base64") };
  writeSecretKeyStore(store);
  return true;
});

ipcMain.handle("pm169:secret-key-read", (_event, email) => {
  const entry = readSecretKeyStore()[String(email || "").toLowerCase()];
  if (!entry) return null;
  if (entry.encrypted && safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(entry.encrypted, "base64"));
    } catch {
      return null;
    }
  }
  if (typeof entry.plain !== "string") return null;
  // v1.2.48: an older plain-text entry is moved into the OS key store the first time it can be.
  if (safeStorage.isEncryptionAvailable()) {
    try {
      const store = readSecretKeyStore();
      store[String(email || "").toLowerCase()] = { encrypted: safeStorage.encryptString(entry.plain).toString("base64") };
      writeSecretKeyStore(store);
    } catch { /* keep the old entry */ }
  }
  return entry.plain;
});

ipcMain.handle("pm169:secret-key-clear", (_event, email) => {
  const store = readSecretKeyStore();
  delete store[String(email || "").toLowerCase()];
  writeSecretKeyStore(store);
  return true;
});

// v1.2.52: the key that opens a remembered vault. The vault data stays in the app's browser storage, its key only here,
// sealed by the OS (DPAPI / Keychain / libsecret): copying the browser storage alone is no longer enough.
function deviceKeyFile() {
  return path.join(app.getPath("userData"), "device-keys.json");
}

function readDeviceKeyStore() {
  try {
    return JSON.parse(fs.readFileSync(deviceKeyFile(), "utf8")) || {};
  } catch {
    return {};
  }
}

function writeDeviceKeyStore(store) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(deviceKeyFile(), JSON.stringify(store), { mode: 0o600 });
}

ipcMain.handle("pm169:device-key-save", (_event, id, key) => {
  const norm = String(id || "").toLowerCase();
  const val = String(key || "");
  if (!norm || !val || !safeStorage.isEncryptionAvailable()) return false;
  const store = readDeviceKeyStore();
  store[norm] = safeStorage.encryptString(val).toString("base64");
  writeDeviceKeyStore(store);
  return true;
});

ipcMain.handle("pm169:device-key-read", (_event, id) => {
  const packed = readDeviceKeyStore()[String(id || "").toLowerCase()];
  if (!packed || !safeStorage.isEncryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(Buffer.from(packed, "base64"));
  } catch {
    return null;
  }
});

ipcMain.handle("pm169:device-key-clear", (_event, id) => {
  const store = readDeviceKeyStore();
  delete store[String(id || "").toLowerCase()];
  writeDeviceKeyStore(store);
  return true;
});

function offlineCachePath(email) {
  const hash = nodeCrypto.createHash("sha256").update(String(email || "").toLowerCase()).digest("hex");
  const dir = path.join(app.getPath("userData"), "offline-cache");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${hash}.json`);
}

ipcMain.handle("pm169:offline-cache-save", (_event, email, bundleJson) => {
  try {
    fs.writeFileSync(offlineCachePath(email), String(bundleJson || ""), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("pm169:offline-cache-read", (_event, email) => {
  try {
    const file = offlineCachePath(email);
    if (!fs.existsSync(file)) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
});

ipcMain.handle("pm169:offline-cache-clear", (_event, email) => {
  try {
    const file = offlineCachePath(email);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("pm169:bridge-pair-start", () => bridgePairing.startPairing());
ipcMain.handle("pm169:bridge-pair-status", () => bridgePairing.getPairingStatus());
ipcMain.handle("pm169:bridge-pair-revoke", () => bridgePairing.revokeAllSessions());
ipcMain.handle("pm169:native-messaging-status", () => ({
  hostName: "com.onaltiyadokuz.passwordmanager",
  ipcReady: Boolean(nativeIpcServer && nativeIpcPort > 0),
  platform: process.platform,
}));

// 6-copy atomic GFS offline encrypted backup rotation (3 daily + 2 weekly + 1 monthly)
// v1.2.18: backups live in a visible, user-selectable folder — default Documents\169 Password Manager\Yedekler
// (was hidden in AppData\Roaming\…\offline-backups; moved once, automatically). Files are encrypted.
const backupLocationFile = () => path.join(app.getPath("userData"), "backup-location.json");
const legacyBackupDir = () => path.join(app.getPath("userData"), "offline-backups");
function defaultBackupDir() {
  return path.join(app.getPath("documents"), "169 Password Manager", "Yedekler");
}
function backupDir() {
  try {
    const saved = JSON.parse(fs.readFileSync(backupLocationFile(), "utf8"));
    if (saved && typeof saved.dir === "string" && path.isAbsolute(saved.dir)) return saved.dir;
  } catch { /* default */ }
  return defaultBackupDir();
}
function moveBackups(fromDir, toDir) {
  if (!fs.existsSync(fromDir) || path.resolve(fromDir) === path.resolve(toDir)) return 0;
  fs.mkdirSync(toDir, { recursive: true });
  let moved = 0;
  for (const name of fs.readdirSync(fromDir)) {
    if (!/^[0-9a-f]{24}$/.test(name)) continue;
    const src = path.join(fromDir, name);
    const dst = path.join(toDir, name);
    if (fs.existsSync(dst)) continue;
    fs.cpSync(src, dst, { recursive: true });
    fs.rmSync(src, { recursive: true, force: true });
    moved += 1;
  }
  return moved;
}
let backupMigrated = false;
function ensureBackupDir() {
  const dir = backupDir();
  if (!backupMigrated) {
    backupMigrated = true;
    try {
      moveBackups(legacyBackupDir(), dir);
      if (fs.existsSync(legacyBackupDir()) && fs.readdirSync(legacyBackupDir()).length === 0) fs.rmdirSync(legacyBackupDir());
    } catch (error) { console.warn("[backup] move from AppData failed:", error && error.message); }
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
ipcMain.handle("pm169:backup-save", (_event, accountId, envelope) => {
  return saveRotatingBackup(ensureBackupDir(), accountId, envelope || {});
});
ipcMain.handle("pm169:backup-list", (_event, accountId) => {
  return listRotatingBackups(ensureBackupDir(), accountId);
});
ipcMain.handle("pm169:backup-read", (_event, accountId, slot) => {
  const dir = ensureBackupDir();
  return slot ? readBackupSlot(dir, accountId, slot) : readLatestBackup(dir, accountId);
});
ipcMain.handle("pm169:backup-clear", (_event, accountId) => {
  return clearRotatingBackups(ensureBackupDir(), accountId);
});
ipcMain.handle("pm169:backup-location", () => {
  const dir = ensureBackupDir();
  return { dir, isDefault: path.resolve(dir) === path.resolve(defaultBackupDir()) };
});
ipcMain.handle("pm169:backup-location-choose", async (event) => {
  const from = ensureBackupDir();
  const win = BrowserWindow.fromWebContents(event.sender) || undefined;
  const res = await dialog.showOpenDialog(win, {
    title: "Yedek klasörünü seç",
    defaultPath: from,
    properties: ["openDirectory", "createDirectory", "promptToCreate"],
  });
  if (res.canceled || !res.filePaths[0]) return { dir: from, changed: false };
  const to = res.filePaths[0];
  fs.mkdirSync(to, { recursive: true });
  const moved = moveBackups(from, to);
  fs.writeFileSync(backupLocationFile(), JSON.stringify({ dir: to }, null, 2));
  return { dir: to, changed: true, moved };
});
ipcMain.handle("pm169:backup-location-reset", () => {
  const from = ensureBackupDir();
  const to = defaultBackupDir();
  const moved = moveBackups(from, to);
  try { fs.rmSync(backupLocationFile(), { force: true }); } catch { /* ignore */ }
  fs.mkdirSync(to, { recursive: true });
  return { dir: to, changed: true, moved };
});
ipcMain.handle("pm169:backup-location-open", () => shell.openPath(ensureBackupDir()));


// Crypto v2: 5-attempt tamper-resistant local PIN failure counter (wipes DPAPI Secret Key & bio wrap on 5th failure)
const pinAttemptStore = createPinAttemptStore({
  filePath: path.join(app.getPath("userData"), "pin-attempts.json"),
  maxAttempts: 5,
  onLockout: (accountKey) => {
    const norm = String(accountKey || "").trim().toLowerCase();
    if (!norm) return;
    try {
      const skStore = readSecretKeyStore();
      if (norm in skStore) {
        delete skStore[norm];
        writeSecretKeyStore(skStore);
      }
    } catch { /* ignore */ }
    try {
      const bStore = readBioStore();
      if (norm in bStore) {
        delete bStore[norm];
        writeBioStore(bStore);
      }
    } catch { /* ignore */ }
  },
});

ipcMain.handle("pm169:pin-attempt-status", (_event, accountKey) => pinAttemptStore.status(accountKey));
ipcMain.handle("pm169:pin-attempt-fail", (_event, accountKey) => pinAttemptStore.recordFailure(accountKey));
ipcMain.handle("pm169:pin-attempt-reset", (_event, accountKey) => pinAttemptStore.reset(accountKey));

function showDesktopNotification(payload) {
  try {
    if (!Notification || typeof Notification.isSupported !== "function" || !Notification.isSupported()) return false;
    const title = String(payload?.title || "169 Password Manager").trim().slice(0, 140);
    const body = String(payload?.body || "").trim().slice(0, 400);
    if (!title) return false;
    const iconPath = path.join(__dirname, "build", "icon.png");
    const n = new Notification({
      title,
      body,
      ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    });
    n.on("click", () => {
      showMainWindow({ focusUnlock: !vaultState.unlocked });
    });
    n.show();
    return true;
  } catch {
    return false;
  }
}

ipcMain.handle("desktop:notify", (_event, payload) => showDesktopNotification(payload));
ipcMain.handle("pm169:notify", (_event, payload) => showDesktopNotification(payload));

ipcMain.handle("desktop:detect-browsers", () => detectBookmarkBrowsers());
ipcMain.handle("desktop:import-bookmarks", (_event, browserId) => importBrowserBookmarks(browserId));
ipcMain.handle("desktop:read-saved-wifi", () => readSavedWifi());
ipcMain.handle("desktop:export-bookmarks", (_event, browserId, bookmarks) => exportBrowserBookmarks(browserId, bookmarks));

const DEFAULT_GLOBAL_SHORTCUTS = {
  globalSearch: "CommandOrControl+Shift+Space",
  globalQuickFill: "CommandOrControl+Shift+L",
  globalOpenApp: "CommandOrControl+Shift+P",
  globalLockAll: "CommandOrControl+Shift+K",
};

// v1.2.15: quick search from anywhere. The window that was in front is remembered (for «fill this window»),
// the app comes forward with the search box; after copying / filling it steps back so you return to your work.
let paletteTarget = Promise.resolve(null);
let paletteWasHidden = false;
async function openPalette(mode) {
  if (!win || win.isDestroyed()) return;
  paletteTarget = activeWindow().catch(() => null);
  // macOS: read the app in front before ours comes forward (takes a few hundredths of a second).
  if (mac.isMac) {
    const inFront = await paletteTarget;
    if (win.isDestroyed()) return;
    if (inFront && inFront.bundleId === "com.onaltiyadokuz.passwordmanager") paletteTarget = Promise.resolve(null);
  }
  paletteWasHidden = !win.isVisible() || win.isMinimized();
  showMainWindow({ focusUnlock: !vaultState.unlocked });
  win.webContents.send("pm169:palette", mode);
}
function stepBackFromPalette() {
  if (!win || win.isDestroyed()) return;
  if (mac.isMac) {
    if (paletteWasHidden) mac.hideWindow(win);
    app.hide(); // gives the keyboard back to the app you came from
    return;
  }
  if (paletteWasHidden) win.hide();
  else win.minimize();
}
ipcMain.handle("pm169:palette-target", async () => {
  const t = await paletteTarget;
  return t && (t.title || t.process) ? { title: String(t.title || ""), process: String(t.process || "") } : null;
});
ipcMain.handle("pm169:palette-done", () => { stepBackFromPalette(); return true; });
ipcMain.handle("pm169:palette-fill", async (_event, payload) => {
  const target = await paletteTarget;
  if (mac.isMac && !target?.bundleId) return { ok: false, error: "window_unknown" };
  stepBackFromPalette();
  await new Promise((resolve) => setTimeout(resolve, 350));
  const fields = Array.isArray(payload?.fields) ? payload.fields.filter((f) => typeof f === "string").slice(0, 4) : undefined;
  return autotype({ username: payload?.username || "", password: payload?.password || "", fields, submit: Boolean(payload?.submit), bundleId: target?.bundleId || "" });
});

function shortcutsFilePath() {
  return path.join(app.getPath("userData"), "shortcuts.json");
}

function loadSavedShortcuts() {
  try {
    const raw = JSON.parse(fs.readFileSync(shortcutsFilePath(), "utf8"));
    return { ...DEFAULT_GLOBAL_SHORTCUTS, ...(raw && typeof raw === "object" ? raw : {}) };
  } catch {
    return { ...DEFAULT_GLOBAL_SHORTCUTS };
  }
}

function applyGlobalShortcuts(map) {
  const next = { ...DEFAULT_GLOBAL_SHORTCUTS, ...(map && typeof map === "object" ? map : {}) };
  const failed = [];
  try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  const handlers = [
    ["globalLockAll", next.globalLockAll, () => lockAll()],
    ["globalOpenApp", next.globalOpenApp, () => showMainWindow({ focusUnlock: !vaultState.unlocked })],
    ["globalQuickFill", next.globalQuickFill, () => openPalette("fill")],
    ["globalSearch", next.globalSearch, () => openPalette("search")],
  ];
  for (const [key, accel, handler] of handlers) {
    const cleaned = String(accel || "").trim();
    if (!cleaned) continue;
    try {
      const ok = globalShortcut.register(cleaned, handler);
      if (!ok) failed.push(key);
    } catch {
      failed.push(key);
    }
  }
  return { ok: failed.length === 0, failed };
}

ipcMain.handle("desktop:set-shortcuts", (_event, map) => {
  const sanitized = {
    globalSearch: String(map?.globalSearch || DEFAULT_GLOBAL_SHORTCUTS.globalSearch).trim(),
    globalQuickFill: String(map?.globalQuickFill || DEFAULT_GLOBAL_SHORTCUTS.globalQuickFill).trim(),
    globalOpenApp: String(map?.globalOpenApp || DEFAULT_GLOBAL_SHORTCUTS.globalOpenApp).trim(),
    globalLockAll: String(map?.globalLockAll || DEFAULT_GLOBAL_SHORTCUTS.globalLockAll).trim(),
  };
  try {
    fs.writeFileSync(shortcutsFilePath(), JSON.stringify(sanitized, null, 2), "utf8");
  } catch { /* ignore */ }
  return applyGlobalShortcuts(sanitized);
});
