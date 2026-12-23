const crypto = require("node:crypto");

const ALLOWED_BRIDGE_HOSTS = new Set(["127.0.0.1:16945", "localhost:16945"]);
const PAIRING_TTL_MS = 5 * 60 * 1000;
const PAIRING_MAX_ATTEMPTS = 5;
const MESSAGE_MAX_SKEW_MS = 30 * 1000;

function isValidBridgeHost(hostHeader) {
  const normalized = String(hostHeader || "").trim().toLowerCase();
  return ALLOWED_BRIDGE_HOSTS.has(normalized);
}

function isAllowedBridgeOrigin(origin) {
  if (!origin) return true;
  return (
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("moz-extension://") ||
    origin.startsWith("safari-web-extension://") ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:")
  );
}

function generateSixDigitCode() {
  const n = crypto.randomInt(0, 1000000);
  return String(n).padStart(6, "0");
}

function derivePairingWrapKey(code, clientNonce, serverNonce) {
  return crypto
    .createHmac("sha256", Buffer.from(`pm169-pair-wrap:v2:${code}`, "utf8"))
    .update(`${clientNonce}|${serverNonce}`, "utf8")
    .digest();
}

function deriveMessageKeys(sessionKeyBuf) {
  const encKey = crypto.createHmac("sha256", sessionKeyBuf).update("pm169-bridge-enc:v2").digest();
  const macKey = crypto.createHmac("sha256", sessionKeyBuf).update("pm169-bridge-mac:v2").digest();
  return { encKey, macKey };
}

function timingSafeStrEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (!ba.length || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function encryptBridgeMessage(sessionKeyBuf, payload, { sessionId, direction, ts = Date.now(), nonce } = {}) {
  const { encKey, macKey } = deriveMessageKeys(sessionKeyBuf);
  const msgNonce = nonce || crypto.randomBytes(16).toString("base64url");
  const iv = crypto.randomBytes(12);
  const aadStr = `pm169-bridge:v2:${sessionId}:${direction}:${ts}:${msgNonce}`;
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  cipher.setAAD(Buffer.from(aadStr, "utf8"));
  const plain = Buffer.from(JSON.stringify(payload), "utf8");
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const ivB64 = iv.toString("base64");
  const ctB64 = ct.toString("base64");
  const tagB64 = tag.toString("base64");
  const macInput = `${sessionId}|${direction}|${ts}|${msgNonce}|${ivB64}|${ctB64}|${tagB64}`;
  const hmac = crypto.createHmac("sha256", macKey).update(macInput, "utf8").digest("base64");
  return {
    v: 2,
    sessionId,
    direction,
    ts,
    nonce: msgNonce,
    iv: ivB64,
    ct: ctB64,
    tag: tagB64,
    hmac,
  };
}

function decryptBridgeMessage(sessionKeyBuf, envelope, { expectedSessionId, expectedDirection, nonceStore, now = Date.now(), maxSkewMs = MESSAGE_MAX_SKEW_MS } = {}) {
  if (!envelope || typeof envelope !== "object" || envelope.v !== 2) {
    throw new Error("invalid_envelope");
  }
  const { sessionId, direction, ts, nonce, iv, ct, tag, hmac } = envelope;
  if (expectedSessionId && sessionId !== expectedSessionId) {
    throw new Error("session_mismatch");
  }
  if (expectedDirection && direction !== expectedDirection) {
    throw new Error("direction_mismatch");
  }
  if (typeof ts !== "number" || !Number.isFinite(ts) || Math.abs(now - ts) > maxSkewMs) {
    throw new Error("timestamp_out_of_window");
  }
  if (typeof nonce !== "string" || nonce.length < 12 || nonce.length > 128) {
    throw new Error("invalid_nonce");
  }
  if (nonceStore) {
    // Prune expired nonces
    for (const [k, exp] of nonceStore.entries()) {
      if (exp < now) nonceStore.delete(k);
    }
    const replayKey = `${sessionId}:${direction}:${nonce}`;
    if (nonceStore.has(replayKey)) {
      throw new Error("replay_detected");
    }
    nonceStore.set(replayKey, now + maxSkewMs * 2);
  }
  const { encKey, macKey } = deriveMessageKeys(sessionKeyBuf);
  const macInput = `${sessionId}|${direction}|${ts}|${nonce}|${iv}|${ct}|${tag}`;
  const expectedHmac = crypto.createHmac("sha256", macKey).update(macInput, "utf8").digest("base64");
  if (!timingSafeStrEqual(hmac, expectedHmac)) {
    throw new Error("hmac_mismatch");
  }
  const aadStr = `pm169-bridge:v2:${sessionId}:${direction}:${ts}:${nonce}`;
  const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, Buffer.from(iv, "base64"));
  decipher.setAAD(Buffer.from(aadStr, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]);
  return JSON.parse(plain.toString("utf8"));
}

function createBridgePairingManager() {
  let pending = null;
  const sessions = new Map();
  const nonceStore = new Map();

  function startPairing(now = Date.now()) {
    const code = generateSixDigitCode();
    pending = {
      code,
      createdAt: now,
      expiresAt: now + PAIRING_TTL_MS,
      attempts: 0,
    };
    return {
      code,
      expiresAt: pending.expiresAt,
      ttlMs: PAIRING_TTL_MS,
    };
  }

  function getPairingStatus(now = Date.now()) {
    if (pending && pending.expiresAt <= now) pending = null;
    return {
      activeCode: pending ? pending.code : null,
      expiresAt: pending ? pending.expiresAt : null,
      pairedCount: sessions.size,
      sessions: Array.from(sessions.values()).map((s) => ({
        sessionId: s.sessionId,
        clientLabel: s.clientLabel,
        pairedAt: s.pairedAt,
      })),
    };
  }

  function finishPairing({ code, clientNonce, clientLabel = "Browser Extension" }, now = Date.now()) {
    if (!pending || pending.expiresAt <= now) {
      pending = null;
      return { ok: false, status: 401, error: "no_active_pairing" };
    }
    if (!clientNonce || typeof clientNonce !== "string" || clientNonce.length < 16) {
      return { ok: false, status: 400, error: "invalid_client_nonce" };
    }
    if (!timingSafeStrEqual(String(code || "").trim(), pending.code)) {
      pending.attempts += 1;
      if (pending.attempts >= PAIRING_MAX_ATTEMPTS) {
        pending = null;
        return { ok: false, status: 429, error: "pairing_locked" };
      }
      return { ok: false, status: 401, error: "invalid_pairing_code" };
    }

    const activeCode = pending.code;
    pending = null; // single-use

    const sessionId = crypto.randomBytes(16).toString("hex");
    const sessionKey = crypto.randomBytes(32);
    const serverNonce = crypto.randomBytes(16).toString("base64url");
    const wrapKey = derivePairingWrapKey(activeCode, clientNonce, serverNonce);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", wrapKey, iv);
    cipher.setAAD(Buffer.from(`pm169-pair:v2:${sessionId}:${clientNonce}:${serverNonce}`, "utf8"));
    const wrappedKey = Buffer.concat([cipher.update(sessionKey), cipher.final()]);
    const tag = cipher.getAuthTag();

    sessions.set(sessionId, {
      sessionId,
      sessionKey,
      clientLabel: String(clientLabel || "Browser Extension").slice(0, 80),
      pairedAt: new Date(now).toISOString(),
    });

    return {
      ok: true,
      status: 200,
      sessionId,
      serverNonce,
      wrappedSessionKey: {
        iv: iv.toString("base64"),
        ct: wrappedKey.toString("base64"),
        tag: tag.toString("base64"),
      },
    };
  }

  function unwrapClientSessionKey({ code, clientNonce, serverNonce, sessionId, wrappedSessionKey }) {
    const wrapKey = derivePairingWrapKey(code, clientNonce, serverNonce);
    const decipher = crypto.createDecipheriv("aes-256-gcm", wrapKey, Buffer.from(wrappedSessionKey.iv, "base64"));
    decipher.setAAD(Buffer.from(`pm169-pair:v2:${sessionId}:${clientNonce}:${serverNonce}`, "utf8"));
    decipher.setAuthTag(Buffer.from(wrappedSessionKey.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(wrappedSessionKey.ct, "base64")), decipher.final()]);
  }

  function getSession(sessionId) {
    return sessions.get(String(sessionId || "")) || null;
  }

  function revokeAllSessions() {
    sessions.clear();
    nonceStore.clear();
    pending = null;
    return true;
  }

  function decryptFromClient(envelope, now = Date.now()) {
    const sess = getSession(envelope && envelope.sessionId);
    if (!sess) throw new Error("unknown_session");
    const payload = decryptBridgeMessage(sess.sessionKey, envelope, {
      expectedSessionId: sess.sessionId,
      expectedDirection: "c2s",
      nonceStore,
      now,
    });
    return { session: sess, payload };
  }

  function encryptToClient(session, payload, now = Date.now()) {
    return encryptBridgeMessage(session.sessionKey, payload, {
      sessionId: session.sessionId,
      direction: "s2c",
      ts: now,
    });
  }

  return {
    startPairing,
    getPairingStatus,
    finishPairing,
    unwrapClientSessionKey,
    getSession,
    revokeAllSessions,
    decryptFromClient,
    encryptToClient,
  };
}

module.exports = {
  ALLOWED_BRIDGE_HOSTS,
  PAIRING_TTL_MS,
  PAIRING_MAX_ATTEMPTS,
  MESSAGE_MAX_SKEW_MS,
  isValidBridgeHost,
  isAllowedBridgeOrigin,
  generateSixDigitCode,
  encryptBridgeMessage,
  decryptBridgeMessage,
  createBridgePairingManager,
};
