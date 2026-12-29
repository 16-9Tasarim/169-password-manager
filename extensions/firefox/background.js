if (typeof importScripts === "function") {
  importScripts("siteMatch.js", "crypto.js", "firebase.js", "vault.js");
}

const ext = globalThis.chrome;
const DESKTOP_BRIDGE = "http://127.0.0.1:16945";
const NATIVE_HOST_NAME = "com.onaltiyadokuz.passwordmanager";
let lastUnlocked = null;
let wakePollTimer = null;

function b64Encode(bytes) {
  let s = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s);
}

function b64Decode(str) {
  const bin = atob(String(str || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomBase64Url(len = 16) {
  const buf = crypto.getRandomValues(new Uint8Array(len));
  return b64Encode(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmacSha256Bytes(keyBytes, messageStr) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(messageStr));
  return new Uint8Array(sig);
}

async function sendNativeRpc(action, payload = {}) {
  if (!ext?.runtime?.sendNativeMessage) return null;
  try {
    return await new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; resolve(null); } }, 1200);
      try {
        ext.runtime.sendNativeMessage(NATIVE_HOST_NAME, { action, payload }, (reply) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (ext.runtime.lastError || !reply || reply.error === "desktop_not_running") {
            resolve(null);
            return;
          }
          resolve(reply);
        });
      } catch {
        if (!settled) { settled = true; clearTimeout(timer); resolve(null); }
      }
    });
  } catch {
    return null;
  }
}

async function getPairedSession() {
  try {
    const stored = await ext.storage.local.get(["pairedSessionId", "pairedSessionKeyB64"]);
    if (stored.pairedSessionId && stored.pairedSessionKeyB64) {
      return {
        sessionId: String(stored.pairedSessionId),
        sessionKey: b64Decode(String(stored.pairedSessionKeyB64)),
      };
    }
  } catch { /* ignore */ }
  return null;
}

async function pairWithSixDigitCode(code, clientLabel = "Browser Extension") {
  const cleanCode = String(code || "").replace(/\D/g, "").slice(0, 6);
  if (cleanCode.length !== 6) return { ok: false, error: "invalid_code_format" };
  const clientNonce = randomBase64Url(16);
  try {
    const res = await fetch(`${DESKTOP_BRIDGE}/pair/finish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: cleanCode, clientNonce, clientLabel }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok || !data.wrappedSessionKey) {
      return { ok: false, error: data.error || "pairing_failed" };
    }
    const wrapKeyBytes = await hmacSha256Bytes(
      new TextEncoder().encode(`pm169-pair-wrap:v2:${cleanCode}`),
      `${clientNonce}|${data.serverNonce}`
    );
    const wrapKey = await crypto.subtle.importKey("raw", wrapKeyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
    const ct = b64Decode(data.wrappedSessionKey.ct);
    const tag = b64Decode(data.wrappedSessionKey.tag);
    const combined = new Uint8Array(ct.length + tag.length);
    combined.set(ct, 0);
    combined.set(tag, ct.length);
    const aad = new TextEncoder().encode(`pm169-pair:v2:${data.sessionId}:${clientNonce}:${data.serverNonce}`);
    const rawSessionKey = new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64Decode(data.wrappedSessionKey.iv), additionalData: aad },
      wrapKey,
      combined
    ));
    await ext.storage.local.set({
      pairedSessionId: data.sessionId,
      pairedSessionKeyB64: b64Encode(rawSessionKey),
    });
    return { ok: true, sessionId: data.sessionId };
  } catch {
    return { ok: false, error: "pairing_unreachable" };
  }
}

async function callPairedBridgeRpc(action, body = {}, timeoutMs = 1200) {
  const sess = await getPairedSession();
  if (!sess) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const encKeyBytes = await hmacSha256Bytes(sess.sessionKey, "pm169-bridge-enc:v2");
    const macKeyBytes = await hmacSha256Bytes(sess.sessionKey, "pm169-bridge-mac:v2");
    const encKey = await crypto.subtle.importKey("raw", encKeyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    const ts = Date.now();
    const nonce = randomBase64Url(16);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = new TextEncoder().encode(`pm169-bridge:v2:${sess.sessionId}:c2s:${ts}:${nonce}`);
    const sealed = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      encKey,
      new TextEncoder().encode(JSON.stringify({ action, body }))
    ));
    const ct = sealed.slice(0, sealed.length - 16);
    const tag = sealed.slice(sealed.length - 16);
    const ivB64 = b64Encode(iv);
    const ctB64 = b64Encode(ct);
    const tagB64 = b64Encode(tag);
    const hmacBytes = await hmacSha256Bytes(macKeyBytes, `${sess.sessionId}|c2s|${ts}|${nonce}|${ivB64}|${ctB64}|${tagB64}`);
    const res = await fetch(`${DESKTOP_BRIDGE}/bridge/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ v: 2, sessionId: sess.sessionId, direction: "c2s", ts, nonce, iv: ivB64, ct: ctB64, tag: tagB64, hmac: b64Encode(hmacBytes) }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const replyEnv = await res.json();
    if (!replyEnv || replyEnv.v !== 2 || replyEnv.direction !== "s2c" || replyEnv.sessionId !== sess.sessionId) return null;
    const expectedMac = b64Encode(await hmacSha256Bytes(
      macKeyBytes,
      `${replyEnv.sessionId}|s2c|${replyEnv.ts}|${replyEnv.nonce}|${replyEnv.iv}|${replyEnv.ct}|${replyEnv.tag}`
    ));
    if (expectedMac !== replyEnv.hmac) return null;
    const rCt = b64Decode(replyEnv.ct);
    const rTag = b64Decode(replyEnv.tag);
    const rCombined = new Uint8Array(rCt.length + rTag.length);
    rCombined.set(rCt, 0);
    rCombined.set(rTag, rCt.length);
    const rAad = new TextEncoder().encode(`pm169-bridge:v2:${replyEnv.sessionId}:s2c:${replyEnv.ts}:${replyEnv.nonce}`);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64Decode(replyEnv.iv), additionalData: rAad },
      encKey,
      rCombined
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBridge(pathOrAction, options = {}, timeoutMs = 1000) {
  const action = String(pathOrAction || "").replace(/^\/+/, "");
  let body = {};
  if (options && typeof options.body === "string") {
    try { body = JSON.parse(options.body); } catch { body = {}; }
  }
  // 1. Native Messaging FIRST
  const nativeReply = await sendNativeRpc(action, body);
  if (nativeReply && nativeReply.ok !== false) return nativeReply;
  // 2. Paired 6-digit mutually authenticated AES-256-GCM + HMAC bridge fallback
  return await callPairedBridgeRpc(action, body, timeoutMs);
}

async function checkDesktopStatus() {
  const data = await fetchBridge("status", {}, 900);
  if (!data) return { running: false, unlocked: false };
  return { running: true, unlocked: Boolean(data.unlocked), appVersion: data.appVersion || "" };
}

// Last sign-in per tab, so the save question survives the page change. Memory only.
const submitted = new Map();
function siteOf(host) {
  const parts = String(host || "").toLowerCase().split(".");
  const two = parts.slice(-2).join(".");
  return /^(com|net|org|gov|edu|co|ac|gen|bel|k12|web|av|dr|info|biz|or|ne|go)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join(".") : two;
}
ext.tabs.onRemoved.addListener((id) => { submitted.delete(id); });

async function updateActionIcon(unlocked) {
  const isUnlocked = Boolean(unlocked);
  const path = isUnlocked
    ? { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png" }
    : { 16: "icons/icon-locked-16.png", 32: "icons/icon-locked-32.png", 48: "icons/icon-locked-48.png" };
  await ext.action?.setIcon?.({ path }).catch(() => undefined);
  await ext.action?.setTitle?.({
    title: isUnlocked ? "169 Password Manager — Açık" : "169 Password Manager — Kilitli",
  }).catch(() => undefined);
  if (lastUnlocked !== isUnlocked) {
    lastUnlocked = isUnlocked;
    broadcastVaultState(isUnlocked).catch(() => undefined);
  }
}

async function broadcastVaultState(unlocked) {
  const tabs = await ext.tabs.query({ url: ["http://*/*", "https://*/*"] }).catch(() => []);
  for (const tab of tabs) {
    if (!tab.id) continue;
    ext.tabs.sendMessage(tab.id, { type: "vaultStateChanged", unlocked: Boolean(unlocked) }).catch(() => undefined);
  }
}

function startWakePolling() {
  if (wakePollTimer) clearInterval(wakePollTimer);
  let tries = 0;
  wakePollTimer = setInterval(async () => {
    tries += 1;
    const status = await checkDesktopStatus();
    if (status.unlocked) {
      clearInterval(wakePollTimer);
      wakePollTimer = null;
      await stateForActiveTab().catch(() => undefined);
      await broadcastVaultState(true).catch(() => undefined);
      return;
    }
    if (tries >= 20) {
      clearInterval(wakePollTimer);
      wakePollTimer = null;
    }
  }, 1500);
}

async function activeTab() {
  const tabs = await ext.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function ensureContent(tabId) {
  try {
    await ext.tabs.sendMessage(tabId, { type: "probe" });
    return true;
  } catch {
    try {
      await ext.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      return true;
    } catch {
      return false;
    }
  }
}

async function probeTab(tab) {
  if (!tab || !tab.id || !tab.url || !/^https?:/i.test(tab.url)) {
    return { url: tab && tab.url ? tab.url : "", host: "", risk: "", fillable: false };
  }
  const ready = await ensureContent(tab.id);
  if (!ready) return { url: tab.url, host: hostOf(tab.url), risk: "", fillable: false };
  try {
    const probe = await ext.tabs.sendMessage(tab.id, { type: "probe" });
    return {
      url: tab.url,
      host: hostOf(tab.url),
      risk: probe && probe.risk ? probe.risk : "",
      fillable: Boolean(probe && probe.fillable),
    };
  } catch {
    return { url: tab.url, host: hostOf(tab.url), risk: "", fillable: false };
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

async function updateBadge(count, unlocked) {
  const text = unlocked && count > 0 ? String(Math.min(count, 99)) : "";
  await ext.action.setBadgeBackgroundColor({ color: "#10b981" }).catch(() => undefined);
  await ext.action.setBadgeText({ text }).catch(() => undefined);
}

async function stateForActiveTab() {
  const tab = await activeTab();
  const probe = await probeTab(tab);
  const [state, desktop] = await Promise.all([
    PM169Vault.publicState(probe.url),
    checkDesktopStatus(),
  ]);
  const extUnlocked = Boolean(state.accounts && state.accounts.some((a) => !a.locked));
  const unlocked = extUnlocked || desktop.unlocked;
  await updateActionIcon(unlocked);
  await updateBadge(state.matches.length, unlocked);
  return { ...state, desktop, tab: probe };
}

async function armAutoLock() {
  if (!ext.alarms) return;
  const prefs = await PM169Vault.lockPrefs();
  await ext.alarms.clear("pm169-lock");
  if (prefs.mode === "until_device_restart") return;
  ext.alarms.create("pm169-lock", { delayInMinutes: prefs.minutes });
}

ext.runtime.onInstalled.addListener(() => {
  ext.storage.local.get(["serverUrl", "lang"], (stored) => {
    const next = {};
    if (!stored.serverUrl) next.serverUrl = PM169Vault.DEFAULT_SERVER;
    if (!stored.lang) next.lang = "tr";
    if (Object.keys(next).length) ext.storage.local.set(next);
  });
  PM169Vault.scrubLocalSecrets().catch(() => undefined);
  armAutoLock().catch(() => undefined);
  updateActionIcon(false).catch(() => undefined);
});

ext.runtime.onStartup?.addListener(() => {
  PM169Vault.scrubLocalSecrets().catch(() => undefined);
  PM169Vault.lockAll().catch(() => undefined);
  updateActionIcon(false).catch(() => undefined);
});

ext.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === "pm169-lock") {
    PM169Vault.lockAll().then(() => updateActionIcon(false)).catch(() => undefined);
  }
});

const bioWaiters = new Map();

function confirmBiometric() {
  return new Promise((resolve) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const timer = setTimeout(() => {
      bioWaiters.delete(id);
      resolve(false);
    }, 60000);
    bioWaiters.set(id, (ok) => {
      clearTimeout(timer);
      bioWaiters.delete(id);
      resolve(Boolean(ok));
    });
    ext.windows.create({
      url: ext.runtime.getURL(`bio.html?id=${encodeURIComponent(id)}`),
      type: "popup",
      width: 420,
      height: 280,
      focused: true,
    }).catch(() => {
      clearTimeout(timer);
      bioWaiters.delete(id);
      resolve(false);
    });
  });
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const run = async () => {
    if (!message || !message.type) return { ok: false, error: "invalid" };
    if (message.type === "biometricResult") {
      const waiter = bioWaiters.get(message.id);
      if (waiter) waiter(message.ok);
      return { ok: true };
    }
    if (message.type === "confirmBiometric") {
      return { ok: await confirmBiometric() };
    }
    if (message.type === "bridgeTotp") {
      const origin = (sender.tab && sender.tab.url) || message.origin || "";
      const result = await fetchBridge("/totp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ origin }),
      }, 1200);
      return result ? { ok: true, ...result } : { ok: false, unlocked: false, codes: [] };
    }
    if (message.type === "bridgeEntries") {
      const origin = (sender.tab && sender.tab.url) || message.origin || "";
      const result = await fetchBridge("/entries-for-origin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ origin }),
      }, 1200);
      return result ? { ok: true, ...result } : { ok: false, unlocked: false, entries: [] };
    }
    if (message.type === "bridgeSaveCred") {
      const result = await fetchBridge("/save-credential", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          origin: message.origin || "",
          url: message.url || (sender.tab && sender.tab.url) || "",
          title: message.title || (sender.tab && sender.tab.title) || "",
          username: message.username || "",
          password: message.password || "",
          account: message.account || "",
        }),
      }, 1500);
      return result ? { ok: Boolean(result.ok), ...result } : { ok: false };
    }
    if (message.type === "wakeDesktopUnlock") {
      const result = await fetchBridge("/wake-unlock", { method: "POST" }, 1200);
      if (!result) {
        return { ok: false, desktopRunning: false };
      }
      if (!result.unlocked) startWakePolling();
      else await stateForActiveTab().catch(() => undefined);
      return { ok: true, desktopRunning: true, unlocked: Boolean(result.unlocked) };
    }
    if (message.type === "capture") {
      if (!sender.tab || !sender.tab.url) return { ok: false };
      if (message.password) submitted.set(sender.tab.id, { host: hostOf(sender.tab.url), username: String(message.username || ""), password: String(message.password), oldPassword: String(message.oldPassword || ""), at: Date.now() });
      await PM169Vault.rememberCapture({
        url: sender.tab.url,
        host: hostOf(sender.tab.url),
        username: message.username,
        password: message.password,
      });
      return { ok: true };
    }
    if (message.type === "takeSubmitted") {
      const waiting = sender.tab ? submitted.get(sender.tab.id) : null;
      if (!waiting) return { ok: false };
      submitted.delete(sender.tab.id);
      // Same site only, and only right after the sign-in. Kept in memory, never written anywhere.
      if (Date.now() - waiting.at > 30000 || siteOf(waiting.host) !== siteOf(hostOf(sender.tab.url))) return { ok: false };
      return { ok: true, username: waiting.username, password: waiting.password, oldPassword: waiting.oldPassword };
    }
    // ---- v1.2.60: Sticky-like window — everything comes from the open desktop app, no sign-in in the extension ----
    if (message.type === "desktopState") {
      const tab = await activeTab();
      const url = tab && tab.url && /^https?:/i.test(tab.url) ? tab.url : "";
      const status = await checkDesktopStatus();
      if (!status.running) { await updateActionIcon(false); return { ok: true, running: false, unlocked: false, host: hostOf(url) }; }
      if (!status.unlocked) { await updateActionIcon(false); return { ok: true, running: true, unlocked: false, host: hostOf(url) }; }
      const data = url ? await fetchBridge("entries-for-origin", { method: "POST", body: JSON.stringify({ origin: url }) }, 1500) : null;
      const entries = (data && Array.isArray(data.entries) ? data.entries : []).map((e) => ({ id: e.id, name: e.name, user: e.user, hasPass: Boolean(e.pass), hasTotp: Boolean(e.hasTotp) }));
      await updateActionIcon(true);
      await updateBadge(entries.length, true);
      return { ok: true, running: true, unlocked: true, host: hostOf(url), url, title: (tab && tab.title) || "", entries, vaults: (data && data.vaults) || [], suggest: (data && data.suggest) || "", appVersion: status.appVersion };
    }
    if (message.type === "desktopLaunch") {
      // Running → bring it forward; closed → the native host starts it.
      const reply = await new Promise((resolve) => {
        if (!ext.runtime.sendNativeMessage) { resolve(null); return; }
        try {
          ext.runtime.sendNativeMessage(NATIVE_HOST_NAME, { action: "launch-app", payload: {} }, (r) => resolve(ext.runtime.lastError ? null : r));
        } catch { resolve(null); }
      });
      if (reply && reply.ok) { startWakePolling(); return { ok: true }; }
      // An app from before 1.2.60 has no «launch-app»: it answers "not running" — ask to open it by hand.
      return { ok: false, error: reply && reply.host ? "open_by_hand" : "not_installed" };
    }
    if (message.type === "desktopUnlock") {
      const result = await fetchBridge("wake-unlock", { method: "POST" }, 1200);
      if (result && !result.unlocked) startWakePolling();
      return { ok: Boolean(result) };
    }
    if (message.type === "desktopSearch") {
      const result = await fetchBridge("search-entries", { method: "POST", body: JSON.stringify({ q: String(message.q || "").slice(0, 80) }) }, 1500);
      return { ok: Boolean(result), oldApp: Boolean(result && result.error === "unknown_action"), entries: (result && result.entries) || [] };
    }
    if (message.type === "desktopCopy") {
      const result = await fetchBridge("copy-secret", { method: "POST", body: JSON.stringify({ id: String(message.id || ""), field: String(message.field || "") }) }, 1500);
      if (result && result.error === "unknown_action") return { ok: false, error: "old_app" };
      return result ? { ok: Boolean(result.ok), clearsIn: result.clearsIn || 0, error: result.error || "" } : { ok: false, error: "old_app" };
    }
    if (message.type === "desktopFill") {
      // Only a record that belongs to the open site is ever typed into it.
      const tab = await activeTab();
      if (!tab || !tab.id || !tab.url) return { ok: false, error: "no_tab" };
      const data = await fetchBridge("entries-for-origin", { method: "POST", body: JSON.stringify({ origin: tab.url }) }, 1500);
      const entry = data && Array.isArray(data.entries) ? data.entries.find((e) => e.id === message.id) : null;
      if (!entry) return { ok: false, error: "not_for_site" };
      await ensureContent(tab.id);
      const result = await ext.tabs.sendMessage(tab.id, { type: "fill", username: entry.user || "", password: entry.pass || "", force: true }).catch(() => null);
      return { ok: Boolean(result && result.ok) };
    }
    if (message.type === "desktopSaveLogin") {
      const tab = await activeTab();
      const url = String(message.url || (tab && tab.url) || "");
      const result = await fetchBridge("save-credential", { method: "POST", body: JSON.stringify({ origin: url, url, title: String(message.title || (tab && tab.title) || "").slice(0, 200), username: String(message.username || ""), password: String(message.password || ""), account: String(message.account || "") }) }, 2000);
      return { ok: Boolean(result && result.ok), locked: Boolean(result && result.locked) };
    }
    if (message.type === "desktopSaveNote") {
      const tab = await activeTab();
      const result = await fetchBridge("save-note", { method: "POST", body: JSON.stringify({ title: String(message.title || ""), text: String(message.text || ""), url: message.withUrl ? String((tab && tab.url) || "") : "", account: String(message.account || "") }) }, 2000);
      return result && result.error !== "unknown_action" ? { ok: Boolean(result.ok), locked: Boolean(result.locked) } : { ok: false, error: "old_app" };
    }
    if (message.type === "getState") return { ok: true, state: await stateForActiveTab() };
    if (message.type === "setServer") {
      const serverUrl = await PM169Vault.setServer(message.serverUrl);
      return { ok: true, serverUrl, state: await stateForActiveTab() };
    }
    if (message.type === "setLockPrefs") {
      const prefs = await PM169Vault.setLockPrefs(message.prefs || {});
      await armAutoLock();
      return { ok: true, prefs };
    }
    if (message.type === "getLockPrefs") {
      return { ok: true, prefs: await PM169Vault.lockPrefs() };
    }
    if (message.type === "setFillPrefs") {
      return { ok: true, prefs: await PM169Vault.setFillPrefs(message.prefs || {}) };
    }
    if (message.type === "fillProfiles") {
      const tabUrl = sender.tab && sender.tab.url ? sender.tab.url : message.url || "";
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(tabUrl)) {
        const stored = await ext.storage.session.get(["testProfiles"]);
        if (stored.testProfiles) return { ok: true, profiles: stored.testProfiles };
      }
      const [profiles, desktop] = await Promise.all([
        PM169Vault.fillProfiles(tabUrl || message.url || ""),
        checkDesktopStatus(),
      ]);
      const unlocked = !profiles.locked || desktop.unlocked;
      await updateActionIcon(unlocked);
      return {
        ok: true,
        profiles: {
          ...profiles,
          desktopRunning: desktop.running,
          desktopUnlocked: desktop.unlocked,
        },
      };
    }
    if (message.type === "ekipHello") {
      // v1.2.58: Ekip Merkezi's «169 yüklü mü?» box: open or not, nothing else. Asking does not extend the auto-lock.
      const [open, desktop] = await Promise.all([PM169Vault.anyOpen(), checkDesktopStatus()]);
      return { ok: true, open: open || desktop.unlocked };
    }
    if (message.type === "setLang") {
      const lang = await PM169Vault.setLang(message.lang);
      return { ok: true, lang, state: await stateForActiveTab() };
    }
    if (message.type === "unlock") {
      await PM169Vault.unlockAccount(message.email, message.password, message.totp);
      await armAutoLock();
      return { ok: true, state: await stateForActiveTab() };
    }
    if (message.type === "lock" || message.type === "lockAll") {
      await PM169Vault.lockAll();
      return { ok: true, state: await stateForActiveTab() };
    }
    if (message.type === "removeAccount") {
      await PM169Vault.removeAccount(message.email);
      return { ok: true, state: await stateForActiveTab() };
    }
    if (message.type === "refresh") {
      await PM169Vault.refreshItems();
      return { ok: true, state: await stateForActiveTab() };
    }
    if (message.type === "fill") {
      const tab = await activeTab();
      if (!tab || !tab.id) throw new Error("no_tab");
      const payload = await PM169Vault.fillPayload(message.email, message.itemId, message.loginId);
      const prefs = await PM169Vault.fillPrefs();
      const needsBio = prefs.autofillConfirm === "biometric_all" || (prefs.autofillConfirm === "biometric_sensitive" && payload.bioConfirm);
      if (needsBio && !message.bioOk) return { ok: false, error: "biometric_required", state: await stateForActiveTab() };
      await ensureContent(tab.id);
      const result = await ext.tabs.sendMessage(tab.id, {
        type: "fill",
        username: payload.username,
        password: payload.password,
        force: Boolean(message.force),
      });
      return { ok: Boolean(result && result.ok), result, state: await stateForActiveTab() };
    }
    if (message.type === "totp") {
      const totp = await PM169Vault.totpFor(message.email, message.itemId, message.loginId);
      return { ok: true, totp };
    }
    if (message.type === "saveCapture") {
      await PM169Vault.saveCapture(message.email);
      return { ok: true, state: await stateForActiveTab() };
    }
    if (message.type === "dismissCapture") {
      await ext.storage.session.remove(["pendingCapture"]);
      return { ok: true, state: await stateForActiveTab() };
    }
    if (message.type === "openApp") {
      const { serverUrl } = await PM169Vault.prefs();
      const edit = typeof message.editItem === "string" && /^[\w-]{1,128}$/.test(message.editItem) ? message.editItem : "";
      let target = serverUrl;
      if (edit) { try { const u = new URL(serverUrl); u.searchParams.set("edit", edit); target = u.toString(); } catch { target = serverUrl; } }
      await ext.tabs.create({ url: target });
      return { ok: true };
    }
    return { ok: false, error: "unknown" };
  };
  run()
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, error: error.code || error.message || "failed" }));
  return true;
});

ext.idle?.onStateChanged.addListener((state) => {
  PM169Vault.lockPrefs().then((prefs) => {
    if (prefs.lockOnSleep && state === "locked") {
      return PM169Vault.lockAll().then(() => updateActionIcon(false));
    }
    return undefined;
  }).catch(() => undefined);
});

ext.runtime.onMessageExternal?.addListener(() => undefined);

ext.tabs.onActivated.addListener(() => {
  stateForActiveTab().catch(() => undefined);
});

ext.tabs.onUpdated.addListener((_tabId, change) => {
  if (change.status === "complete") stateForActiveTab().catch(() => undefined);
});
