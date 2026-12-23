(function (root) {
  const ITERATIONS = 600000;

  function b64(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    let raw = "";
    for (const b of bytes) raw += String.fromCharCode(b);
    return btoa(raw);
  }

  function b64d(value) {
    const raw = atob(value);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  async function deriveKeys(password, saltB64) {
    const enc = new TextEncoder();
    const salt = b64d(saltB64);
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const contexts = ["16:9-auth-v1", "16:9-vault-v1"];
    const [auth, vault] = await Promise.all(
      contexts.map(async (label) => {
        const info = enc.encode(label);
        const mixed = new Uint8Array(salt.length + info.length);
        mixed.set(salt, 0);
        mixed.set(info, salt.length);
        const bits = await crypto.subtle.deriveBits(
          { name: "PBKDF2", hash: "SHA-256", salt: mixed, iterations: ITERATIONS },
          baseKey,
          256,
        );
        return b64(bits);
      }),
    );
    return { auth, vault };
  }

  async function aesFromRaw(rawB64) {
    return crypto.subtle.importKey("raw", b64d(rawB64), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }

  async function decryptJson(key, box) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv) }, key, b64d(box.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  async function unwrapPrivate(box, vaultRaw) {
    const key = await aesFromRaw(vaultRaw);
    const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv) }, key, b64d(box.ct));
    const privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["unwrapKey"]);
    new Uint8Array(pkcs8).fill(0);
    return privateKey;
  }

  async function importPublic(spki) {
    return crypto.subtle.importKey("spki", b64d(spki), { name: "RSA-OAEP", hash: "SHA-256" }, true, ["wrapKey"]);
  }

  function primaryLogin(data) {
    return (data.logins && data.logins[0]) || null;
  }

  function ekipPayload(data) {
    const login = primaryLogin(data);
    return {
      name: data.name,
      url: data.url || "",
      user: (login && login.user) || (data.fields && data.fields.user) || "",
      pass: (login && login.pass) || (data.fields && data.fields.pass) || "",
      note: data.note || data.body || "",
      totp: (login && login.totp) || (data.fields && data.fields.totp) || "",
      extra: data,
    };
  }

  async function sealItem(data, recipients) {
    const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, new TextEncoder().encode(JSON.stringify(ekipPayload(data))));
    const wraps = {};
    for (const recipient of recipients) {
      const pub = await importPublic(recipient.publicKey);
      wraps[recipient.email] = b64(await crypto.subtle.wrapKey("raw", aes, pub, { name: "RSA-OAEP" }));
    }
    return { iv: b64(iv), ct: b64(ct), wraps };
  }

  async function openItem(iv, ct, wraps, email, privateKey) {
    const wrapped = wraps[email];
    if (!wrapped) throw new Error("no_wrap");
    const aes = await crypto.subtle.unwrapKey(
      "raw",
      b64d(wrapped),
      privateKey,
      { name: "RSA-OAEP" },
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(iv) }, aes, b64d(ct));
    const parsed = JSON.parse(new TextDecoder().decode(plain));
    const extra = parsed.extra && typeof parsed.extra === "object" ? parsed.extra : parsed;
    const logins = Array.isArray(extra.logins) && extra.logins.length
      ? extra.logins.map((login, index) => ({
          id: String(login.id || `login-${index}`),
          description: String(login.description || ""),
          user: String(login.user || ""),
          pass: String(login.pass || ""),
          totp: String(login.totp || ""),
        }))
      : [{
          id: "login-0",
          description: "",
          user: String(parsed.user || extra.user || (extra.fields && extra.fields.user) || ""),
          pass: String(parsed.pass || extra.pass || (extra.fields && extra.fields.pass) || ""),
          totp: String(parsed.totp || extra.totp || (extra.fields && extra.fields.totp) || ""),
        }];
    return {
      name: String(extra.name || parsed.name || ""),
      kind: String(extra.kind || "web"),
      url: String(extra.url || parsed.url || ""),
      tieWeb: String(extra.tieWeb || "domain"),
      logins,
    };
  }

  function base32Decode(input) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const clean = String(input || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
    let bits = 0;
    let value = 0;
    const out = [];
    for (const char of clean) {
      const idx = alphabet.indexOf(char);
      if (idx < 0) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return new Uint8Array(out);
  }

  async function totpCode(secret, now = Date.now()) {
    const trimmed = String(secret || "").trim();
    if (!trimmed) return null;
    let base = trimmed;
    let period = 30;
    let digits = 6;
    if (trimmed.toLowerCase().startsWith("otpauth://")) {
      const url = new URL(trimmed);
      base = url.searchParams.get("secret") || "";
      period = Number(url.searchParams.get("period") || 30) || 30;
      digits = Number(url.searchParams.get("digits") || 6) || 6;
    }
    const keyBytes = base32Decode(base);
    if (!keyBytes.length) return null;
    const counter = Math.floor(now / 1000 / period);
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, Math.floor(counter / 2 ** 32), false);
    view.setUint32(4, counter >>> 0, false);
    const hmacKey = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, buf));
    const offset = sig[sig.length - 1] & 0xf;
    const bin = ((sig[offset] & 0x7f) << 24) | (sig[offset + 1] << 16) | (sig[offset + 2] << 8) | sig[offset + 3];
    const code = (bin % 10 ** digits).toString().padStart(digits, "0");
    const remain = period - (Math.floor(now / 1000) % period);
    return { code, remain, period };
  }

  function safeHttpUrl(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function urlMatches(item, pageUrl) {
    const link = safeHttpUrl(item.url);
    const page = safeHttpUrl(pageUrl);
    if (!link || !page) return false;
    const rule = item.tieWeb || "domain";
    if (rule === "exact") return page.origin === link.origin && page.pathname === link.pathname && page.search === link.search;
    if (rule === "path") {
      const base = link.pathname.replace(/\/$/, "") || "/";
      return page.origin === link.origin && (page.pathname === base || page.pathname.startsWith(base === "/" ? "/" : `${base}/`) || page.pathname.startsWith(base));
    }
    // v1.2.46: «domain» = the same host (www. ignored); «site» = the same registrable site as on the phones
    // (siteMatch.js, Public Suffix List): accounts.google.com ~ google.com, but alice.github.io ≠ bob.github.io.
    const a = page.hostname.toLowerCase().replace(/^www\./, "");
    const b = link.hostname.toLowerCase().replace(/^www\./, "");
    if (rule === "domain") return a === b;
    const site = root.PM169Site;
    return a === b || Boolean(site && site.sameSite(a, b));
  }

  function normalizeServerUrl(value) {
    const trimmed = String(value || "").trim().replace(/\/$/, "");
    if (!trimmed) throw new Error("invalid_server");
    const url = new URL(trimmed);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol === "https:") return url.origin;
    if (local && url.protocol === "http:") return url.origin;
    throw new Error("invalid_server");
  }

  function uid() {
    return crypto.randomUUID();
  }

  function emptyLogin(user, pass) {
    const stamp = new Date().toISOString();
    return {
      id: uid(),
      description: "",
      user: user || "",
      pass: pass || "",
      totp: "",
      autoLogin: true,
      neverExpires: true,
      expiresOn: null,
      passwordChangedAt: stamp,
      history: [],
      linkedGroupId: null,
    };
  }

  function capturedEntry(pageUrl, username, password) {
    const stamp = new Date().toISOString();
    let name = pageUrl;
    try {
      name = new URL(pageUrl).hostname;
    } catch {
      /* keep raw */
    }
    return {
      name,
      kind: "web",
      url: pageUrl,
      note: "",
      favorite: false,
      quickAccess: false,
      safe: false,
      includeEmergency: true,
      autoLogin: true,
      folderId: null,
      categoryId: null,
      createdAt: stamp,
      modifiedAt: stamp,
      logins: [emptyLogin(username, password)],
      tieWeb: "domain",
      defaultBrowser: "",
      formMap: { login: "", password: "", value: "", signIn: "", button: "" },
      passkey: { credentialId: "", rpId: "", userHandle: "", createdAt: "" },
      tieApp: "app",
      appBindings: { winExe: "", winTitle: "", macBundle: "", linuxBin: "", androidPackage: "", iosBundle: "", windowId: "" },
      linkedWebId: null,
      fields: {},
      template: "",
      body: "",
    };
  }

  root.PM169 = {
    ITERATIONS,
    deriveKeys,
    aesFromRaw,
    decryptJson,
    unwrapPrivate,
    sealItem,
    openItem,
    totpCode,
    urlMatches,
    normalizeServerUrl,
    capturedEntry,
  };
})(globalThis);
