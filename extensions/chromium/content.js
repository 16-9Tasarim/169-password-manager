(function () {
  if (globalThis.__pm169Content) return;
  globalThis.__pm169Content = true;

  const HOST_ID = "pm169-autofill-root";
  const Z = "2147483647";
  const state = {
    profiles: null,
    profilesAt: 0,
    icons: new Map(),
    active: null,
    popLang: "tr",
    scanTimer: 0,
    pending: null,
    layer: null,
    shadow: null,
    pop: null,
  };

  const TR_MAP = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U", â: "a", Â: "A", î: "i", Î: "I", û: "u", Û: "U" };

  function transliterate(value) {
    return String(value || "").replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (ch) => TR_MAP[ch] || ch);
  }

  function norm(value) {
    return transliterate(String(value || "")).toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  function visible(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.closest && el.closest("#" + HOST_ID)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 36 && rect.height >= 16;
  }

  function labelText(el) {
    const bits = [el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute("aria-label"), el.getAttribute("data-testid")];
    if (el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lab) bits.push(lab.textContent);
    }
    const parentLabel = el.closest && el.closest("label");
    if (parentLabel) bits.push(parentLabel.textContent);
    return bits.filter(Boolean).join(" ");
  }

  function classify(el) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return "";
    const type = (el.getAttribute("type") || (el instanceof HTMLSelectElement ? "select" : "text")).toLowerCase();
    if (["hidden", "submit", "button", "checkbox", "radio", "file", "image", "reset", "range", "color"].includes(type)) return "";
    const ac = (el.autocomplete || "").toLowerCase();
    const hint = labelText(el);
    if (ac === "one-time-code" || /\b(otp|totp|2fa|mfa|auth.?code|verif(y|ication).?code|doğrulama|dogrulama|tek.?kullan)/i.test(hint)) return "totp";
    if (type === "password" || ac === "current-password" || ac === "new-password" || /pass(word)?|parola|şifre|sifre/i.test(hint)) return "password";
    if (ac === "username" || ac === "email" || type === "email" || /e-?mail|user(name)?|login|kullanıcı|kullanici/i.test(hint)) return type === "email" || /mail/i.test(hint) ? "email" : "username";
    if (ac === "cc-number" || /card.?number|kart.?no|cc-number/i.test(hint)) return "cardNumber";
    if (ac === "cc-name" || /card.?holder|kart.?sahib/i.test(hint)) return "cardHolder";
    if (ac === "cc-exp" || /expir|son.?kullan/i.test(hint)) return "cardExpiry";
    if (ac === "cc-csc" || /cvv|cvc|csc/i.test(hint)) return "cardCvv";
    if (ac === "given-name" || /first.?name|given|adınız|adiniz|^ad$/i.test(hint.trim()) || /\bad\b/i.test(hint) && !/soyad|address|adres/i.test(hint)) return "firstName";
    if (ac === "family-name" || /last.?name|family|soyad/i.test(hint)) return "lastName";
    if (ac === "name" || /full.?name|ad soyad/i.test(hint)) return "fullName";
    if (ac === "street-address" || ac === "address-line1" || /address|adres|street|sokak|cadde/i.test(hint)) return "address1";
    if (ac === "address-level2" || /city|şehir|sehir|\bil\b/i.test(hint)) return "city";
    if (ac === "address-level1" || /state|province|ilçe|ilce|district/i.test(hint)) return "state";
    if (ac === "postal-code" || /zip|postal|posta/i.test(hint)) return "zip";
    if (ac === "country" || ac === "country-name" || /country|ülke|ulke/i.test(hint)) return "country";
    if (ac === "organization" || /company|şirket|sirket|organization/i.test(hint)) return "company";
    if (ac === "organization-title" || /job.?title|unvan|ünvan/i.test(hint)) return "jobTitle";
    if (type === "tel" || ac === "tel" || /phone|telefon|mobile|gsm/i.test(hint)) return "phone";
    if (el instanceof HTMLInputElement && (type === "text" || type === "")) return "text";
    return "";
  }

  function setNativeValue(el, value) {
    if (!el || value == null || value === "") return false;
    const next = String(value);
    if (el instanceof HTMLSelectElement) {
      const chosen = matchSelect(el, [next]);
      if (!chosen) return false;
      const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
      if (el._valueTracker) el._valueTracker.setValue("");
      if (desc && desc.set) desc.set.call(el, chosen);
      else el.value = chosen;
    } else {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, "value");
      if (el._valueTracker) el._valueTracker.setValue("");
      if (desc && desc.set) desc.set.call(el, next);
      else el.value = next;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    return true;
  }

  function matchSelect(select, candidates) {
    const options = [...select.options];
    const wanted = candidates.flatMap(countryAliases).map(norm).filter(Boolean);
    for (const option of options) {
      const keys = [option.value, option.text, option.label].map(norm);
      if (keys.some((key) => wanted.includes(key))) return option.value;
    }
    for (const option of options) {
      const keys = [option.value, option.text, option.label].map(norm);
      if (keys.some((key) => wanted.some((want) => want && key && (key.includes(want) || want.includes(key))))) return option.value;
    }
    return "";
  }

  function countryAliases(value) {
    const key = norm(value);
    if (["tr", "turkiye", "turkey"].includes(key)) return [value, "TR", "Türkiye", "Turkiye", "Turkey"];
    return [value];
  }

  function detectLang() {
    const html = (document.documentElement.lang || "").toLowerCase();
    const meta = [...document.querySelectorAll("meta[http-equiv='content-language'], meta[name='language'], meta[property='og:locale']")]
      .map((node) => (node.getAttribute("content") || "").toLowerCase())
      .join(" ");
    const labels = [...document.querySelectorAll("label, legend, th")].map((node) => node.textContent || "").join(" ");
    const blob = `${html} ${meta} ${labels}`;
    const trHits = (blob.match(/adres|ilçe|ilce|\bil\b|telefon|ülke|ulke|soyad|posta kodu/gi) || []).length + (/^tr\b/.test(html) || /\btr[-_]/.test(meta) ? 3 : 0);
    const enHits = (blob.match(/address|street|city|state|zip|postal|country|phone/gi) || []).length + (/^en\b/.test(html) || /\ben[-_]/.test(meta) ? 3 : 0);
    if (enHits > trHits) return "en";
    if (trHits > 0) return "tr";
    return html.startsWith("en") ? "en" : "tr";
  }

  function formFields(scope) {
    const root = scope && scope.querySelectorAll ? scope : document;
    return [...root.querySelectorAll("input, textarea, select")].filter(visible);
  }

  function loginFields() {
    const passwords = [...document.querySelectorAll('input[type="password"]')].filter(visible);
    const pass = passwords[0] || null;
    const scope = (pass && pass.form) || document;
    const candidates = formFields(scope).filter((el) => el !== pass && (classify(el) === "username" || classify(el) === "email" || classify(el) === "text"));
    const user =
      candidates.find((el) => classify(el) === "username" || classify(el) === "email") ||
      candidates[0] ||
      null;
    return { user, pass, form: (pass && pass.form) || (user && user.form) || null };
  }

  function formRisk(form) {
    const action = (form && form.getAttribute("action")) || location.href;
    try {
      const target = new URL(action, location.href);
      const insecure = location.protocol === "http:" || target.protocol === "http:";
      const cross = target.hostname !== location.hostname;
      if (insecure && cross) return "both";
      if (cross) return "cross";
      if (insecure) return "http";
    } catch {
      return "";
    }
    return "";
  }

  function probe() {
    const found = loginFields();
    const any = formFields(document).some((el) => classify(el) && classify(el) !== "text");
    return { fillable: Boolean(found.user || found.pass || any), risk: formRisk(found.form), url: location.href };
  }

  function fillLogin(message) {
    const found = loginFields();
    const risk = formRisk(found.form);
    if (risk && !message.force) return { ok: false, risk };
    let ok = false;
    if (found.user && message.username) ok = setNativeValue(found.user, message.username) || ok;
    if (found.pass && message.password) ok = setNativeValue(found.pass, message.password) || ok;
    if (!found.pass && message.password) {
      state.pending = { host: location.hostname, username: message.username || "", password: message.password, until: Date.now() + 120000 };
    }
    return { ok: ok || Boolean(found.user || found.pass), risk, submitted: false };
  }

  function identityPack(profile, lang) {
    const pack = (profile && profile[lang]) || {};
    const other = (profile && profile[lang === "en" ? "tr" : "en"]) || {};
    const out = {};
    for (const key of ["firstName", "lastName", "email", "phone", "address1", "city", "state", "zip", "country", "company", "jobTitle"]) {
      out[key] = pack[key] || other[key] || "";
    }
    if (!out.firstName && !out.lastName && pack.fullName) out.fullName = pack.fullName;
    out.fullName = pack.fullName || [out.firstName, out.lastName].filter(Boolean).join(" ");
    return out;
  }

  function fillIdentity(profile, lang, scope) {
    const values = identityPack(profile, lang);
    let filled = 0;
    for (const el of formFields(scope || document)) {
      const kind = classify(el);
      const value = kind === "phone" ? values.phone : values[kind];
      if (!value) continue;
      if (el instanceof HTMLSelectElement) {
        const aliases = kind === "country" ? countryAliases(value).concat(countryAliases(values.country), [profile.tr && profile.tr.country, profile.en && profile.en.country]) : [value, profile.tr && profile.tr[kind], profile.en && profile.en[kind]];
        const chosen = matchSelect(el, aliases.filter(Boolean));
        if (chosen && setNativeValue(el, chosen)) filled += 1;
      } else if (setNativeValue(el, value)) filled += 1;
    }
    return filled;
  }

  function fillCard(card, scope) {
    let filled = 0;
    for (const el of formFields(scope || document)) {
      const kind = classify(el);
      const value = kind === "cardNumber" ? card.number : kind === "cardHolder" ? card.holder : kind === "cardExpiry" ? card.expiry : kind === "cardCvv" ? card.cvv : "";
      if (value && setNativeValue(el, value)) filled += 1;
    }
    return filled;
  }

  function ensureLayer() {
    if (state.layer && state.layer.isConnected && state.shadow) return state.shadow;
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-pm169", "root");
    host.style.cssText = `all:initial;position:fixed;inset:0;width:0;height:0;pointer-events:none;z-index:${Z};`;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
      :host { all: initial; }
      .icon {
        position: fixed; width: 20px; height: 20px; border: 0; padding: 0; margin: 0;
        border-radius: 6px; background: #111419; color: #e8edf2; pointer-events: auto;
        box-shadow: 0 0 0 1px rgba(16, 185, 129, 0.35); cursor: pointer; display: grid; place-items: center;
        font: 700 8px/1 "Segoe UI", sans-serif; letter-spacing: -0.02em; z-index: ${Z};
        transition: transform 0.12s ease, box-shadow 0.12s ease;
      }
      .icon:hover { transform: scale(1.06); }
      .icon.locked {
        background: #161b22;
        box-shadow: 0 0 0 1px rgba(100, 116, 139, 0.45);
        opacity: 0.9;
      }
      .wake-tip {
        position: fixed; max-width: 280px; pointer-events: auto;
        background: #111419; color: #eef3f7; border: 1px solid rgba(255,255,255,0.1);
        border-radius: 10px; box-shadow: 0 12px 28px rgba(0,0,0,0.45);
        padding: 8px 11px; z-index: ${Z}; font: 12px/1.4 "Segoe UI", sans-serif;
      }
      .icon svg { width: 12px; height: 12px; display: block; }
      .pop {
        position: fixed; min-width: 220px; max-width: 320px; pointer-events: auto;
        background: #121418; color: #e8edf2; border: 1px solid #2a333b; border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0,0,0,.35); padding: 8px; z-index: ${Z};
        font: 12px/1.35 "Segoe UI", sans-serif;
      }
      .langs { display: flex; gap: 6px; margin-bottom: 6px; }
      .langs button, .row {
        border: 1px solid #2a333b; background: #1b2127; color: #e8edf2; border-radius: 999px;
        padding: 3px 8px; cursor: pointer; font: inherit;
      }
      .langs button.on { background: #1f8a64; border-color: #1f8a64; }
      .row { display: block; width: 100%; text-align: left; border-radius: 8px; margin-top: 4px; }
      .row small { display: block; color: #9aa7b2; }
      .muted { color: #9aa7b2; padding: 4px; }
      /* v1.2.19 — Sticky-style menu */
      .pop.menu { padding: 0; min-width: 260px; max-width: 340px; overflow: hidden; }
      .head { display: flex; align-items: center; gap: 8px; padding: 9px 11px; border-bottom: 1px solid #222a31; background: #0e1115; }
      .head svg { width: 16px; height: 16px; flex: none; }
      .head b { font-size: 12px; }
      .head span { margin-left: auto; color: #7d8a96; font-size: 11px; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .sec { padding: 6px 6px 2px; }
      .sec-t { display: flex; align-items: center; justify-content: space-between; color: #7d8a96; font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; padding: 2px 6px 4px; }
      .sec-t .langs { margin: 0; }
      .sec-t .langs button { padding: 1px 7px; font-size: 10px; }
      .item { display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box; border: 0; background: transparent; color: #e8edf2; border-radius: 8px; padding: 6px; cursor: pointer; font: inherit; text-align: left; }
      .item:hover, .item:focus-visible { background: #1b232a; outline: none; }
      .av { width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center; background: rgba(16,185,129,.14); color: #6ee7b7; font-weight: 700; font-size: 12px; flex: none; }
      .av.card { background: rgba(245,158,11,.14); color: #fbbf24; }
      .av.id { background: rgba(6,182,212,.14); color: #67e8f9; }
      .txt { min-width: 0; flex: 1; display: grid; }
      .txt strong, .txt small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .txt small { color: #9aa7b2; }
      .go { flex: none; border: 1px solid #2a333b; background: #151b20; color: #6ee7b7; border-radius: 7px; padding: 4px 7px; cursor: pointer; font: 700 11px/1 "Segoe UI", sans-serif; }
      .go:hover { background: #10b981; color: #04140e; border-color: #10b981; }
      .ed { flex: none; border: 1px solid #2a333b; background: #151b20; color: #9aa7b1; border-radius: 7px; padding: 4px 6px; cursor: pointer; font: 700 11px/1 "Segoe UI", sans-serif; }
      .ed:hover { color: #e6edf3; border-color: #3b4750; }
      .foot { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px; border-top: 1px solid #222a31; margin-top: 4px; }
      .foot button { flex: 1 1 auto; border: 0; background: transparent; color: #cbd5df; border-radius: 7px; padding: 6px 8px; cursor: pointer; font: inherit; white-space: nowrap; }
      .foot button:hover { background: #1b232a; color: #fff; }
      .confirm { margin: 4px 6px 6px; padding: 8px; border-radius: 9px; background: #191f25; border: 1px solid #2f3a44; }
      .confirm p { margin: 0 0 8px; }
      .confirm .btns { display: flex; gap: 6px; justify-content: flex-end; }
      .confirm button { border: 1px solid #2a333b; background: transparent; color: #e8edf2; border-radius: 7px; padding: 5px 10px; cursor: pointer; font: inherit; }
      .confirm button.ok { background: #10b981; border-color: #10b981; color: #04140e; font-weight: 700; }
    </style><div class="layer"></div>`;
    (document.documentElement || document.body).appendChild(host);
    state.layer = host;
    state.shadow = shadow;
    host.dataset.iconCount = "0";
    return shadow;
  }

  function layer() {
    return ensureLayer().querySelector(".layer");
  }

  function iconSvg(unlocked) {
    const fill = unlocked ? "#10b981" : "#64748b";
    const fg = unlocked ? "#04140e" : "#0f172a";
    return `<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="${fill}" d="M8 1.2 13.2 3v4.1c0 3.3-2.1 5.6-5.2 6.7C4.9 12.7 2.8 10.4 2.8 7.1V3L8 1.2z"/><text x="8" y="9.4" text-anchor="middle" fill="${fg}" font-size="5.2" font-family="Segoe UI, sans-serif" font-weight="700">169</text></svg>`;
  }

  function showWakeTooltip(el, text) {
    closePopover();
    const tip = document.createElement("div");
    tip.className = "wake-tip";
    tip.textContent = text;
    placePopover(el, tip);
    layer().appendChild(tip);
    state.pop = tip;
    state.active = el;
    window.setTimeout(() => {
      if (state.pop === tip) closePopover();
    }, 3200);
  }

  async function handleLockedIconClick(el) {
    const lang = detectLang();
    try {
      const res = await chrome.runtime.sendMessage({ type: "wakeDesktopUnlock" });
      if (res && res.desktopRunning) {
        if (res.unlocked) {
          await loadProfiles(true);
          scan();
          renderPopover(el);
          return;
        }
        showWakeTooltip(
          el,
          lang === "en"
            ? "169 Password Manager unlock screen opened…"
            : "169 Password Manager kilit açma ekranı açılıyor…",
        );
      } else {
        showWakeTooltip(
          el,
          lang === "en"
            ? "169 Password Manager desktop app is not running. Open the app or extension to unlock."
            : "169 Password Manager masaüstü uygulaması çalışmıyor. Kilidi açmak için uygulamayı veya eklentiyi açın.",
        );
      }
    } catch {
      showWakeTooltip(
        el,
        lang === "en"
          ? "Open 169 Password Manager to unlock your vault."
          : "Kasanı açmak için 169 Password Manager'ı açın.",
      );
    }
  }

  function placeIcon(el, button) {
    const rect = el.getBoundingClientRect();
    const top = Math.round(rect.top + Math.max(0, (rect.height - 18) / 2));
    const left = Math.round(rect.right - 22);
    button.style.top = `${top}px`;
    button.style.left = `${left}px`;
    button.hidden = rect.bottom < 0 || rect.top > window.innerHeight || rect.width < 36;
  }

  function removeIcon(el) {
    const row = state.icons.get(el);
    if (row) row.button.remove();
    state.icons.delete(el);
  }

  function fillableKind(kind) {
    return kind && kind !== "text";
  }

  async function loadProfiles(force) {
    if (!force && state.profiles && Date.now() - state.profilesAt < 1500) return state.profiles;
    try {
      const result = await chrome.runtime.sendMessage({ type: "fillProfiles", url: location.href });
      state.profiles = result && result.ok ? result.profiles : { locked: true, logins: [], identities: [], cards: [] };
    } catch {
      state.profiles = { locked: true, logins: [], identities: [], cards: [] };
    }
    state.profilesAt = Date.now();
    return state.profiles;
  }

  function suggestionsFor(el, lang) {
    const kind = classify(el);
    const profiles = state.profiles || { logins: [], identities: [], cards: [] };
    const rows = [];
    if (kind === "password" || kind === "username" || kind === "email" || kind === "text") {
      for (const login of profiles.logins || []) {
        rows.push({
          type: "login",
          title: login.name || login.username,
          lines: [login.username, "••••••••"],
          login,
        });
      }
    }
    if (["firstName", "lastName", "fullName", "email", "phone", "address1", "city", "state", "zip", "country", "company", "jobTitle", "text"].includes(kind)) {
      for (const identity of profiles.identities || []) {
        const pack = identityPack(identity, lang);
        const lines = [
          ["address1", lang === "en" ? "Address" : "Adres"],
          ["city", lang === "en" ? "City" : "İl"],
          ["state", lang === "en" ? "State" : "İlçe"],
          ["country", lang === "en" ? "Country" : "Ülke"],
          ["zip", lang === "en" ? "Postal code" : "Posta kodu"],
          ["phone", lang === "en" ? "Phone" : "Telefon"],
        ].filter(([key]) => pack[key]).map(([key, label]) => `${label}: ${pack[key]}`);
        rows.push({ type: "identity", title: identity.name, lines, identity });
      }
    }
    if (kind.startsWith("card")) {
      for (const card of profiles.cards || []) {
        rows.push({ type: "card", title: card.name, lines: [card.holder, card.number ? `•••• ${String(card.number).slice(-4)}` : ""], card });
      }
    }
    return rows;
  }

  function closePopover() {
    if (state.pop) state.pop.remove();
    state.pop = null;
    state.active = null;
  }

  // v1.2.19: Sticky-style menu — «Giriş yap ▸» (fill + sign in), fill only, add login, open app, lock.
  function tr(lang, trText, enText) {
    return lang === "en" ? enText : trText;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function noBlur(node) {
    node.addEventListener("mousedown", (event) => event.preventDefault());
    return node;
  }

  function onPress(node, fn) {
    noBlur(node);
    node.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      fn();
    });
    return node;
  }

  function submitLogin(passEl, userEl) {
    const target = passEl || userEl;
    if (!target) return;
    const form = target.form;
    const button =
      (form && form.querySelector('button[type="submit"], input[type="submit"], button:not([type])')) ||
      [...document.querySelectorAll('button, input[type="submit"], [role="button"]')].find((b) => visible(b) && /giri[sş]|oturum|log ?in|sign ?in|devam|continue|next|ileri/i.test(b.textContent || b.value || b.getAttribute("aria-label") || ""));
    window.setTimeout(() => {
      if (button) button.click();
      else if (form && typeof form.requestSubmit === "function") form.requestSubmit();
      else {
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
        target.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      }
    }, 120);
  }

  function renderPopover(anchor) {
    ensureLayer();
    closePopover();
    state.active = anchor;
    state.popLang = detectLang();
    const pop = el("div", "pop menu");
    pop.setAttribute("role", "menu");
    const kind = classify(anchor);
    const ui = (state.profiles && state.profiles.prefs && state.profiles.prefs.lang) || (navigator.language || "tr").slice(0, 2);
    const L = ui === "en" ? "en" : "tr";

    const paint = () => {
      pop.innerHTML = "";
      const head = el("div", "head");
      head.innerHTML = iconSvg(true);
      head.appendChild(el("b", "", "169 Password Manager"));
      head.appendChild(el("span", "", location.hostname.replace(/^www\./, "")));
      pop.appendChild(head);

      const profiles = state.profiles || { logins: [], identities: [], cards: [] };
      const isLoginField = ["password", "username", "email", "text"].includes(kind);
      const isCardField = kind.startsWith("card");
      const isIdField = ["firstName", "lastName", "fullName", "email", "phone", "address1", "city", "state", "zip", "country", "company", "jobTitle", "text"].includes(kind);
      let shown = 0;

      if (isLoginField && (profiles.logins || []).length) {
        const sec = el("div", "sec");
        sec.appendChild(el("div", "sec-t", tr(L, "Giriş yap ▸", "Log in as ▸")));
        for (const login of profiles.logins) {
          const row = el("div", "item");
          row.setAttribute("role", "menuitem");
          row.tabIndex = 0;
          const av = el("span", "av", String(login.name || login.username || "?").trim().charAt(0).toUpperCase() || "•");
          const txt = el("span", "txt");
          txt.appendChild(el("strong", "", login.username || login.name || ""));
          txt.appendChild(el("small", "", login.name && login.username ? login.name : tr(L, "kayıtlı giriş", "saved login")));
          const go = el("button", "go", tr(L, "Giriş ▸", "Log in ▸"));
          go.type = "button";
          go.title = tr(L, "Doldur ve giriş yap", "Fill and sign in");
          const ed = el("button", "ed", "✎");
          ed.type = "button";
          ed.title = tr(L, "Hesabı düzenle…", "Edit login…");
          ed.setAttribute("aria-label", ed.title);
          row.append(av, txt, ed, go);
          onPress(ed, () => { closePopover(); void chrome.runtime.sendMessage({ type: "openApp", editItem: login.itemId || "" }).catch(() => undefined); });
          onPress(row, () => void applyRow(anchor, { type: "login", login }, false));
          onPress(go, () => void applyRow(anchor, { type: "login", login }, true));
          row.title = tr(L, "Yalnız doldur", "Fill only");
          sec.appendChild(row);
          shown++;
        }
        pop.appendChild(sec);
      }

      if (isCardField && (profiles.cards || []).length) {
        const sec = el("div", "sec");
        sec.appendChild(el("div", "sec-t", tr(L, "Kartla doldur", "Fill card")));
        for (const card of profiles.cards) {
          const row = el("div", "item");
          row.tabIndex = 0;
          const last4 = card.number ? String(card.number).replace(/\D/g, "").slice(-4) : "";
          const txt = el("span", "txt");
          txt.appendChild(el("strong", "", card.name || tr(L, "Kart", "Card")));
          txt.appendChild(el("small", "", [card.holder, last4 ? `•••• ${last4}` : ""].filter(Boolean).join(" · ")));
          row.append(el("span", "av card", "▭"), txt);
          onPress(row, () => askCard(sec, row, anchor, card, last4));
          sec.appendChild(row);
          shown++;
        }
        pop.appendChild(sec);
      }

      if (isIdField && (profiles.identities || []).length) {
        const sec = el("div", "sec");
        const t = el("div", "sec-t", tr(L, "Kimlik / adres", "Identity / address"));
        const langs = el("div", "langs");
        for (const lang of ["tr", "en"]) {
          const b = el("button", state.popLang === lang ? "on" : "", lang.toUpperCase());
          b.type = "button";
          b.title = tr(L, "Formun dili", "Form language");
          onPress(b, () => { state.popLang = lang; paint(); });
          langs.appendChild(b);
        }
        t.appendChild(langs);
        sec.appendChild(t);
        for (const identity of profiles.identities) {
          const pack = identityPack(identity, state.popLang);
          const row = el("div", "item");
          row.tabIndex = 0;
          const txt = el("span", "txt");
          txt.appendChild(el("strong", "", identity.name || pack.fullName || ""));
          txt.appendChild(el("small", "", [pack.address1, pack.city].filter(Boolean).join(", ") || pack.email || ""));
          row.append(el("span", "av id", "◉"), txt);
          onPress(row, () => void applyRow(anchor, { type: "identity", identity }, false));
          sec.appendChild(row);
          shown++;
        }
        pop.appendChild(sec);
      }

      if (!shown) {
        pop.appendChild(el("div", "muted", state.profiles && state.profiles.locked ? tr(L, "Kasa kilitli", "Vault locked") : tr(L, "Bu site için kayıt yok", "Nothing saved for this site")));
      }

      const foot = el("div", "foot");
      const add = el("button", "", tr(L, "+ Giriş ekle", "+ Add login"));
      add.type = "button";
      onPress(add, () => {
        const found = loginFields();
        const username = found.user ? found.user.value : "";
        const password = found.pass ? found.pass.value : "";
        closePopover();
        if (password) showSaveBanner({ isUpdate: false, username, password, oldPassword: "" });
        else void chrome.runtime.sendMessage({ type: "openApp" }).catch(() => undefined);
      });
      const open = el("button", "", tr(L, "Uygulamayı aç", "Open app"));
      open.type = "button";
      onPress(open, () => { closePopover(); void chrome.runtime.sendMessage({ type: "openApp" }).catch(() => undefined); });
      const lock = el("button", "", tr(L, "Kilitle", "Lock"));
      lock.type = "button";
      onPress(lock, () => { closePopover(); void chrome.runtime.sendMessage({ type: "lockAll" }).catch(() => undefined).then(() => loadProfiles(true)).then(scan); });
      foot.append(add, open, lock);
      pop.appendChild(foot);
      placePopover(anchor, pop);
    };

    function askCard(sec, row, target, card, last4) {
      const old = pop.querySelector(".confirm");
      if (old) old.remove();
      const box = el("div", "confirm");
      box.appendChild(el("p", "", tr(L, `Kart bilgileri doldurulsun mu? ${last4 ? "•••• " + last4 : ""} (son kullanma ve CVV dahil)`, `Fill this card? ${last4 ? "•••• " + last4 : ""} (expiry and CVV included)`)));
      const btns = el("div", "btns");
      const no = el("button", "", tr(L, "Vazgeç", "Cancel"));
      const yes = el("button", "ok", tr(L, "Doldur", "Fill"));
      no.type = yes.type = "button";
      onPress(no, () => box.remove());
      onPress(yes, () => void applyRow(target, { type: "card", card }, false));
      btns.append(no, yes);
      box.appendChild(btns);
      row.after(box);
      placePopover(target, pop);
    }

    paint();
    layer().appendChild(pop);
    state.pop = pop;
  }

  function placePopover(el, pop) {
    const rect = el.getBoundingClientRect();
    const width = Math.min(320, Math.max(220, rect.width));
    const h = pop.offsetHeight || 180;
    let top = rect.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6);
    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.width = `${Math.round(width)}px`;
  }

  async function confirmIfNeeded(login) {
    const prefs = (state.profiles && state.profiles.prefs) || {};
    const mode = prefs.autofillConfirm || "instant";
    const needs = mode === "biometric_all" || (mode === "biometric_sensitive" && login && login.bioConfirm);
    if (!needs) return true;
    try {
      const result = await chrome.runtime.sendMessage({ type: "confirmBiometric", reason: "autofill" });
      return Boolean(result && result.ok);
    } catch {
      return false;
    }
  }

  async function applyRow(el, row, submit) {
    const scope = el.form || document;
    if (row.type === "login") {
      if (!(await confirmIfNeeded(row.login))) return;
      const found = loginFields();
      if (found.user) setNativeValue(found.user, row.login.username);
      if (found.pass) setNativeValue(found.pass, row.login.password);
      // «Giriş ▸»: also press the sign-in button (two-step pages continue to the password page).
      if (submit) submitLogin(found.pass, found.user);
      if (!found.pass) state.pending = { host: location.hostname, username: row.login.username, password: row.login.password, until: Date.now() + 120000 };
    } else if (row.type === "identity") {
      fillIdentity(row.identity, state.popLang, scope);
    } else if (row.type === "card") {
      fillCard(row.card, scope);
    }
    closePopover();
  }

  function syncPendingPassword() {
    const pending = state.pending;
    if (!pending || pending.host !== location.hostname || Date.now() > pending.until) return;
    const found = loginFields();
    if (found.user && pending.username && !found.user.value) setNativeValue(found.user, pending.username);
    if (found.pass && pending.password) {
      setNativeValue(found.pass, pending.password);
      state.pending = null;
    }
  }

  function scan() {
    if (!document.documentElement) return;
    ensureLayer();
    const profiles = state.profiles || { locked: true, logins: [], identities: [], cards: [] };
    const unlocked = Boolean(!profiles.locked || profiles.desktopUnlocked);
    const seen = new Set();
    for (const el of formFields(document)) {
      const kind = classify(el);
      if (!fillableKind(kind) && kind !== "text") continue;
      if (kind === "text" && (!unlocked || !(profiles.logins || []).length)) continue;
      seen.add(el);
      let row = state.icons.get(el);
      if (!row) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = unlocked ? "icon unlocked" : "icon locked";
        button.title = unlocked ? "169 Password Manager" : "169 Password Manager (Kilitli — açmak için tıkla)";
        button.innerHTML = iconSvg(unlocked);
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const cur = state.profiles || { locked: true };
          if (cur.locked && !cur.desktopUnlocked) {
            void handleLockedIconClick(el);
          } else if (classify(el) === "totp") {
            void renderTotpPopover(el);
          } else {
            renderPopover(el);
          }
        });
        layer().appendChild(button);
        row = { button, unlocked };
        state.icons.set(el, row);
      } else if (row.unlocked !== unlocked) {
        row.unlocked = unlocked;
        row.button.className = unlocked ? "icon unlocked" : "icon locked";
        row.button.title = unlocked ? "169 Password Manager" : "169 Password Manager (Kilitli — açmak için tıkla)";
        row.button.innerHTML = iconSvg(unlocked);
      }
      placeIcon(el, row.button);
    }
    for (const el of [...state.icons.keys()]) {
      if (!seen.has(el) || !el.isConnected) removeIcon(el);
    }
    if (state.layer) state.layer.dataset.iconCount = String(state.icons.size);
    if (state.active && state.pop) {
      if (!state.active.isConnected) closePopover();
      else {
        const icon = state.icons.get(state.active);
        if (icon) placeIcon(state.active, icon.button);
        placePopover(state.active, state.pop);
      }
    }
    syncPendingPassword();
  }

  function scheduleScan() {
    window.clearTimeout(state.scanTimer);
    state.scanTimer = window.setTimeout(() => {
      void loadProfiles(false).then(scan);
    }, 60);
  }

  async function renderTotpPopover(el) {
    ensureLayer();
    closePopover();
    state.active = el;
    const pop = document.createElement("div");
    pop.className = "pop";
    pop.setAttribute("role", "dialog");
    const res = await chrome.runtime.sendMessage({ type: "bridgeTotp", origin: location.origin }).catch(() => null);
    const codes = (res && res.codes) || [];
    if (!codes.length) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.textContent = "Bu site için kayıtlı 2FA kodu yok";
      pop.appendChild(empty);
    } else {
      for (const item of codes) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "row";
        const title = document.createElement("strong");
        title.textContent = `${item.code}  (${item.remain}s)`;
        const sub = document.createElement("small");
        sub.textContent = item.name + (item.user ? ` · ${item.user}` : "");
        button.appendChild(title);
        button.appendChild(sub);
        button.addEventListener("mousedown", (e) => e.preventDefault());
        button.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          fillOtpCode(el, item.code);
          closePopover();
        });
        pop.appendChild(button);
      }
    }
    placePopover(el, pop);
    layer().appendChild(pop);
    state.pop = pop;
  }

  function fillOtpCode(el, code) {
    const clean = String(code || "").replace(/\D/g, "");
    if (!clean) return;
    if (el.maxLength === 1 && el.form) {
      const boxes = [...el.form.querySelectorAll("input")].filter((i) => i.maxLength === 1 && !i.disabled);
      const start = boxes.indexOf(el);
      if (start >= 0 && boxes.length - start >= clean.length) {
        for (let i = 0; i < clean.length; i++) setNativeValue(boxes[start + i], clean[i]);
        return;
      }
    }
    setNativeValue(el, clean);
  }

  // v1.2.19: Sticky-style save / update panel. New login → Kaydet · Bu sitede asla · Şimdi değil.
  // Changed password → old and new password side by side (hidden, eye to show) → Güncelle · İptal.
  const NEVER_KEY = "pm169NeverSave";
  let activeBanner = null;

  async function neverHosts() {
    try {
      const got = await chrome.storage.local.get(NEVER_KEY);
      return Array.isArray(got[NEVER_KEY]) ? got[NEVER_KEY] : [];
    } catch {
      return [];
    }
  }

  async function addNeverHost(host) {
    const list = await neverHosts();
    if (!list.includes(host)) list.push(host);
    try { await chrome.storage.local.set({ [NEVER_KEY]: list.slice(-500) }); } catch { /* ignore */ }
  }

  function showSaveBanner({ isUpdate, username, password, oldPassword, vaults, suggest }) {
    if (activeBanner) activeBanner.remove();
    const L = (navigator.language || "tr").slice(0, 2) === "en" ? "en" : "tr";
    const host = document.createElement("div");
    host.setAttribute("data-pm169", "save");
    host.style.cssText = `all:initial;position:fixed;top:16px;right:16px;z-index:${Z};`;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
      .card { width: 350px; background: #111419; color: #e6edf3; border: 1px solid rgba(16,185,129,.4); border-radius: 14px;
        padding: 14px 16px; box-shadow: 0 16px 40px rgba(0,0,0,.55); font: 13px/1.45 "Segoe UI", system-ui, sans-serif; }
      .top { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
      .top svg { width: 18px; height: 18px; flex: none; }
      .top b { color: #f8fafc; font-size: 13.5px; }
      .x { margin-left: auto; border: 0; background: transparent; color: #94a3b8; font-size: 18px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 6px; }
      .x:hover { color: #fff; background: #1b232a; }
      .sub { color: #94a3b8; font-size: 12px; margin-bottom: 10px; word-break: break-all; }
      .pw { display: grid; grid-template-columns: 70px 1fr auto; align-items: center; gap: 6px; margin: 4px 0; }
      .pw span { color: #94a3b8; font-size: 12px; }
      .pw code { background: #0b0e12; border: 1px solid #222a31; border-radius: 7px; padding: 5px 8px; font: 12.5px/1.3 Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .pw.new code { border-color: rgba(16,185,129,.45); }
      .eye { border: 1px solid #2a333b; background: transparent; color: #cbd5e1; border-radius: 7px; padding: 4px 7px; cursor: pointer; font: 12px/1 "Segoe UI", sans-serif; }
      .acts { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; flex-wrap: wrap; }
      .acts button { border-radius: 8px; padding: 6px 12px; font: 12.5px/1.2 "Segoe UI", sans-serif; cursor: pointer; }
      .ghost { background: transparent; border: 1px solid rgba(148,163,184,.28); color: #cbd5e1; }
      .ghost:hover { color: #fff; border-color: #64748b; }
      .link { background: transparent; border: 0; color: #94a3b8; margin-right: auto; padding-left: 0 !important; }
      .link:hover { color: #fbbf24; }
      .ok { background: #10b981; border: 0; color: #052e16; font-weight: 700; }
      .ok:disabled { opacity: .6; cursor: default; }
      .vault { display: grid; grid-template-columns: 70px 1fr; align-items: center; gap: 6px; margin: 8px 0 2px; }
      .vault span { color: #94a3b8; font-size: 12px; }
      .vault select { background: #0b0e12; color: #e6edf3; border: 1px solid #2a333b; border-radius: 7px; padding: 5px 8px; font: 12.5px/1.3 "Segoe UI", system-ui, sans-serif; min-width: 0; }
      .vault select:focus { outline: 2px solid rgba(16,185,129,.55); outline-offset: 1px; }
    </style><div class="card" role="dialog"></div>`;
    const card = shadow.querySelector(".card");
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const close = () => { host.remove(); if (activeBanner === host) activeBanner = null; };

    const top = mk("div", "top");
    top.innerHTML = iconSvg(true);
    const title = mk("b", "", isUpdate ? (L === "en" ? "Password changed — update it?" : "Şifre değişti — güncelleyeyim mi?") : (L === "en" ? "Save this login to 169 Password Manager?" : "Bu girişi 169 Password Manager'a kaydedeyim mi?"));
    const x = mk("button", "x", "×");
    x.title = L === "en" ? "Close" : "Kapat";
    x.addEventListener("click", close);
    top.append(title, x);
    card.appendChild(top);
    card.appendChild(mk("div", "sub", (location.hostname || "").replace(/^www\./, "") + (username ? ` · ${username}` : "")));

    const pwRow = (label, value, cls) => {
      const row = mk("div", "pw " + (cls || ""));
      const code = mk("code", "", "•".repeat(Math.min(12, Math.max(6, String(value || "").length))));
      const eye = mk("button", "eye", L === "en" ? "Show" : "Göster");
      let open = false;
      eye.addEventListener("click", () => {
        open = !open;
        code.textContent = open ? String(value || "") : "•".repeat(Math.min(12, Math.max(6, String(value || "").length)));
        eye.textContent = open ? (L === "en" ? "Hide" : "Gizle") : (L === "en" ? "Show" : "Göster");
      });
      row.append(mk("span", "", label), code, eye);
      return row;
    };
    if (isUpdate && oldPassword) card.appendChild(pwRow(L === "en" ? "Old" : "Eski", oldPassword, "old"));
    card.appendChild(pwRow(L === "en" ? (isUpdate ? "New" : "Password") : (isUpdate ? "Yeni" : "Şifre"), password, "new"));
    // v1.2.58: a new login goes to the vault that already keeps this site (picked for you); another one can be chosen.
    let vaultPick = null;
    let vaultChosen = false; // an untouched list is only a hint: the app itself decides (a locked office vault must still be asked for)
    const choices = !isUpdate && Array.isArray(vaults) ? vaults.filter((v) => v && v.id) : [];
    if (choices.length > 1) {
      const row = mk("div", "vault");
      vaultPick = document.createElement("select");
      vaultPick.setAttribute("aria-label", L === "en" ? "Save into" : "Kaydedilecek kasa");
      for (const v of choices) {
        const opt = document.createElement("option");
        opt.value = v.id;
        opt.textContent = v.label + (v.locked ? (L === "en" ? " (locked)" : " (kilitli)") : "");
        if (v.id === suggest) opt.selected = true;
        vaultPick.appendChild(opt);
      }
      vaultPick.addEventListener("change", () => { vaultChosen = true; });
      row.append(mk("span", "", L === "en" ? "Vault" : "Kasa"), vaultPick);
      card.appendChild(row);
    }

    const acts = mk("div", "acts");
    if (!isUpdate) {
      const never = mk("button", "link", L === "en" ? "Never for this site" : "Bu sitede asla");
      never.addEventListener("click", () => { void addNeverHost(location.hostname); close(); });
      acts.appendChild(never);
    }
    const cancel = mk("button", "ghost", isUpdate ? (L === "en" ? "Cancel" : "İptal") : (L === "en" ? "Not now" : "Şimdi değil"));
    cancel.addEventListener("click", close);
    const ok = mk("button", "ok", isUpdate ? (L === "en" ? "Update" : "Güncelle") : (L === "en" ? "Save" : "Kaydet"));
    ok.addEventListener("click", () => {
      ok.disabled = true;
      ok.textContent = L === "en" ? "Saving…" : "Kaydediliyor…";
      chrome.runtime.sendMessage({
        type: "bridgeSaveCred",
        origin: location.origin,
        url: location.href,
        title: document.title || location.hostname,
        username,
        password,
        account: vaultPick && vaultChosen ? vaultPick.value : "",
      }).then((res) => {
        if (res && res.ok === false) throw new Error(res.error || "failed");
        const waits = vaultPick && vaultChosen && choices.some((v) => v.id === vaultPick.value && v.locked);
        title.textContent = waits
          ? (L === "en" ? "Open that vault in 169 — it is saved there as soon as it opens." : "O kasayı 169'da aç — açılınca oraya kaydedilir.")
          : isUpdate ? (L === "en" ? "Password updated ✓" : "Şifre güncellendi ✓") : (L === "en" ? "Login saved ✓" : "Giriş kaydedildi ✓");
        acts.remove();
        window.setTimeout(close, 1400);
      }).catch(() => {
        title.textContent = L === "en" ? "Could not save — is 169 Password Manager open and unlocked?" : "Kaydedilemedi — 169 Password Manager açık ve kilidi açık mı?";
        ok.disabled = false;
        ok.textContent = L === "en" ? "Try again" : "Tekrar dene";
      });
    });
    acts.append(cancel, ok);
    card.appendChild(acts);
    (document.documentElement || document.body).appendChild(host);
    activeBanner = host;
    window.setTimeout(() => { if (activeBanner === host && !ok.disabled) close(); }, 45000);
  }

  function promptSaveIfChanged(username, password, oldPassword) {
    if (!password) return;
    void neverHosts().then((list) => {
      if (list.includes(location.hostname)) return;
      chrome.runtime.sendMessage({ type: "bridgeEntries", origin: location.origin }).then((res) => {
        if (!res || !res.unlocked) return;
        const entries = res.entries || [];
        // No user name on the page (change-password forms): the old password tells which record it is; never guess between several.
        if (!username && entries.some((e) => e.pass === password)) return;
        const matching = username
          ? entries.find((e) => (e.user || "").toLowerCase() === username.toLowerCase())
          : entries.find((e) => oldPassword && e.pass === oldPassword) || (entries.length === 1 ? entries[0] : null);
        if (!matching && !username && entries.length) return;
        if (matching) {
          if (matching.pass !== password) showSaveBanner({ isUpdate: true, username: username || matching.user, password, oldPassword: matching.pass });
        } else {
          showSaveBanner({ isUpdate: false, username, password, oldPassword: "", vaults: res.vaults, suggest: res.suggest });
        }
      }).catch(() => undefined);
    });
  }

  // Change-password pages show old, new and repeat boxes: take the new one, never the old one.
  function submittedPassword(scope) {
    const boxes = [...scope.querySelectorAll('input[type="password"]')].filter((el) => visible(el) && el.value);
    if (boxes.length < 2) return boxes[0] || null;
    const fresh = boxes.find((el) => (el.autocomplete || "").toLowerCase() === "new-password" && !/current|\bold\b|mevcut|eski/i.test(labelText(el)))
      || boxes.find((el) => /\bnew\b|new.?pass|yeni/i.test(labelText(el)));
    if (fresh) return fresh;
    const repeated = boxes.find((el, i) => boxes.some((other, j) => j > i && other.value === el.value));
    if (repeated) return repeated;
    const old = (el) => (el.autocomplete || "").toLowerCase() === "current-password" || /current|old|mevcut|eski/i.test(labelText(el));
    return boxes.find((el) => !old(el)) || boxes[0];
  }

  let lastCapture = "";
  function captureFrom(form) {
    const found = loginFields();
    const scope = form || found.form || document;
    const userEl = found.user || scope.querySelector('input[type="email"], input[autocomplete="username"]');
    const passEl = submittedPassword(scope) || found.pass || scope.querySelector('input[type="password"]');
    const username = userEl ? userEl.value : "";
    const password = passEl ? passEl.value : "";
    if (!username && !password) return;
    const key = username + "\n" + password;
    if (key === lastCapture) return;
    lastCapture = key;
    window.setTimeout(() => { if (lastCapture === key) lastCapture = ""; }, 5000);
    const first = [...scope.querySelectorAll('input[type="password"]')].find((el) => el !== passEl && el.value && el.value !== password);
    const oldPassword = first ? first.value : "";
    chrome.runtime.sendMessage({ type: "capture", username, password, oldPassword }).catch(() => undefined);
    promptSaveIfChanged(username, password, oldPassword);
  }

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (form && form.querySelector && form.querySelector('input[type="password"], input[type="email"]')) captureFrom(form);
  }, true);

  // Many sites sign in without a real form submit: Enter in the password box, or a sign-in button next to it.
  document.addEventListener("keydown", (event) => {
    const el = event.target;
    if (event.key === "Enter" && el instanceof HTMLInputElement && el.type === "password" && el.value && !el.form) captureFrom(null);
  }, true);
  document.addEventListener("click", (event) => {
    const hit = event.target instanceof Element ? event.target.closest('button, input[type="submit"], input[type="button"], [role="button"]') : null;
    if (!hit || hit.closest("#" + HOST_ID)) return;
    const found = loginFields();
    if (!found.pass || !found.pass.value || found.pass.form) return;
    const text = (hit.textContent || hit.value || hit.getAttribute("aria-label") || "").trim();
    if (/log.?in|sign.?in|continue|submit|save|change|update|giri[sş]|oturum|devam|kaydet|de[gğ]i[sş]tir|g[uü]ncelle/i.test(text)) captureFrom(null);
  }, true);

  // The page often moves on right after sign-in and takes the question with it: ask again on the next page.
  function resumePrompt() {
    if (window.top !== window) return;
    chrome.runtime.sendMessage({ type: "takeSubmitted" }).then((res) => {
      if (!res || !res.ok || !res.password) return;
      window.setTimeout(() => {
        // Still a password box here: the sign-in most likely failed, so do not offer a wrong password.
        if (activeBanner || loginFields().pass) return;
        promptSaveIfChanged(res.username, res.password, res.oldPassword);
      }, 1200);
    }).catch(() => undefined);
  }

  function openFor(el) {
    if (!(el instanceof HTMLElement)) return;
    if (!classify(el)) return;
    void loadProfiles(true).then(() => {
      scan();
      const cur = state.profiles || { locked: true };
      if (state.icons.has(el) && (!cur.locked || cur.desktopUnlocked)) renderPopover(el);
    });
  }

  document.addEventListener("focusin", (event) => openFor(event.target), true);
  document.addEventListener("click", (event) => {
    const el = event.target;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) openFor(el);
  }, true);

  document.addEventListener("mousedown", (event) => {
    const path = event.composedPath ? event.composedPath() : [];
    if (state.layer && path.includes(state.layer)) return;
    if (state.active && (event.target === state.active || (event.target instanceof Node && state.active.contains(event.target)))) return;
    closePopover();
  }, true);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closePopover();
  }, true);

  window.addEventListener("scroll", () => scan(), true);
  window.addEventListener("resize", () => scan());

  const observer = new MutationObserver(() => scheduleScan());
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden", "type", "disabled"] });

  function syncAppPrefs() {
    try {
      const lock = localStorage.getItem("pm169-lock-prefs");
      if (lock) chrome.runtime.sendMessage({ type: "setLockPrefs", prefs: JSON.parse(lock) });
      const fill = localStorage.getItem("pm169-fill-prefs");
      if (fill) chrome.runtime.sendMessage({ type: "setFillPrefs", prefs: JSON.parse(fill) });
    } catch {
      /* the page is not the vault app */
    }
  }
  if (/password-manager\.apps\.grok\.bot$|localhost$|127\.0\.0\.1$/.test(location.hostname)) {
    syncAppPrefs();
    window.addEventListener("storage", syncAppPrefs);
  }

  // v1.2.58: Ekip Merkezi shows whether 169 is installed and open in this browser. Only its own two addresses get an
  // answer, and only «installed, version, open or not»: never a record, an account or an e-mail.
  const EKIP_APP = window === window.top && ["https://your-team-firebase-project.web.app", "https://your-team-firebase-project.firebaseapp.com"].includes(location.origin);
  async function tellEkip() {
    if (!EKIP_APP) return;
    const res = await chrome.runtime.sendMessage({ type: "ekipHello" }).catch(() => null);
    window.postMessage({ source: "169-password-manager", type: "PM169_STATUS", version: chrome.runtime.getManifest().version, open: Boolean(res && res.open) }, location.origin);
  }
  if (EKIP_APP) {
    window.addEventListener("message", (event) => {
      if (event.source !== window || event.origin !== location.origin) return;
      if (event.data && event.data.source === "ekip-merkezi-app" && event.data.type === "PM169_HELLO") void tellEkip();
    });
    void tellEkip();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;
    if (message.type === "probe") {
      sendResponse(probe());
      return;
    }
    if (message.type === "fill") {
      sendResponse(fillLogin(message));
      scheduleScan();
      return;
    }
    if (message.type === "vaultStateChanged") {
      void tellEkip();
      void loadProfiles(true).then(scan);
      sendResponse({ ok: true });
    }
  });

  void loadProfiles(true).then(scan);
  resumePrompt();
})();
