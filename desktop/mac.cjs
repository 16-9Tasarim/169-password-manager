// Everything that is specific to macOS lives here; main.cjs only calls into it when process.platform is "darwin".
const { app, Menu, clipboard, systemPreferences } = require("electron");
const { execFile, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const isMac = process.platform === "darwin";

function helperPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "pm169-mac-helper")
    : path.join(__dirname, "dist-native", "pm169-mac-helper");
}

// Values go over stdin, never on the command line.
function runHelper(mode, input = "", timeout = 3000) {
  return new Promise((resolve, reject) => {
    const child = execFile(helperPath(), [mode], { timeout }, (error, stdout) => {
      if (error) return reject(error);
      try { resolve(JSON.parse(stdout)); } catch (parseError) { reject(parseError); }
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

function frontApp() {
  return runHelper("--front");
}

async function typeInto({ username, password, fields, submit, bundleId }) {
  // Shows the macOS «Accessibility» request the first time; typing needs that permission.
  if (!systemPreferences.isTrustedAccessibilityClient(true)) return { ok: false, error: "mac_accessibility" };
  return runHelper("--type", JSON.stringify({ username, password, fields: fields || [], submit: Boolean(submit), bundleId: bundleId || "" }), 15000);
}

function copySecret(text) {
  const value = String(text || "");
  const res = spawnSync(helperPath(), ["--clip"], { input: value, timeout: 2000 });
  if (res.status !== 0 || clipboard.readText() !== value) clipboard.writeText(value);
  return { ok: clipboard.readText() === value, winHistoryExcluded: false };
}

// A copy opened from the .dmg or the Downloads folder must not register itself to start with the Mac.
function setOpenAtLogin(openAtLogin) {
  if (app.isPackaged && app.isInApplicationsFolder()) app.setLoginItemSettings({ openAtLogin });
}

function openedAtLogin() {
  return Boolean(app.getLoginItemSettings().wasOpenedAtLogin);
}

function showDock() {
  if (!app.dock.isVisible()) void app.dock.show();
}

function hideWindow(win) {
  if (win.isFullScreen()) {
    win.once("leave-full-screen", () => hideWindow(win));
    win.setFullScreen(false);
    return;
  }
  win.hide();
  app.dock.hide();
}

function setAppMenu(lang, { show, lock }) {
  const en = lang === "en";
  const l = (tr, english) => (en ? english : tr);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: "169 Password Manager",
      submenu: [
        { role: "about", label: l("169 Password Manager Hakkında", "About 169 Password Manager") },
        { type: "separator" },
        { label: l("Kasayı Kilitle", "Lock Vault"), click: lock },
        { type: "separator" },
        { role: "hide", label: l("Gizle", "Hide") },
        { role: "hideOthers", label: l("Diğerlerini Gizle", "Hide Others") },
        { type: "separator" },
        { role: "quit", label: l("Çıkış Yap", "Quit") },
      ],
    },
    {
      label: l("Düzen", "Edit"),
      submenu: [
        { role: "undo", label: l("Geri Al", "Undo") },
        { role: "redo", label: l("Yinele", "Redo") },
        { type: "separator" },
        { role: "cut", label: l("Kes", "Cut") },
        { role: "copy", label: l("Kopyala", "Copy") },
        { role: "paste", label: l("Yapıştır", "Paste") },
        { role: "selectAll", label: l("Tümünü Seç", "Select All") },
      ],
    },
    {
      label: l("Pencere", "Window"),
      submenu: [
        { label: l("169 Password Manager'ı Göster", "Show 169 Password Manager"), click: show },
        { role: "minimize", label: l("Küçült", "Minimize") },
        { role: "togglefullscreen", label: l("Tam Ekran", "Full Screen") },
        { role: "close", label: l("Pencereyi Kapat", "Close Window") },
      ],
    },
  ]));
}

// If the app was moved, browsers that were already connected must find the helper at its new place.
function refreshBrowserHosts(manifestFiles) {
  // v1.2.34: also bring Chromium allowed_origins up to date (Chrome Web Store copy has its own ID).
  // Lazy require: extensions.cjs requires this file inside hostBinary().
  const { CHROMIUM_IDS, CHROME_STORE_ID } = require("./extensions.cjs");
  // v1.2.36: every Chromium ID (unpacked, Chrome Web Store, Edge Add-ons); CHROME_STORE_ID kept for the old check.
  const wanted = (CHROMIUM_IDS || [CHROME_STORE_ID]).map((id) => `chrome-extension://${id}/`);
  for (const file of manifestFiles) {
    try {
      const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
      const next = { ...manifest, path: helperPath() };
      let changed = manifest.path !== next.path;
      if (Array.isArray(manifest.allowed_origins)) {
        const merged = [...new Set([...manifest.allowed_origins, ...wanted])];
        if (merged.length !== manifest.allowed_origins.length) { next.allowed_origins = merged; changed = true; }
      }
      if (changed) fs.writeFileSync(file, JSON.stringify(next, null, 2));
    } catch { /* not connected */ }
  }
}

module.exports = { isMac, helperPath, frontApp, typeInto, copySecret, setOpenAtLogin, openedAtLogin, showDock, hideWindow, setAppMenu, refreshBrowserHosts };
