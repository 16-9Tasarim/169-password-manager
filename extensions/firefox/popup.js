// v1.2.60: Sticky-like extension window. No sign-in, no pairing code: it works while the 169 app is open and
// shows the open site's logins straight from the app. Closed app → «Uygulamayı aç», locked → «Kilidi aç».
// The old standalone window (own sign-in) is still reachable under «Gelişmiş».
const ext = globalThis.chrome;
const $ = (id) => document.getElementById(id);
let lang = "tr";
let state = null;
let pollTimer = null;
let searchTimer = null;
let addOpen = false;

const T = {
  tr: {
    closed: "Uygulama kapalı", locked: "Kilitli", open: "Açık", checking: "Bakılıyor…",
    closedTitle: "Uygulama kapalı", closedHint: "Eklenti, 169 uygulaması açıkken çalışır. Şifre girmen gerekmez.",
    launch: "Uygulamayı aç", openByHand: "169'u bir kez elle aç (Windows: Başlat menüsü, Mac: Uygulamalar klasörü); uygulamayı güncellersen bu düğme de çalışır.", launching: "Açılıyor…", notInstalled: "169 bu bilgisayarda bulunamadı. Uygulamayı kurup bir kez açman yeterli.",
    lockedTitle: "Kasa kilitli", lockedHint: "Uygulamada Windows Hello, Touch ID ya da ana şifrenle aç; eklenti kendiliğinden açılır.", unlock: "Kilidi aç",
    thisSite: "Bu site", noSite: "Bir web sitesinde değilsin", noMatch: "Bu site için kayıtlı giriş yok. «Ekle» ile ekleyebilirsin.",
    search: "Tüm kasada ara…", fill: "Doldur", user: "Kullanıcı adı", pass: "Şifre", code: "Kod",
    copiedUser: "Kullanıcı adı kopyalandı.", copiedPass: (s) => `Şifre kopyalandı — ${s} sn sonra panodan silinir.`, copiedCode: (s) => `Kod kopyalandı — ${s} sn sonra silinir.`,
    filled: "Dolduruldu.", fillFail: "Bu sayfada giriş alanı bulunamadı.", oldApp: "Bunun için 169 uygulamasını güncelle.", failed: "İşlem yapılamadı.",
    add: "Ekle", login: "Giriş", note: "Not", site: "Site", userLbl: "Kullanıcı adı / e-posta", passLbl: "Şifre", vault: "Kasa", lockedVault: "kilitli",
    title: "Başlık", text: "Not", withUrl: "Bu sitenin adresini ekle", cancel: "Vazgeç", save: "Kaydet", gen: "Güçlü şifre üret", show: "Göster",
    savedLogin: "Giriş kasana kaydedildi.", savedNote: "Not kasana kaydedildi.", needPass: "Şifre boş olamaz.", needNote: "Başlık ya da not yaz.",
    showApp: "Uygulamayı göster", advanced: "Gelişmiş", noResult: "Sonuç yok.",
  },
  en: {
    closed: "App closed", locked: "Locked", open: "Open", checking: "Checking…",
    closedTitle: "The app is closed", closedHint: "The extension works while the 169 app is open. No password needed here.",
    launch: "Open the app", openByHand: "Open 169 from the Start menu / Applications once; update it so this button works next time.", launching: "Opening…", notInstalled: "169 was not found on this computer. Install it and open it once.",
    lockedTitle: "Vault locked", lockedHint: "Unlock in the app with Windows Hello, Touch ID or your master password; the extension follows.", unlock: "Unlock",
    thisSite: "This site", noSite: "You are not on a website", noMatch: "No saved login for this site. Use «Add».",
    search: "Search the whole vault…", fill: "Fill", user: "Username", pass: "Password", code: "Code",
    copiedUser: "Username copied.", copiedPass: (s) => `Password copied — cleared in ${s} s.`, copiedCode: (s) => `Code copied — cleared in ${s} s.`,
    filled: "Filled.", fillFail: "No sign-in field on this page.", oldApp: "Update the 169 app for this.", failed: "Could not do that.",
    add: "Add", login: "Login", note: "Note", site: "Site", userLbl: "Username / email", passLbl: "Password", vault: "Vault", lockedVault: "locked",
    title: "Title", text: "Note", withUrl: "Add this site's address", cancel: "Cancel", save: "Save", gen: "Generate a strong password", show: "Show",
    savedLogin: "Login saved to your vault.", savedNote: "Note saved to your vault.", needPass: "Password can not be empty.", needNote: "Write a title or a note.",
    showApp: "Show the app", advanced: "Advanced", noResult: "No results.",
  },
};
const t = (k, ...a) => { const v = (T[lang] || T.tr)[k]; return typeof v === "function" ? v(...a) : v; };

function send(message) {
  return new Promise((resolve) => {
    try { ext.runtime.sendMessage(message, (r) => resolve(ext.runtime.lastError ? null : r)); } catch { resolve(null); }
  });
}

let toastTimer = null;
function toast(text, err = false) {
  const el = $("toast");
  el.textContent = text;
  el.className = err ? "toast err" : "toast";
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function applyTexts() {
  document.documentElement.lang = lang;
  const set = (id, key) => { const el = $(id); if (el) el.textContent = t(key); };
  set("tClosed", "closedTitle"); set("tClosedHint", "closedHint"); set("launchBtn", "launch");
  set("tLocked", "lockedTitle"); set("tLockedHint", "lockedHint"); set("unlockBtn", "unlock");
  set("tThisSite", "thisSite"); set("addLabel", "add"); set("tabLogin", "login"); set("tabNote", "note");
  set("lSite", "site"); set("lUser", "userLbl"); set("lPass", "passLbl"); set("lVault1", "vault"); set("lVault2", "vault");
  set("lTitle", "title"); set("lText", "text"); set("lUrl", "withUrl"); set("cancel1", "cancel"); set("cancel2", "cancel");
  set("saveLogin", "save"); set("saveNote", "save"); set("openApp", "showApp"); set("advanced", "advanced");
  $("search").placeholder = t("search");
  $("genBtn").title = t("gen"); $("showBtn").title = t("show"); $("addBtn").title = t("add");
}

function mk(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function entryRow(e, canFill) {
  const row = mk("div", "entry");
  const txt = mk("div", "entry-text");
  txt.append(mk("b", "", e.name || e.host || "—"), mk("span", "", e.user || e.host || ""));
  const acts = mk("div", "entry-actions");
  if (canFill && e.hasPass) {
    const b = mk("button", "mini fill", t("fill"));
    b.type = "button";
    b.addEventListener("click", () => fill(e.id));
    acts.append(b);
  }
  if (e.user) acts.append(copyBtn(e.id, "user", "👤", t("user")));
  if (e.hasPass !== false) acts.append(copyBtn(e.id, "pass", "🔑", t("pass")));
  if (e.hasTotp) acts.append(copyBtn(e.id, "totp", "⏱", t("code")));
  row.append(txt, acts);
  return row;
}

function copyBtn(id, field, icon, title) {
  const b = mk("button", "mini", icon);
  b.type = "button";
  b.title = title;
  b.setAttribute("aria-label", title);
  b.addEventListener("click", async () => {
    const r = await send({ type: "desktopCopy", id, field });
    if (!r || !r.ok) { toast(r && r.error === "old_app" ? t("oldApp") : t("failed"), true); return; }
    toast(field === "user" ? t("copiedUser") : field === "pass" ? t("copiedPass", r.clearsIn || 30) : t("copiedCode", r.clearsIn || 30));
  });
  return b;
}

async function fill(id) {
  const r = await send({ type: "desktopFill", id });
  if (r && r.ok) { toast(t("filled")); setTimeout(() => window.close(), 500); }
  else toast(t("fillFail"), true);
}

function render() {
  const s = state || { running: false };
  const line = $("stateLine");
  line.className = `state ${s.unlocked ? "on" : s.running ? "locked" : ""}`;
  $("stateText").textContent = s.unlocked ? t("open") : s.running ? t("locked") : t("closed");
  $("logo").src = s.unlocked ? "icons/icon-32.png" : "icons/icon-locked-32.png";
  $("vClosed").hidden = s.running;
  $("vLocked").hidden = !s.running || s.unlocked;
  $("vOpen").hidden = !s.unlocked || addOpen;
  $("vAdd").hidden = !s.unlocked || !addOpen;
  $("addBtn").hidden = !s.unlocked || addOpen;
  $("openApp").hidden = !s.running;
  if (!s.unlocked) return;
  $("siteHost").textContent = s.host || t("noSite");
  $("siteIcon").textContent = (s.host || "?").replace(/^www\./, "").charAt(0).toUpperCase() || "?";
  const list = $("matches");
  list.replaceChildren(...(s.entries || []).map((e) => entryRow(e, true)));
  $("noMatch").hidden = Boolean((s.entries || []).length) || !s.host;
  $("noMatch").textContent = t("noMatch");
}

async function refresh() {
  state = await send({ type: "desktopState" });
  render();
  clearTimeout(pollTimer);
  // While closed or locked, follow the app: the window turns green by itself once it is opened.
  if (!state || !state.unlocked) pollTimer = setTimeout(refresh, 1500);
}

function fillVaults(select) {
  select.replaceChildren();
  for (const v of (state && state.vaults) || []) {
    const o = mk("option", "", v.locked ? `${v.label} (${t("lockedVault")})` : v.label);
    o.value = v.id;
    if (v.id === state.suggest) o.selected = true;
    select.append(o);
  }
  select.closest("label").hidden = select.options.length < 2;
}

function openAdd(tab = "login") {
  addOpen = true;
  $("aSite").value = (state && state.host) || "";
  $("aUser").value = ""; $("aPass").value = ""; $("aPass").type = "password";
  $("nTitle").value = (state && state.title) || ""; $("nText").value = "";
  $("nUrl").closest("label").hidden = !(state && state.url);
  fillVaults($("aVault1")); fillVaults($("aVault2"));
  // Login needs a website; on other pages the note tab opens.
  switchTab(state && state.host ? tab : "note");
  render();
  setTimeout(() => (tab === "note" || !(state && state.host) ? $("nTitle") : $("aUser")).focus(), 30);
}
function closeAdd() { addOpen = false; render(); }
function switchTab(tab) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  $("fLogin").hidden = tab !== "login";
  $("fNote").hidden = tab !== "note";
  $("tabLogin").disabled = !(state && state.host);
}

function strongPassword(len = 20) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?-_";
  const out = [];
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  for (let i = 0; i < len; i += 1) out.push(chars[buf[i] % chars.length]);
  return out.join("");
}

async function init() {
  try { const st = await ext.storage.local.get(["lang"]); lang = st.lang === "en" ? "en" : "tr"; } catch { /* ignore */ }
  applyTexts();
  $("stateText").textContent = t("checking");

  $("launchBtn").addEventListener("click", async () => {
    const btn = $("launchBtn");
    btn.disabled = true; btn.textContent = t("launching");
    const r = await send({ type: "desktopLaunch" });
    if (!r || !r.ok) { $("launchMsg").textContent = r && r.error === "open_by_hand" ? t("openByHand") : t("notInstalled"); $("launchMsg").hidden = false; }
    setTimeout(() => { btn.disabled = false; btn.textContent = t("launch"); }, 4000);
  });
  $("unlockBtn").addEventListener("click", () => send({ type: "desktopUnlock" }));
  $("openApp").addEventListener("click", () => send({ type: "desktopLaunch" }));
  $("advanced").addEventListener("click", () => { location.href = "classic.html"; });
  $("addBtn").addEventListener("click", () => openAdd("login"));
  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  document.querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", closeAdd));
  $("genBtn").addEventListener("click", () => { $("aPass").value = strongPassword(); $("aPass").type = "text"; });
  $("showBtn").addEventListener("click", () => { $("aPass").type = $("aPass").type === "password" ? "text" : "password"; });

  $("fLogin").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!$("aPass").value) { toast(t("needPass"), true); return; }
    const r = await send({ type: "desktopSaveLogin", url: (state && state.url) || "", title: (state && state.title) || "", username: $("aUser").value.trim(), password: $("aPass").value, account: $("aVault1").value || "" });
    if (r && r.ok) { toast(t("savedLogin")); closeAdd(); setTimeout(refresh, 900); } else toast(t("failed"), true);
  });
  $("fNote").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const title = $("nTitle").value.trim(), text = $("nText").value;
    if (!title && !text.trim()) { toast(t("needNote"), true); return; }
    const r = await send({ type: "desktopSaveNote", title, text, withUrl: $("nUrl").checked, account: $("aVault2").value || "" });
    if (r && r.ok) { toast(t("savedNote")); closeAdd(); } else toast(r && r.error === "old_app" ? t("oldApp") : t("failed"), true);
  });

  $("search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    const q = $("search").value.trim();
    searchTimer = setTimeout(async () => {
      const box = $("results");
      if (!q) { box.replaceChildren(); return; }
      const r = await send({ type: "desktopSearch", q });
      const matchIds = new Set(((state && state.entries) || []).map((e) => e.id));
      if (r && r.oldApp) { box.replaceChildren(mk("p", "muted small empty", t("oldApp"))); return; }
      const items = (r && r.entries) || [];
      box.replaceChildren(...(items.length ? items.map((e) => entryRow(e, matchIds.has(e.id))) : [mk("p", "muted small empty", t("noResult"))]));
    }, 200);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && addOpen) { e.preventDefault(); closeAdd(); } });

  await refresh();
}

init();
