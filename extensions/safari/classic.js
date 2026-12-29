const ext = globalThis.chrome;

const I18N = {
  tr: {
    lock: "Kilitle",
    server: "Sunucu / canlı uygulama adresi",
    save: "Kaydet",
    hint: "Kasa adresi https://your-firebase-project.web.app",
    email: "E-posta",
    master: "Ana parola",
    totp: "Kimlik doğrulayıcı kodu",
    unlock: "Kasayı aç",
    open: "Web uygulamasını aç",
    refresh: "Yenile",
    fill: "Doldur",
    copyTotp: "TOTP kopyala",
    force: "Yine de doldur",
    saveLogin: "Bu girişi kaydet",
    dismiss: "Yoksay",
    remove: "Kaldır",
    locked: "Kilitli",
    unlocked: "Açık",
    noMatch: "Bu alan adı için eşleşen kayıt yok.",
    noForm: "Bu sekmede doldurulacak giriş formu yok.",
    filled: "Dolduruldu. Form otomatik gönderilmedi.",
    copied: "TOTP panoya kopyalandı.",
    savedServer: "Sunucu kaydedildi.",
    savedLogin: "Giriş kasaya kaydedildi.",
    working: "Anahtar türetiliyor — bu kasıtlı olarak yavaştır.",
    http: "Bu sayfa veya form HTTP kullanıyor. Doldurmadan önce kontrol edin.",
    cross: "Form başka bir alan adına gidiyor. Doldurmadan önce kontrol edin.",
    both: "Form HTTP kullanıyor ve başka bir alan adına gidiyor.",
    capture: "Yeni giriş yakalandı",
    chooseVault: "Kaydedilecek kasa",
    host: "Sekme",
    needTotp: "Bu kasa için kimlik doğrulayıcı kodu gerekli.",
    badServer: "Adres https olmalı. Yalnızca localhost için http kullanılabilir.",
    unreachable: "Sunucuya ulaşılamadı.",
    credentials: "E-posta veya ana parola hatalı.",
    generic: "İşlem tamamlanamadı.",
  },
  en: {
    lock: "Lock",
    server: "Server / live app URL",
    save: "Save",
    hint: "Vault address: https://your-firebase-project.web.app",
    email: "Email",
    master: "Master password",
    totp: "Authenticator code",
    unlock: "Unlock vault",
    open: "Open web app",
    refresh: "Refresh",
    fill: "Fill",
    copyTotp: "Copy TOTP",
    force: "Fill anyway",
    saveLogin: "Save this login",
    dismiss: "Dismiss",
    remove: "Remove",
    locked: "Locked",
    unlocked: "Unlocked",
    noMatch: "No vault items match this domain.",
    noForm: "This tab has no login form to fill.",
    filled: "Filled. The form was not submitted.",
    copied: "TOTP copied to the clipboard.",
    savedServer: "Server saved.",
    savedLogin: "Login saved to the vault.",
    working: "Deriving the key — this is intentionally slow.",
    http: "This page or form uses HTTP. Check it before filling.",
    cross: "The form posts to a different domain. Check it before filling.",
    both: "The form uses HTTP and posts to a different domain.",
    capture: "New login captured",
    chooseVault: "Vault to save into",
    host: "Tab",
    needTotp: "This vault needs an authenticator code.",
    badServer: "The URL must be https. http is allowed only for localhost.",
    unreachable: "Could not reach the server.",
    credentials: "Email or master password is incorrect.",
    generic: "The action could not be completed.",
  },
};

const COLORS = {
  emerald: "#3dbe8c",
  cyan: "#4eb6c8",
  amber: "#d7a15a",
  teal: "#3aa89a",
  rose: "#d27a6a",
  lime: "#9cbf4a",
  orange: "#d4894a",
  steel: "#8aa0b2",
};

let lang = "tr";
let state = null;
let pendingForce = null;

function t(key) {
  return (I18N[lang] && I18N[lang][key]) || I18N.tr[key] || key;
}

function $(id) {
  return document.getElementById(id);
}

function setStatus(text) {
  $("status").textContent = text || "";
}

function errorText(code) {
  if (code === "invalid_server") return t("badServer");
  if (code === "server_unreachable" || code === "Failed to fetch" || code === "request_failed") return t("unreachable");
  if (code === "invalid_credentials") return t("credentials");
  if (code === "totp_required") return t("needTotp");
  return t("generic");
}

async function send(message) {
  const result = await ext.runtime.sendMessage(message);
  if (!result || result.ok === false) {
    const error = new Error((result && result.error) || "failed");
    error.code = result && result.error;
    throw error;
  }
  return result;
}

function applyLang() {
  document.documentElement.lang = lang;
  $("lang").textContent = lang === "tr" ? "EN" : "TR";
  $("lock").textContent = t("lock");
  $("serverLabel").textContent = t("server");
  $("saveServer").textContent = t("save");
  $("serverHint").textContent = t("hint");
  $("emailLabel").textContent = t("email");
  $("masterLabel").textContent = t("master");
  $("totpLabel").textContent = t("totp");
  $("unlock").textContent = t("unlock");
  $("openApp").textContent = t("open");
  $("refresh").textContent = t("refresh");
}

function renderAccounts() {
  const box = $("accounts");
  box.innerHTML = "";
  for (const account of state.accounts || []) {
    const row = document.createElement("div");
    row.className = "account";
    const left = document.createElement("div");
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.style.color = COLORS[account.color] || COLORS.emerald;
    badge.textContent = account.label || account.email;
    const meta = document.createElement("div");
    meta.className = "muted";
    meta.textContent = `${account.email} · ${account.locked ? t("locked") : t("unlocked")}`;
    left.append(badge, meta);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = t("remove");
    remove.addEventListener("click", () => run(() => send({ type: "removeAccount", email: account.email })));
    row.append(left, remove);
    box.append(row);
  }
}

function renderWarn() {
  const warn = $("warn");
  const risk = state.tab && state.tab.risk;
  if (!risk) {
    warn.hidden = true;
    warn.textContent = "";
    return;
  }
  warn.hidden = false;
  warn.textContent = t(risk === "both" ? "both" : risk === "cross" ? "cross" : "http");
}

function renderCapture() {
  const box = $("capture");
  box.innerHTML = "";
  if (!state.capture || !state.unlockedCount) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const title = document.createElement("strong");
  title.textContent = t("capture");
  const detail = document.createElement("div");
  detail.className = "muted";
  detail.textContent = `${state.capture.host || ""} · ${state.capture.username || ""}`;
  const select = document.createElement("select");
  for (const account of state.accounts.filter((row) => !row.locked)) {
    const option = document.createElement("option");
    option.value = account.email;
    option.textContent = `${account.label} · ${account.email}`;
    select.append(option);
  }
  const actions = document.createElement("div");
  actions.className = "match-actions";
  const save = document.createElement("button");
  save.className = "primary";
  save.type = "button";
  save.textContent = t("saveLogin");
  save.addEventListener("click", () =>
    run(async () => {
      await send({ type: "saveCapture", email: select.value });
      setStatus(t("savedLogin"));
    }),
  );
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.textContent = t("dismiss");
  dismiss.addEventListener("click", () => run(() => send({ type: "dismissCapture" })));
  actions.append(save, dismiss);
  box.append(title, detail, select, actions);
}

function renderMatches() {
  const box = $("matches");
  box.innerHTML = "";
  $("tabInfo").textContent = state.tab && state.tab.host ? `${t("host")}: ${state.tab.host}` : "";
  if (!state.unlockedCount) return;
  if (!state.tab || !state.tab.fillable) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = t("noForm");
    box.append(empty);
  }
  if (!state.matches.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = t("noMatch");
    box.append(empty);
    return;
  }
  for (const match of state.matches) {
    const card = document.createElement("div");
    card.className = "match";
    const title = document.createElement("div");
    title.className = "match-title";
    const name = document.createElement("strong");
    name.textContent = match.name || match.username;
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.style.color = COLORS[match.color] || COLORS.emerald;
    badge.textContent = match.label || match.email;
    title.append(name, badge);
    const user = document.createElement("div");
    user.className = "muted";
    user.textContent = match.username || match.email;
    const actions = document.createElement("div");
    actions.className = "match-actions";
    const fill = document.createElement("button");
    fill.className = "primary";
    fill.type = "button";
    fill.textContent = pendingForce && pendingForce.itemId === match.itemId ? t("force") : t("fill");
    fill.addEventListener("click", () => fillMatch(match, Boolean(pendingForce && pendingForce.itemId === match.itemId && pendingForce.loginId === match.loginId)));
    actions.append(fill);
    if (match.hasTotp) {
      const copy = document.createElement("button");
      copy.type = "button";
      copy.textContent = t("copyTotp");
      copy.addEventListener("click", () =>
        run(async () => {
          const result = await send({ type: "totp", email: match.email, itemId: match.itemId, loginId: match.loginId });
          await navigator.clipboard.writeText(result.totp.code);
          setStatus(`${t("copied")} ${result.totp.code} · ${result.totp.remain}s`);
        }),
      );
      actions.append(copy);
    }
    card.append(title, user, actions);
    box.append(card);
  }
}

function render(next) {
  state = next;
  lang = next.lang === "en" ? "en" : "tr";
  applyLang();
  if (document.activeElement !== $("server")) $("server").value = next.serverUrl || "";
  renderAccounts();
  renderWarn();
  renderCapture();
  renderMatches();
}

async function run(fn) {
  try {
    const result = await fn();
    if (result && result.state) render(result.state);
    return result;
  } catch (error) {
    if (error.code === "totp_required") {
      $("totpLabel").hidden = false;
      $("totp").hidden = false;
    }
    setStatus(errorText(error.code || error.message));
    return null;
  }
}

async function fillMatch(match, force) {
  await run(async () => {
    let result = await send({
      type: "fill",
      email: match.email,
      itemId: match.itemId,
      loginId: match.loginId,
      force,
    });
    if (result && result.error === "biometric_required") {
      const approved = await send({ type: "confirmBiometric" });
      if (!approved || !approved.ok) {
        setStatus(t("generic"));
        return approved;
      }
      result = await send({
        type: "fill",
        email: match.email,
        itemId: match.itemId,
        loginId: match.loginId,
        force,
        bioOk: true,
      });
    }
    if (result.result && result.result.risk && !result.result.ok) {
      pendingForce = { itemId: match.itemId, loginId: match.loginId };
      setStatus(t(result.result.risk === "both" ? "both" : result.result.risk === "cross" ? "cross" : "http"));
      render(result.state);
      return result;
    }
    pendingForce = null;
    setStatus(result.result && result.result.ok ? t("filled") : t("noForm"));
    return result;
  });
}

$("saveServer").addEventListener("click", () =>
  run(async () => {
    setStatus(t("working"));
    const result = await send({ type: "setServer", serverUrl: $("server").value });
    setStatus(t("savedServer"));
    return result;
  }),
);

$("unlock").addEventListener("click", () =>
  run(async () => {
    setStatus(t("working"));
    $("unlock").disabled = true;
    try {
      const result = await send({
        type: "unlock",
        email: $("email").value,
        password: $("master").value,
        totp: $("totp").value,
      });
      $("master").value = "";
      $("totp").value = "";
      setStatus("");
      return result;
    } finally {
      $("unlock").disabled = false;
    }
  }),
);

$("lock").addEventListener("click", () => run(() => send({ type: "lockAll" })));
$("refresh").addEventListener("click", () => run(() => send({ type: "refresh" })));
$("openApp").addEventListener("click", () => run(() => send({ type: "openApp" })));
$("lang").addEventListener("click", () => run(() => send({ type: "setLang", lang: lang === "tr" ? "en" : "tr" })));

async function loadLockPrefs() {
  const result = await send({ type: "getLockPrefs" });
  const prefs = result.prefs || { mode: "until_device_restart", minutes: 15, lockOnSleep: false };
  $("lockTimeout").value = prefs.mode === "idle" ? String(prefs.minutes || 15) : "until_device_restart";
  $("lockSleep").checked = prefs.lockOnSleep === true;
}

$("lockTimeout").addEventListener("change", () =>
  run(async () => {
    const value = $("lockTimeout").value;
    if (value === "until_device_restart") $("lockSleep").checked = false;
    else if (!$("lockSleep").checked && value !== "until_device_restart") $("lockSleep").checked = true;
    const prefs = value === "until_device_restart"
      ? { mode: "until_device_restart", minutes: 15, lockOnSleep: false }
      : { mode: "idle", minutes: Number(value), lockOnSleep: $("lockSleep").checked };
    return send({ type: "setLockPrefs", prefs });
  }),
);
$("lockSleep").addEventListener("change", () => $("lockTimeout").dispatchEvent(new Event("change")));

run(async () => {
  await loadLockPrefs();
  return send({ type: "getState" });
});


// v1.2.0: Desktop bridge pairing token
(async function initBridgeToken() {
  const input = document.getElementById("bridgeToken");
  const btn = document.getElementById("saveBridgeToken");
  if (!input || !btn) return;
  try {
    const stored = await chrome.storage.local.get(["bridgeToken"]);
    if (stored && typeof stored.bridgeToken === "string") input.value = stored.bridgeToken;
  } catch {
    /* ignore */
  }
  btn.addEventListener("click", async () => {
    const token = String(input.value || "").trim();
    await chrome.storage.local.set({ bridgeToken: token });
    const status = document.getElementById("status");
    if (status) status.textContent = token ? "Eşleştirme kodu kaydedildi." : "Eşleştirme kodu temizlendi.";
  });
})();

// v1.2.60: back to the simple (app-connected) window.
document.getElementById("backSimple")?.addEventListener("click", () => { location.href = "popup.html"; });
