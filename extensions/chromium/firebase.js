(function (root) {
  const API_KEY = "YOUR_FIREBASE_WEB_API_KEY";
  const PROJECT = "your-firebase-project";
  const tokens = new Map();

  function b64(bytes) {
    let raw = "";
    for (const b of bytes) raw += String.fromCharCode(b);
    return btoa(raw);
  }

  async function kdfSaltFor(email) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`169-pm-kdf-v1:${String(email || "").trim().toLowerCase()}`));
    return b64(new Uint8Array(digest));
  }

  function fail(status, code) {
    const error = new Error(code);
    error.code = code;
    error.status = status;
    throw error;
  }

  async function identity(path, body) {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/${path}?key=${API_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) fail(401, "invalid_credentials");
    return data;
  }

  function encode(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
    if (typeof value === "object") {
      const fields = {};
      for (const [key, item] of Object.entries(value)) fields[key] = encode(item);
      return { mapValue: { fields } };
    }
    return { stringValue: String(value) };
  }

  function decode(value) {
    if (!value || typeof value !== "object") return null;
    if ("stringValue" in value) return value.stringValue;
    if ("booleanValue" in value) return value.booleanValue;
    if ("integerValue" in value) return Number(value.integerValue);
    if ("doubleValue" in value) return value.doubleValue;
    if ("nullValue" in value) return null;
    if (value.arrayValue) return (value.arrayValue.values || []).map(decode);
    if (value.mapValue) {
      const out = {};
      for (const [key, item] of Object.entries(value.mapValue.fields || {})) out[key] = decode(item);
      return out;
    }
    return null;
  }

  function decodeDoc(doc) {
    const out = {};
    for (const [key, item] of Object.entries(doc.fields || {})) out[key] = decode(item);
    const id = String(doc.name || "").split("/").pop();
    return { id, data: out };
  }

  async function refresh(email) {
    const row = tokens.get(email);
    if (!row) fail(401, "invalid_credentials");
    if (row.expiresAt > Date.now() + 60000) return row.idToken;
    const response = await fetch(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(row.refreshToken)}`,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.id_token) fail(401, "invalid_credentials");
    tokens.set(email, { idToken: data.id_token, refreshToken: data.refresh_token || row.refreshToken, expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000 });
    return data.id_token;
  }

  async function fs(email, method, path, body) {
    const idToken = await refresh(email);
    const response = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
      method,
      headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 404) return null;
    if (!response.ok) fail(response.status, "request_failed");
    return data;
  }

  function fieldsOf(data) {
    const fields = {};
    for (const [key, value] of Object.entries(data)) fields[key] = encode(value);
    return { fields };
  }

  async function api(path, opts = {}) {
    const method = opts.method || (opts.body ? "POST" : "GET");
    const body = opts.body && typeof opts.body === "object" ? opts.body : {};
    const emailToken = String(opts.token || "").toLowerCase();

    if (path === "health") return { ok: true, service: "169 Password Manager" };
    if (path === "auth/prepare") {
      return { kdf: "pbkdf2-sha256", iterations: 600000, kdfSalt: await kdfSaltFor(body.email) };
    }
    if (path === "auth/login") {
      const email = String(body.email || "").trim().toLowerCase();
      const signed = await identity("accounts:signInWithPassword", {
        email,
        password: String(body.authVerifier || ""),
        returnSecureToken: true,
      });
      tokens.set(email, {
        idToken: signed.idToken,
        refreshToken: signed.refreshToken,
        expiresAt: Date.now() + Number(signed.expiresIn || 3600) * 1000,
      });
      const profile = await fs(email, "GET", `users/${encodeURIComponent(email)}`);
      if (!profile) fail(404, "not_found");
      const user = decodeDoc(profile).data;
      if (user.disabled) fail(403, "account_disabled");
      return { token: email, user: { ...user, id: email, email, isDemo: false, devUnlock: false } };
    }
    if (path === "vault/items" && method === "GET") {
      const listed = await fs(emailToken, "GET", `users/${encodeURIComponent(emailToken)}/items`);
      const items = ((listed && listed.documents) || []).map((doc) => {
        const row = decodeDoc(doc);
        return { id: row.id, ...row.data };
      });
      const profile = await fs(emailToken, "GET", `users/${encodeURIComponent(emailToken)}`);
      const accountKind = profile ? decodeDoc(profile).data.accountKind : "";
      if (accountKind === "office") {
        const office = await fs(emailToken, "GET", "officeVault");
        for (const doc of (office && office.documents) || []) {
          const row = decodeDoc(doc);
          items.push({ id: row.id, ...row.data, teamId: "office-vault" });
        }
      }
      return { items };
    }
    if (path === "vault/items" && method === "POST") {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const payload = {
        iv: body.iv,
        ct: body.ct,
        wraps: body.wraps,
        acl: body.acl || [],
        expiresOn: body.expiresOn || null,
        createdBy: emailToken,
        updatedBy: emailToken,
        revision: 1,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        teamId: null,
      };
      await fs(emailToken, "PATCH", `users/${encodeURIComponent(emailToken)}/items/${id}`, fieldsOf(payload));
      return { id };
    }
    if (path === "blobs/settings" && method === "GET") {
      const snap = await fs(emailToken, "GET", `users/${encodeURIComponent(emailToken)}/blobs/settings`);
      if (!snap) return { blob: null };
      const data = decodeDoc(snap).data;
      return { blob: { iv: data.iv, ct: data.ct } };
    }
    if (path === "session/lock") return { ok: true };
    fail(404, "not_found");
  }

  root.PM169Firebase = { api, kdfSaltFor };
})(globalThis);
