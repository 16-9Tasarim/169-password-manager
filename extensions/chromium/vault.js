(function (root) {
  const ext = globalThis.chrome;
  const DEFAULT_SERVER = "https://your-firebase-project.web.app";
  const LOCK_AFTER_MS = 15 * 60 * 1000;

  async function lockPrefs() {
    const stored = await localGet(["lockPrefs"]);
    const prefs = stored.lockPrefs && typeof stored.lockPrefs === "object" ? stored.lockPrefs : {};
    const minutes = [1, 5, 15, 30, 60, 240].includes(Number(prefs.minutes)) ? Number(prefs.minutes) : 15;
    const timed = prefs.mode === "idle";
    return {
      mode: timed ? "idle" : "until_device_restart",
      minutes,
      lockOnSleep: typeof prefs.lockOnSleep === "boolean" ? prefs.lockOnSleep : timed,
    };
  }
  let memoryUnlocked = null;

  async function localGet(keys) {
    return ext.storage.local.get(keys);
  }

  async function localSet(value) {
    return ext.storage.local.set(value);
  }

  async function sessionGet(keys) {
    return ext.storage.session.get(keys);
  }

  async function sessionSet(value) {
    return ext.storage.session.set(value);
  }

  async function sessionRemove(keys) {
    return ext.storage.session.remove(keys);
  }

  async function prefs() {
    const stored = await localGet(["serverUrl", "lang", "accounts"]);
    return {
      serverUrl: stored.serverUrl || DEFAULT_SERVER,
      lang: stored.lang === "en" ? "en" : "tr",
      accounts: Array.isArray(stored.accounts) ? stored.accounts : [],
    };
  }

  async function scrubLocalSecrets() {
    const stored = await localGet(["accounts"]);
    const accounts = Array.isArray(stored.accounts)
      ? stored.accounts.map((row) => ({
          email: String(row?.email || ""),
          label: String(row?.label || ""),
          color: String(row?.color || "emerald"),
        })).filter((row) => row.email)
      : [];
    await ext.storage.local.remove(["unlocked", "token", "vaultRaw", "encPriv", "pendingTotp", "pendingCapture"]);
    await localSet({ accounts });
  }

  async function expired(unlockedAt) {
    const prefs = await lockPrefs();
    if (prefs.mode === "until_device_restart") return false;
    const wait = (prefs.minutes || 15) * 60 * 1000;
    return Boolean(unlockedAt) && Date.now() - Number(unlockedAt) > wait;
  }

  async function unlockedMap() {
    const stored = await sessionGet(["unlocked", "unlockedAt"]);
    if (await expired(stored.unlockedAt)) {
      memoryUnlocked = {};
      await sessionRemove(["unlocked", "unlockedAt", "pendingTotp", "pendingCapture"]);
      return memoryUnlocked;
    }
    if (memoryUnlocked) return memoryUnlocked;
    memoryUnlocked = stored.unlocked && typeof stored.unlocked === "object" ? stored.unlocked : {};
    return memoryUnlocked;
  }

  async function saveUnlocked(unlocked) {
    memoryUnlocked = unlocked;
    await sessionSet({ unlocked, unlockedAt: Date.now() });
  }

  async function touchUnlock() {
    if (!memoryUnlocked || !Object.keys(memoryUnlocked).length) return;
    await sessionSet({ unlockedAt: Date.now() });
  }

  async function api(serverUrl, path, opts = {}) {
    void serverUrl;
    return root.PM169Firebase.api(path, opts);
  }

  async function ping(serverUrl) {
    const health = await api(serverUrl, "health");
    if (!health || health.ok !== true) throw new Error("server_unreachable");
    return health;
  }

  async function decryptItems(user, token, vaultRaw, privateKey) {
    const remote = await api((await prefs()).serverUrl, "vault/items", { token });
    const items = [];
    for (const row of remote.items || []) {
      if (row.deletedAt) continue;
      try {
        const data = await root.PM169.openItem(row.iv, row.ct, row.wraps, user.email, privateKey);
        items.push({
          id: row.id,
          name: data.name,
          kind: data.kind,
          url: data.url,
          tieWeb: data.tieWeb,
          logins: data.logins,
          fields: data.fields || {},
          autoLogin: data.autoLogin !== false,
          bioConfirm: Boolean(data.bioConfirm),
        });
      } catch {
        /* item is not wrapped for this account */
      }
    }
    return items;
  }

  async function unlockAccount(email, password, totp) {
    const { serverUrl, accounts } = await prefs();
    await ping(serverUrl);
    const normalized = String(email || "").trim().toLowerCase();
    const prep = await api(serverUrl, "auth/prepare", { body: { email: normalized } });
    if (prep.iterations !== 600000 || prep.kdf !== "pbkdf2-sha256") throw new Error("kdf_downgrade");
    const keys = await root.PM169.deriveKeys(password, prep.kdfSalt);
    const session = await api(serverUrl, "auth/login", { body: { email: normalized, authVerifier: keys.auth } });
    const privateKey = await root.PM169.unwrapPrivate(session.user.encPriv, keys.vault);
    const vaultKey = await root.PM169.aesFromRaw(keys.vault);
    const secretsBox = await api(serverUrl, "blobs/settings", { token: session.token }).catch(() => ({ blob: null }));
    let secrets = { totpSecret: "", totpEnabled: false };
    if (secretsBox.blob) {
      try {
        secrets = await root.PM169.decryptJson(vaultKey, secretsBox.blob);
      } catch {
        secrets = { totpSecret: "", totpEnabled: false };
      }
    }
    if (secrets.totpEnabled) {
      const live = secrets.totpSecret ? await root.PM169.totpCode(secrets.totpSecret) : null;
      if (!totp || !live || String(totp).trim() !== live.code) {
        const error = new Error("totp_required");
        error.code = "totp_required";
        throw error;
      }
    }
    const items = await decryptItems(session.user, session.token, keys.vault, privateKey);
    await api(serverUrl, "session/lock", { token: session.token, body: { locked: false } }).catch(() => undefined);
    const unlocked = await unlockedMap();
    unlocked[normalized] = {
      email: normalized,
      token: session.token,
      vaultRaw: keys.vault,
      encPriv: session.user.encPriv,
      publicKey: session.user.publicKey,
      label: session.user.displayLabel || normalized.split("@")[0],
      color: session.user.avatarColor || "emerald",
      items,
    };
    await saveUnlocked(unlocked);
    const nextAccounts = accounts.filter((row) => row.email !== normalized);
    nextAccounts.push({
      email: normalized,
      label: unlocked[normalized].label,
      color: unlocked[normalized].color,
    });
    await localSet({ accounts: nextAccounts });
    return publicAccount(unlocked[normalized], false);
  }

  function publicAccount(row, locked) {
    return {
      email: row.email,
      label: row.label,
      color: row.color,
      locked: Boolean(locked),
      itemCount: locked ? 0 : (row.items || []).length,
    };
  }

  async function lockAll() {
    const { serverUrl } = await prefs();
    const unlocked = await unlockedMap();
    await Promise.all(
      Object.values(unlocked).map((row) =>
        api(serverUrl, "session/lock", { token: row.token, body: { locked: true } }).catch(() => undefined),
      ),
    );
    memoryUnlocked = {};
    await sessionRemove(["unlocked", "unlockedAt", "pendingTotp", "pendingCapture"]);
  }

  async function removeAccount(email) {
    const normalized = String(email || "").trim().toLowerCase();
    const { accounts } = await prefs();
    const unlocked = await unlockedMap();
    delete unlocked[normalized];
    await saveUnlocked(unlocked);
    await localSet({ accounts: accounts.filter((row) => row.email !== normalized) });
  }

  async function setServer(serverUrl) {
    const normalized = root.PM169.normalizeServerUrl(serverUrl);
    await ping(normalized);
    await lockAll();
    await localSet({ serverUrl: normalized });
    return normalized;
  }

  async function setLang(lang) {
    const next = lang === "en" ? "en" : "tr";
    await localSet({ lang: next });
    return next;
  }

  function findLogin(account, itemId, loginId) {
    const item = (account.items || []).find((row) => row.id === itemId);
    if (!item) return null;
    const login = (item.logins || []).find((row) => row.id === loginId) || item.logins[0];
    if (!login) return null;
    return { item, login };
  }

  async function matchesFor(pageUrl) {
    const unlocked = await unlockedMap();
    const matches = [];
    for (const account of Object.values(unlocked)) {
      for (const item of account.items || []) {
        if (item.kind !== "web" && item.kind !== "app" && item.kind !== "passkey") continue;
        if (!root.PM169.urlMatches(item, pageUrl)) continue;
        for (const login of item.logins || []) {
          matches.push({
            email: account.email,
            label: account.label,
            color: account.color,
            itemId: item.id,
            loginId: login.id,
            name: item.name,
            username: login.user,
            description: login.description,
            hasTotp: Boolean(login.totp),
          });
        }
      }
    }
    return matches;
  }

  async function fillPayload(email, itemId, loginId) {
    const unlocked = await unlockedMap();
    const account = unlocked[email];
    if (!account) throw new Error("locked");
    const found = findLogin(account, itemId, loginId);
    if (!found) throw new Error("not_found");
    return { username: found.login.user, password: found.login.pass, bioConfirm: Boolean(found.item.bioConfirm), autoLogin: found.item.autoLogin !== false };
  }

  function localeValue(fields, field, lang) {
    const tr = String((fields && fields[field]) || "").trim();
    const en = String((fields && fields[field + "En"]) || "").trim();
    const map = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };
    const ascii = (value) => value.replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => map[ch] || ch);
    if (lang === "en") {
      if (en) return en;
      if (!tr) return "";
      if (field === "country" && /^(tr|türkiye|turkiye)$/i.test(tr)) return "Turkey";
      return ascii(tr);
    }
    return tr || en;
  }

  function identityProfiles(item) {
    const fields = item.fields || {};
    const pack = (lang) => ({
      firstName: localeValue(fields, "firstName", lang),
      lastName: localeValue(fields, "lastName", lang),
      email: fields.email || "",
      phone: fields.phoneMobile || fields.phoneHome || "",
      address1: localeValue(fields, "address1", lang),
      city: localeValue(fields, "city", lang),
      state: localeValue(fields, "state", lang),
      zip: fields.zip || "",
      country: localeValue(fields, "country", lang),
      company: localeValue(fields, "company", lang),
      jobTitle: localeValue(fields, "jobTitle", lang),
    });
    return { id: item.id, name: item.name, tr: pack("tr"), en: pack("en") };
  }

  async function fillPrefs() {
    const stored = await localGet(["fillPrefs"]);
    const prefs = stored.fillPrefs && typeof stored.fillPrefs === "object" ? stored.fillPrefs : {};
    const mode = prefs.autofillConfirm === "biometric_sensitive" || prefs.autofillConfirm === "biometric_all" ? prefs.autofillConfirm : "instant";
    return { autofillConfirm: mode, autofillAll: prefs.autofillAll !== false, fieldIcon: prefs.fieldIcon !== false };
  }

  async function fillProfiles(pageUrl) {
    const unlocked = await unlockedMap();
    const accounts = Object.values(unlocked);
    if (!accounts.length) return { locked: true, logins: [], identities: [], cards: [], prefs: await fillPrefs() };
    const logins = [];
    const identities = [];
    const cards = [];
    for (const account of accounts) {
      for (const item of account.items || []) {
        if ((item.kind === "web" || item.kind === "app" || item.kind === "passkey") && root.PM169.urlMatches(item, pageUrl)) {
          for (const login of item.logins || []) {
            logins.push({
              email: account.email,
              itemId: item.id,
              loginId: login.id,
              name: item.name,
              username: login.user,
              password: login.pass,
              bioConfirm: Boolean(item.bioConfirm),
              autoLogin: item.autoLogin !== false && login.autoLogin !== false,
            });
          }
        }
        if (item.kind === "identity") identities.push(identityProfiles(item));
        if (item.kind === "card") {
          cards.push({
            id: item.id,
            name: item.name,
            number: (item.fields && item.fields.cardNumber) || "",
            holder: (item.fields && item.fields.cardHolder) || "",
            expiry: (item.fields && item.fields.cardExpiry) || "",
            cvv: (item.fields && item.fields.cvv) || "",
          });
        }
      }
    }
    return { locked: false, logins, identities, cards, prefs: await fillPrefs() };
  }

  async function totpFor(email, itemId, loginId) {
    const unlocked = await unlockedMap();
    const account = unlocked[email];
    if (!account) throw new Error("locked");
    const found = findLogin(account, itemId, loginId);
    if (!found || !found.login.totp) throw new Error("no_totp");
    return root.PM169.totpCode(found.login.totp);
  }

  async function refreshItems() {
    const unlocked = await unlockedMap();
    for (const account of Object.values(unlocked)) {
      const privateKey = await root.PM169.unwrapPrivate(account.encPriv, account.vaultRaw);
      account.items = await decryptItems({ email: account.email }, account.token, account.vaultRaw, privateKey);
    }
    await saveUnlocked(unlocked);
  }

  async function saveCapture(email) {
    const pending = (await sessionGet(["pendingCapture"])).pendingCapture;
    if (!pending) throw new Error("no_capture");
    const unlocked = await unlockedMap();
    const account = unlocked[email];
    if (!account) throw new Error("locked");
    const { serverUrl } = await prefs();
    const data = root.PM169.capturedEntry(pending.url, pending.username, pending.password);
    const sealed = await root.PM169.sealItem(data, [{ email: account.email, publicKey: account.publicKey }]);
    await api(serverUrl, "vault/items", {
      token: account.token,
      body: {
        iv: sealed.iv,
        ct: sealed.ct,
        wraps: sealed.wraps,
        acl: [{ email: account.email, permission: "edit" }],
      },
    });
    await sessionRemove(["pendingCapture"]);
    await refreshItems();
    return { ok: true };
  }

  async function rememberCapture(capture) {
    const { serverUrl } = await prefs();
    try {
      const page = new URL(capture.url);
      const server = new URL(serverUrl);
      if (page.origin === server.origin) return;
    } catch {
      return;
    }
    if (!capture.username && !capture.password) return;
    const unlocked = await unlockedMap();
    if (!Object.keys(unlocked).length) return;
    await sessionSet({
      pendingCapture: {
        url: capture.url,
        username: String(capture.username || ""),
        password: String(capture.password || ""),
        host: capture.host || "",
      },
    });
  }

  async function publicState(pageUrl) {
    const { serverUrl, lang, accounts } = await prefs();
    await scrubLocalSecrets();
    const unlocked = await unlockedMap();
    await touchUnlock();
    const pending = (await sessionGet(["pendingCapture"])).pendingCapture || null;
    const list = accounts.map((row) => {
      const live = unlocked[row.email];
      return publicAccount(live || row, !live);
    });
    const matches = pageUrl ? await matchesFor(pageUrl) : [];
    return {
      serverUrl,
      lang,
      accounts: list,
      unlockedCount: Object.keys(unlocked).length,
      matches,
      capture: pending
        ? { url: pending.url, username: pending.username, host: pending.host }
        : null,
    };
  }

  root.PM169Vault = {
    DEFAULT_SERVER,
    prefs,
    ping,
    unlockAccount,
    lockAll,
    removeAccount,
    setServer,
    setLang,
    matchesFor,
    fillPayload,
    fillProfiles,
    fillPrefs,
    async setFillPrefs(next) {
      const prefs = {
        autofillConfirm: next && (next.autofillConfirm === "biometric_sensitive" || next.autofillConfirm === "biometric_all") ? next.autofillConfirm : "instant",
        autofillAll: !(next && next.autofillAll === false),
        fieldIcon: !(next && next.fieldIcon === false),
      };
      await localSet({ fillPrefs: prefs });
      return prefs;
    },
    totpFor,
    saveCapture,
    rememberCapture,
    publicState,
    anyOpen: async () => Object.keys(await unlockedMap()).length > 0,
    refreshItems,
    scrubLocalSecrets,
    lockAll,
    lockPrefs,
    async setLockPrefs(next) {
      const prefs = {
        mode: next && next.mode === "idle" ? "idle" : "until_device_restart",
        minutes: [1, 5, 15, 30, 60, 240].includes(Number(next && next.minutes)) ? Number(next.minutes) : 15,
        lockOnSleep: typeof (next && next.lockOnSleep) === "boolean" ? next.lockOnSleep : next && next.mode === "idle",
      };
      await localSet({ lockPrefs: prefs });
      return prefs;
    },
  };
})(globalThis);
