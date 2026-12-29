const { contextBridge, ipcRenderer } = require("electron");

const desktop = {
  platform: process.platform,
  onLock(cb) {
    ipcRenderer.on("pm169:lock", () => cb());
  },
  onLockFromTray(cb) {
    ipcRenderer.on("pm169:lock", () => cb());
  },
  onFocusUnlock(cb) {
    ipcRenderer.on("pm169:focus-unlock", () => cb());
  },
  onAutotype(cb) {
    ipcRenderer.on("pm169:autotype", () => cb());
  },
  onPalette(cb) {
    ipcRenderer.on("pm169:palette", (_event, mode) => cb(mode === "fill" ? "fill" : "search"));
  },
  paletteTarget() {
    return ipcRenderer.invoke("pm169:palette-target");
  },
  paletteDone() {
    return ipcRenderer.invoke("pm169:palette-done");
  },
  paletteFill(payload) {
    return ipcRenderer.invoke("pm169:palette-fill", payload || {});
  },
  onSleep(cb) {
    ipcRenderer.on("pm169:sleep", () => cb());
  },
  setLockedScreen(kind) {
    return ipcRenderer.invoke("pm169:set-locked-screen", String(kind || ""));
  },
  setVaultState(state) {
    return ipcRenderer.invoke("pm169:set-vault-state", state || {});
  },
  syncBridgeEntries(entries) {
    return ipcRenderer.invoke("pm169:sync-bridge-entries", Array.isArray(entries) ? entries : []);
  },
  onBridgeSaveNote(cb) {
    ipcRenderer.on("pm169:bridge-save-note", (_event, payload) => cb(payload));
  },
  onBridgeSaveCredential(cb) {
    ipcRenderer.on("pm169:bridge-save-credential", (_event, payload) => cb(payload));
  },
  // v1.2.59: Windows passkey manager (desktop/passkeyProvider.cjs).
  onPasskeyOp(cb) {
    ipcRenderer.on("pm169:passkey-op", (_event, payload) => cb(payload || {}));
  },
  onPasskeyCancel(cb) {
    ipcRenderer.on("pm169:passkey-cancel", (_event, payload) => cb(payload || {}));
  },
  passkeyAnswer(id, value) {
    return ipcRenderer.invoke("pm169:passkey-answer", String(id || ""), value || {});
  },
  passkeySync(list) {
    return ipcRenderer.invoke("pm169:passkey-sync", Array.isArray(list) ? list : []);
  },
  passkeyStatus() {
    return ipcRenderer.invoke("pm169:passkey-status");
  },
  passkeyRegister() {
    return ipcRenderer.invoke("pm169:passkey-register");
  },
  passkeyShow() {
    return ipcRenderer.invoke("pm169:passkey-show");
  },
  writeSecretClipboard(value) {
    return ipcRenderer.invoke("pm169:clipboard-write-secret", String(value || ""));
  },
  clearClipboardIfMatch(expected) {
    return ipcRenderer.invoke("pm169:clipboard-clear", String(expected || ""));
  },
  activeWindow() {
    return ipcRenderer.invoke("pm169:active-window");
  },
  autotype(payload) {
    return ipcRenderer.invoke("pm169:autotype", payload);
  },
  detectBrowsers() {
    return ipcRenderer.invoke("pm169:detect-browsers");
  },
  installExtension(browserId) {
    return ipcRenderer.invoke("pm169:install-extension", browserId);
  },
  getAppUrl() {
    return ipcRenderer.invoke("pm169:get-app-url");
  },
  setAppUrl(url) {
    return ipcRenderer.invoke("pm169:set-app-url", url);
  },
  setStartup(enabled) {
    return ipcRenderer.invoke("pm169:set-startup", Boolean(enabled));
  },
  notify(payload) {
    return ipcRenderer.invoke("desktop:notify", payload || {});
  },
  detectBookmarkBrowsers() {
    return ipcRenderer.invoke("desktop:detect-browsers");
  },
  readSavedWifi() {
    return ipcRenderer.invoke("desktop:read-saved-wifi");
  },
  importBrowserBookmarks(browserId) {
    return ipcRenderer.invoke("desktop:import-bookmarks", browserId);
  },
  exportBrowserBookmarks(browserId, bookmarks) {
    return ipcRenderer.invoke("desktop:export-bookmarks", browserId, Array.isArray(bookmarks) ? bookmarks : []);
  },
  setShortcuts(map) {
    return ipcRenderer.invoke("desktop:set-shortcuts", map || {});
  },
  bioStatus() {
    return ipcRenderer.invoke("pm169:bio-status");
  },
  bioEnable(email, secret) {
    return ipcRenderer.invoke("pm169:bio-enable", email, secret);
  },
  bioUnlock(email, reason) {
    return ipcRenderer.invoke("pm169:bio-unlock", email, reason);
  },
  bioStoreSave(email, secret) {
    return ipcRenderer.invoke("pm169:bio-store-save", email, secret);
  },
  bioStoreRead(email) {
    return ipcRenderer.invoke("pm169:bio-store-read", email);
  },
  bioClear(email) {
    return ipcRenderer.invoke("pm169:bio-clear", email);
  },
  startGoogleSignIn() {
    return ipcRenderer.invoke("pm169:google-sign-in");
  },
  cancelGoogleSignIn() {
    return ipcRenderer.invoke("pm169:google-cancel");
  },
  startEkipGoogleSignIn() {
    return ipcRenderer.invoke("pm169:ekip-google-sign-in");
  },
  cancelEkipGoogleSignIn() {
    return ipcRenderer.invoke("pm169:ekip-google-cancel");
  },
  getVersion() {
    return ipcRenderer.invoke("pm169:version");
  },
  checkUpdates() {
    return ipcRenderer.invoke("pm169:check-updates");
  },
  downloadUpdate() {
    return ipcRenderer.invoke("pm169:download-update");
  },
  installUpdate() {
    return ipcRenderer.invoke("pm169:install-update");
  },
  onUpdateProgress(cb) {
    ipcRenderer.on("pm169:update-progress", (_event, percent) => cb(percent));
  },
  reloadApp() {
    return ipcRenderer.invoke("pm169:reload");
  },
  secretKeySave(email, key) {
    return ipcRenderer.invoke("pm169:secret-key-save", email, key);
  },
  secretKeyRead(email) {
    return ipcRenderer.invoke("pm169:secret-key-read", email);
  },
  secretKeyClear(email) {
    return ipcRenderer.invoke("pm169:secret-key-clear", email);
  },
  deviceKeySave(id, key) {
    return ipcRenderer.invoke("pm169:device-key-save", id, key);
  },
  deviceKeyRead(id) {
    return ipcRenderer.invoke("pm169:device-key-read", id);
  },
  deviceKeyClear(id) {
    return ipcRenderer.invoke("pm169:device-key-clear", id);
  },
  offlineCacheSave(email, bundleJson) {
    return ipcRenderer.invoke("pm169:offline-cache-save", email, bundleJson);
  },
  offlineCacheRead(email) {
    return ipcRenderer.invoke("pm169:offline-cache-read", email);
  },
  offlineCacheClear(email) {
    return ipcRenderer.invoke("pm169:offline-cache-clear", email);
  },
  startBridgePairing() {
    return ipcRenderer.invoke("pm169:bridge-pair-start");
  },
  getBridgePairingStatus() {
    return ipcRenderer.invoke("pm169:bridge-pair-status");
  },
  revokeBridgeSessions() {
    return ipcRenderer.invoke("pm169:bridge-pair-revoke");
  },
  getNativeMessagingStatus() {
    return ipcRenderer.invoke("pm169:native-messaging-status");
  },
  backupSave(accountId, envelope) {
    return ipcRenderer.invoke("pm169:backup-save", accountId, envelope);
  },
  backupList(accountId) {
    return ipcRenderer.invoke("pm169:backup-list", accountId);
  },
  backupRead(accountId, slot) {
    return ipcRenderer.invoke("pm169:backup-read", accountId, slot);
  },
  backupClear(accountId) {
    return ipcRenderer.invoke("pm169:backup-clear", accountId);
  },
  backupLocation() {
    return ipcRenderer.invoke("pm169:backup-location");
  },
  backupLocationChoose() {
    return ipcRenderer.invoke("pm169:backup-location-choose");
  },
  backupLocationReset() {
    return ipcRenderer.invoke("pm169:backup-location-reset");
  },
  backupLocationOpen() {
    return ipcRenderer.invoke("pm169:backup-location-open");
  },
  pinAttemptStatus(accountKey) {
    return ipcRenderer.invoke("pm169:pin-attempt-status", accountKey);
  },
  pinAttemptFail(accountKey) {
    return ipcRenderer.invoke("pm169:pin-attempt-fail", accountKey);
  },
  pinAttemptReset(accountKey) {
    return ipcRenderer.invoke("pm169:pin-attempt-reset", accountKey);
  },
};

contextBridge.exposeInMainWorld("pm169Desktop", desktop);
contextBridge.exposeInMainWorld("desktopBridge", desktop);
