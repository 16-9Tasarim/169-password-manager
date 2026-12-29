const { app, clipboard, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const HOST_NAME = "com.onaltiyadokuz.passwordmanager";
const CHROME_ID = "bhlonnokblpnngjmmjmagnbkebhcjkfg";
// v1.2.34: the copy published (unlisted) on the Chrome Web Store gets its own ID; Edge installs the same store copy.
const CHROME_STORE_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
// v1.2.36: Microsoft Edge Add-ons (hidden) store copy — its own ID.
const EDGE_STORE_ID = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const CHROMIUM_IDS = [CHROME_ID, CHROME_STORE_ID, EDGE_STORE_ID];
// v1.2.48: once the Chrome Web Store listing is approved, Chrome / Opera / Brave / Vivaldi install from the store page
// (Opera offers its «Install Chrome Extensions» step there; no separate Opera add-ons submission, the owner's choice).
// v1.2.60: approved and public (chromewebstore.google.com/detail/…/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa) → one click from the app.
const CHROME_STORE_LIVE = true;
const CHROME_STORE_URL = `https://chromewebstore.google.com/detail/${CHROME_STORE_ID}`;
// Edge, too, until its own Add-ons listing is approved: Edge installs Chrome Web Store extensions after one
// «Allow extensions from other stores» click — far simpler than loading a folder in developer mode.
const STORE_BROWSERS = ["chrome", "opera", "brave", "vivaldi", "edge"];
const FIREFOX_ID = "password-manager@example.com";
const FIREFOX_XPI_URL = "https://your-firebase-project.web.app/downloads/169-firefox-extension.xpi";

function bundledRoot() {
  if (app.isPackaged) return path.join(process.resourcesPath, "extensions");
  return path.join(__dirname, "..", "extensions");
}

function userExtRoot() {
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "169 Password Manager", "Extensions");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "169 Password Manager", "Browser Extensions");
  }
  return path.join(os.homedir(), ".local", "share", "169 Password Manager", "Extensions");
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dest);
    else fs.copyFileSync(src, dest);
  }
}

// v1.2.56: an extension installed from the app's folder (Chrome, Edge, Brave, Opera before the stores) is a copy of the
// bundled files. The app refreshes that copy at start-up when it ships a newer one; the browser loads it on its next start.
function manifestVersion(dir) {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).version || "");
  } catch {
    return "";
  }
}

function olderVersion(a, b) {
  const pa = String(a).split(".").map((n) => Number(n) || 0);
  const pb = String(b).split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}

const refreshedThisRun = new Map(); // browserId -> { from, to }

function refreshInstalledExtensions() {
  const latest = manifestVersion(path.join(bundledRoot(), "chromium"));
  if (!latest) return [];
  const root = userExtRoot();
  let names = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("native-messaging") && !d.name.endsWith(".new")).map((d) => d.name); } catch { return []; }
  const updated = [];
  for (const name of names) {
    const dest = path.join(root, name);
    const have = manifestVersion(dest);
    if (!have || !olderVersion(have, latest)) continue;
    const staged = `${dest}.new`;
    try {
      fs.rmSync(staged, { recursive: true, force: true });
      copyDir(path.join(bundledRoot(), "chromium"), staged);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.renameSync(staged, dest);
      refreshedThisRun.set(name, { from: have, to: latest });
      updated.push({ browserId: name, from: have, to: latest });
    } catch {
      fs.rmSync(staged, { recursive: true, force: true });
    }
  }
  return updated;
}

function extensionState(browserId) {
  const installed = manifestVersion(path.join(userExtRoot(), browserId));
  const latest = manifestVersion(path.join(bundledRoot(), "chromium"));
  const refreshed = refreshedThisRun.get(browserId) || null;
  return { extInstalled: installed, extLatest: latest, extOutdated: Boolean(installed && latest && olderVersion(installed, latest)), extRefreshed: refreshed };
}

function firstExisting(candidates) {
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) || "";
}

function detectBrowsers() {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const pf = process.env.PROGRAMFILES || "C:\\Program Files";
  const pf86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
  const rows = process.platform === "darwin"
    ? [
        ["chrome", "Chrome", "/Applications/Google Chrome.app"],
        ["edge", "Edge", "/Applications/Microsoft Edge.app"],
        ["opera", "Opera", "/Applications/Opera.app"],
        ["brave", "Brave", "/Applications/Brave Browser.app"],
        ["vivaldi", "Vivaldi", "/Applications/Vivaldi.app"],
        ["firefox", "Firefox", "/Applications/Firefox.app"],
        ["safari", "Safari", "/Applications/Safari.app"],
      ]
    : process.platform === "win32"
      ? [
          ["chrome", "Chrome", firstExisting([path.join(local, "Google", "Chrome", "Application", "chrome.exe"), path.join(pf, "Google", "Chrome", "Application", "chrome.exe")])],
          ["edge", "Edge", firstExisting([path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe")])],
          ["opera", "Opera", firstExisting([path.join(local, "Programs", "Opera", "opera.exe"), path.join(pf, "Opera", "opera.exe")])],
          ["brave", "Brave", firstExisting([path.join(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"), path.join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")])],
          ["vivaldi", "Vivaldi", firstExisting([path.join(local, "Vivaldi", "Application", "vivaldi.exe"), path.join(pf, "Vivaldi", "Application", "vivaldi.exe"), path.join(pf86, "Vivaldi", "Application", "vivaldi.exe")])],
          ["firefox", "Firefox", firstExisting([path.join(pf, "Mozilla Firefox", "firefox.exe"), path.join(pf86, "Mozilla Firefox", "firefox.exe")])],
          ["tor", "Tor Browser", firstExisting([path.join(home, "Desktop", "Tor Browser", "Browser", "firefox.exe"), path.join(local, "Tor Browser", "Browser", "firefox.exe")])],
        ]
      : [
          ["chrome", "Chrome", firstExisting(["/usr/bin/google-chrome", "/usr/bin/chromium"])],
          ["firefox", "Firefox", firstExisting(["/usr/bin/firefox"])],
        ];
  return rows.map(([id, name, found]) => ({
    id,
    name,
    path: found || "",
    installed: Boolean(found && (process.platform === "darwin" ? fs.existsSync(found) : true)),
    ...(id === "firefox" || id === "tor" || id === "safari" ? {} : extensionState(id)),
  }));
}

function hostBinary() {
  if (process.platform === "darwin") return require("./mac.cjs").helperPath();
  if (app.isPackaged) {
    const winHost = path.join(process.resourcesPath, "native-host.exe");
    if (process.platform === "win32" && fs.existsSync(winHost)) return winHost;
    const unixHost = path.join(process.resourcesPath, "native-host");
    if (fs.existsSync(unixHost)) return unixHost;
  }
  return path.join(__dirname, "native-host.cjs");
}

function writeHostManifest(dir, firefox) {
  fs.mkdirSync(dir, { recursive: true });
  const manifest = firefox
    ? {
        name: HOST_NAME,
        description: "169 Password Manager native host",
        path: hostBinary(),
        type: "stdio",
        allowed_extensions: [FIREFOX_ID],
      }
    : {
        name: HOST_NAME,
        description: "169 Password Manager native host",
        path: hostBinary(),
        type: "stdio",
        allowed_origins: CHROMIUM_IDS.map((id) => `chrome-extension://${id}/`),
      };
  const file = path.join(dir, `${HOST_NAME}.json`);
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2));
  return file;
}

function registerNativeHost(browserId, manifestPath) {
  if (process.platform === "win32") {
    const keys = {
      chrome: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
      edge: `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST_NAME}`,
      opera: `HKCU\\Software\\Opera Software\\NativeMessagingHosts\\${HOST_NAME}`,
      brave: `HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\${HOST_NAME}`,
      // Vivaldi has no key of its own on Windows: its Chromium code looks up Chromium's key, then Chrome's.
      vivaldi: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
      firefox: `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${HOST_NAME}`,
      tor: `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${HOST_NAME}`,
    };
    const key = keys[browserId];
    if (!key) return;
    spawn("reg", ["add", key, "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f"], { windowsHide: true });
    return;
  }
  if (process.platform === "darwin") {
    const dirs = macHostDirs();
    if (dirs[browserId]) writeHostManifest(dirs[browserId], browserId === "firefox");
  }
}

function macHostDirs() {
  return {
    chrome: path.join(os.homedir(), "Library", "Application Support", "Google", "Chrome", "NativeMessagingHosts"),
    edge: path.join(os.homedir(), "Library", "Application Support", "Microsoft Edge", "NativeMessagingHosts"),
    opera: path.join(os.homedir(), "Library", "Application Support", "com.operasoftware.Opera", "NativeMessagingHosts"),
    brave: path.join(os.homedir(), "Library", "Application Support", "BraveSoftware", "Brave-Browser", "NativeMessagingHosts"),
    vivaldi: path.join(os.homedir(), "Library", "Application Support", "Vivaldi", "NativeMessagingHosts"),
    firefox: path.join(os.homedir(), "Library", "Application Support", "Mozilla", "NativeMessagingHosts"),
  };
}

function macHostManifests() {
  return Object.values(macHostDirs()).map((dir) => path.join(dir, `${HOST_NAME}.json`));
}

function extensionsUrl(browserId) {
  if (browserId === "edge") return "edge://extensions";
  if (browserId === "opera") return "opera://extensions";
  if (browserId === "brave") return "brave://extensions";
  if (browserId === "vivaldi") return "vivaldi://extensions";
  if (browserId === "firefox" || browserId === "tor") return "about:debugging#/runtime/this-firefox";
  if (browserId === "safari") return "https://support.apple.com/guide/safari/ibrw1074/mac";
  return "chrome://extensions";
}

function openBrowser(browser, url) {
  if (!browser.path) return;
  if (process.platform === "darwin") {
    spawn("open", ["-a", browser.path, url], { detached: true, stdio: "ignore" }).unref();
    return;
  }
  spawn(browser.path, [url], { detached: true, stdio: "ignore" }).unref();
}

async function installExtension(browserId) {
  const browsers = detectBrowsers();
  const browser = browsers.find((row) => row.id === browserId);
  if (!browser?.installed) return { ok: false, path: "", browserId, extensionsUrl: "", error: "browser_missing" };
  if (browserId === "safari") {
    return { ok: false, path: "", browserId, extensionsUrl: extensionsUrl(browserId), error: "safari_store" };
  }
  const family = browserId === "firefox" || browserId === "tor" ? "firefox" : "chromium";
  // v1.2.36: Firefox installs the Mozilla-signed add-on (permanent, self-updating via update_url) straight from the
  // site; about:debugging only loaded unsigned, temporary copies that vanished on restart.
  if (family === "firefox") {
    // Own folder: the Chromium manifest in "native-messaging" has the same file name and must not be overwritten.
    const manifestPath = writeHostManifest(path.join(userExtRoot(), "native-messaging-firefox"), true);
    registerNativeHost(browserId, manifestPath);
    openBrowser(browser, FIREFOX_XPI_URL);
    return { ok: true, path: "", browserId, signed: true, extensionsUrl: FIREFOX_XPI_URL };
  }
  if (CHROME_STORE_LIVE && STORE_BROWSERS.includes(browserId)) {
    registerNativeHost(browserId, writeHostManifest(path.join(userExtRoot(), "native-messaging"), false));
    openBrowser(browser, CHROME_STORE_URL);
    return { ok: true, path: "", browserId, signed: true, extensionsUrl: CHROME_STORE_URL };
  }
  const source = path.join(bundledRoot(), family);
  if (!fs.existsSync(source)) return { ok: false, path: "", browserId, extensionsUrl: "", error: "extension_missing" };
  const dest = path.join(userExtRoot(), browserId);
  fs.rmSync(dest, { recursive: true, force: true });
  copyDir(source, dest);
  const manifestDir = process.platform === "win32"
    ? path.join(userExtRoot(), "native-messaging")
    : path.join(userExtRoot(), "native-messaging");
  const manifestPath = writeHostManifest(manifestDir, family === "firefox");
  registerNativeHost(browserId, manifestPath);
  clipboard.writeText(dest);
  const page = extensionsUrl(browserId);
  openBrowser(browser, page);
  await shell.openPath(dest).catch(() => undefined);
  return { ok: true, path: dest, browserId, extensionsUrl: page };
}

/** v1.2.34: Windows: register the native host for every installed Chromium browser at start-up, so a copy installed
 *  from the Chrome Web Store talks to the app without the in-app «install» step. Only HKCU, only our own key. */
function registerChromiumHosts() {
  if (process.platform !== "win32") return;
  try {
    const manifestPath = writeHostManifest(path.join(userExtRoot(), "native-messaging"), false);
    for (const browser of detectBrowsers()) {
      if (browser.installed && ["chrome", "edge", "brave", "opera", "vivaldi"].includes(browser.id)) registerNativeHost(browser.id, manifestPath);
    }
    // v1.2.36: the signed Firefox add-on, too (one HKCU key shared by Firefox and Tor Browser).
    if (detectBrowsers().some((b) => b.installed && (b.id === "firefox" || b.id === "tor"))) {
      registerNativeHost("firefox", writeHostManifest(path.join(userExtRoot(), "native-messaging-firefox"), true));
    }
  } catch {
    /* best effort: the 127.0.0.1 bridge still works */
  }
}

module.exports = { refreshInstalledExtensions, olderVersion, detectBrowsers, installExtension, macHostManifests, registerChromiumHosts, HOST_NAME, CHROME_ID, CHROME_STORE_ID, EDGE_STORE_ID, CHROMIUM_IDS, CHROME_STORE_LIVE, CHROME_STORE_URL, STORE_BROWSERS };
