// v1.2.59: 169 as a Windows passkey manager (Settings > Accounts > Passkeys > Advanced options).
//
// Windows → pm169-passkey.exe (COM server, holds no keys) → this named pipe → renderer (vault, keys, signing).
// Nothing on the pipe is trusted by itself:
//   1. every request must carry Windows' operation signature (key from WebAuthNPluginGetOperationSigningPublicKey),
//   2. a Windows Hello check is required and its signature (WebAuthNPluginGetUserVerificationPublicKey) is checked
//      here — unless the user unlocked the vault in 169 for this very request,
//   3. only then does the renderer create or use a passkey.
// Both public keys are read by running our own helper from the install folder, never taken from the pipe.
const { execFile } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const HELPER_NAME = "pm169-passkey.exe";
const OP_TIMEOUT_MS = 3 * 60 * 1000;
const NTE_USER_CANCELLED = "80090036";
const NTE_NOT_FOUND = "80090011";
const NTE_EXISTS = "8009000F";
const E_FAIL = "80004005";
const NTE_BAD_SIGNATURE = "80090006";

function helperPath(app) {
  const candidates = [];
  if (app && app.isPackaged) candidates.push(path.join(path.dirname(process.execPath), HELPER_NAME));
  const arch = process.arch === "arm64" ? "win-arm64" : "win-x64";
  candidates.push(path.join(__dirname, "dist-native", arch, HELPER_NAME));
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function pipeName() {
  const user = String(os.userInfo().username || "user").replace(/[^A-Za-z0-9]/g, "_");
  return `\\\\.\\pipe\\pm169-passkey-${user}`;
}

function runHelper(exe, args, input) {
  return new Promise((resolve) => {
    const child = execFile(exe, args, { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout) => {
      const line = String(stdout || "").trim().split(/\r?\n/).pop() || "";
      try { resolve(JSON.parse(line)); } catch { resolve({ ok: false, error: err ? String(err.message || err) : "bad_output" }); }
    });
    if (input != null && child.stdin) {
      child.stdin.end(input);
    }
  });
}

// ---------------------------------------------------------------- BCRYPT public key blobs → Node KeyObject
const ECC_P256_MAGICS = new Set([0x31534345 /* ECS1 ECDSA P-256 */, 0x314b4345 /* ECK1 ECDH P-256 */, 0x50444345 /* ECDP generic ECDSA */, 0x504b4345 /* ECKP generic ECDH */]);
const RSA_PUBLIC_MAGIC = 0x31415352; // RSA1

const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function keyFromBcryptBlob(blob) {
  if (!Buffer.isBuffer(blob) || blob.length < 8) throw new Error("key_blob_short");
  const magic = blob.readUInt32LE(0);
  if (ECC_P256_MAGICS.has(magic)) {
    const cb = blob.readUInt32LE(4);
    if (cb !== 32 || blob.length < 8 + 2 * cb) throw new Error("key_blob_ecc");
    const x = blob.subarray(8, 8 + cb);
    const y = blob.subarray(8 + cb, 8 + 2 * cb);
    return { type: "ec", key: crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(x), y: b64u(y) }, format: "jwk" }) };
  }
  if (magic === RSA_PUBLIC_MAGIC) {
    if (blob.length < 24) throw new Error("key_blob_rsa");
    const cbExp = blob.readUInt32LE(8);
    const cbMod = blob.readUInt32LE(12);
    const e = blob.subarray(24, 24 + cbExp);
    const n = blob.subarray(24 + cbExp, 24 + cbExp + cbMod);
    if (e.length !== cbExp || n.length !== cbMod) throw new Error("key_blob_rsa");
    return { type: "rsa", key: crypto.createPublicKey({ key: { kty: "RSA", n: b64u(n), e: b64u(e) }, format: "jwk" }) };
  }
  throw new Error("key_blob_magic");
}

/** NCryptVerifySignature(SHA-256(data)) equivalent: ECDSA r||s, or RSA-PSS (salt 32). */
function verifyWindowsSignature(blob, data, signature) {
  if (!blob || !data || !signature || !signature.length) return false;
  try {
    const { type, key } = keyFromBcryptBlob(blob);
    if (type === "ec") return crypto.verify("sha256", data, { key, dsaEncoding: signature.length === 64 ? "ieee-p1363" : "der" }, signature);
    return crypto.verify("sha256", data, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, signature);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- provider
function createPasskeyProvider({ app, getWindow, isUnlocked, showWindow, log = () => {} }) {
  let server = null;
  let exe = "";
  let opKey = null;
  let uvKey = null;
  let busy = false;
  let state = { supported: false, registered: false, enabled: false };
  let seq = 0;
  const pending = new Map(); // id -> { resolve }

  async function refreshKeys() {
    const op = await runHelper(exe, ["opkey"]);
    opKey = op && op.ok && op.key ? Buffer.from(op.key, "base64") : null;
    const uv = await runHelper(exe, ["uvkey"]);
    uvKey = uv && uv.ok && uv.key ? Buffer.from(uv.key, "base64") : null;
  }

  async function refreshState() {
    if (!exe) return state;
    const s = await runHelper(exe, ["state"]);
    state = { supported: Boolean(s && s.supported), registered: Boolean(s && s.registered), enabled: Boolean(s && s.enabled) };
    return state;
  }

  /** Renderer round trip: main → renderer «pm169:passkey-op», answer through «pm169:passkey-answer». */
  function askRenderer(step, payload) {
    const w = getWindow();
    if (!w || w.isDestroyed()) return Promise.resolve({ ok: false, hr: E_FAIL });
    const id = `${Date.now()}-${++seq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, hr: NTE_USER_CANCELLED }); }, OP_TIMEOUT_MS);
      pending.set(id, { resolve: (v) => { clearTimeout(timer); pending.delete(id); resolve(v || { ok: false, hr: E_FAIL }); } });
      w.webContents.send("pm169:passkey-op", { id, step, ...payload });
    });
  }

  function answer(id, value) {
    const p = pending.get(String(id || ""));
    if (p) p.resolve(value);
    return Boolean(p);
  }

  function windowHandle() {
    const w = getWindow();
    if (!w || w.isDestroyed() || !w.isVisible() || !w.isFocused()) return "";
    try {
      const h = w.getNativeWindowHandle();
      return h.length >= 8 ? h.readBigUInt64LE(0).toString() : String(h.readUInt32LE(0));
    } catch {
      return "";
    }
  }

  function handleConnection(socket) {
    socket.setEncoding("utf8");
    let buffer = "";
    let waiting = null; // resolver for the next line (UV answer)
    let cancelled = false;
    let opId = "";
    const send = (obj) => { if (!socket.destroyed) socket.write(`${JSON.stringify(obj)}\n`); };
    const fail = (hr) => send({ t: "err", hr });
    const nextLine = () => new Promise((resolve) => { waiting = resolve; });

    socket.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > 8 << 20) { socket.destroy(); return; }
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { socket.destroy(); return; }
        if (msg && msg.t === "cancel") {
          cancelled = true;
          if (opId) getWindow()?.webContents.send("pm169:passkey-cancel", { id: opId });
          if (waiting) { const w = waiting; waiting = null; w(null); }
          continue;
        }
        if (waiting) { const w = waiting; waiting = null; w(msg); continue; }
        onMessage(msg).catch((err) => { log(`passkey: ${err && err.message}`); fail(E_FAIL); });
      }
    });
    socket.on("error", () => undefined);
    socket.on("close", () => { cancelled = true; if (waiting) { const w = waiting; waiting = null; w(null); } });

    async function onMessage(msg) {
      if (!msg || typeof msg !== "object") return;
      if (msg.t === "lock") {
        send({ t: "lock", locked: isUnlocked() ? "0" : "1" });
        return;
      }
      if (msg.t !== "op") return;
      const kind = msg.kind === "create" ? "create" : msg.kind === "get" ? "get" : "";
      const request = Buffer.from(String(msg.req || ""), "base64");
      const signature = Buffer.from(String(msg.sig || ""), "base64");
      if (!kind || !request.length) { fail(E_FAIL); return; }
      if (busy) { fail("800700AA"); return; } // ERROR_BUSY
      busy = true;
      try {
        if (!opKey) await refreshKeys();
        if (!verifyWindowsSignature(opKey, request, signature)) {
          log("passkey: request signature rejected");
          fail(NTE_BAD_SIGNATURE);
          return;
        }
        // Step 1: the renderer reads the request, makes sure the vault is open (showing the window if it has
        // to), picks the passkey and tells us whether a Windows Hello check is still needed.
        const prep = await askRenderer("prepare", { kind, request: request.toString("base64") });
        opId = prep && prep.opId ? String(prep.opId) : "";
        if (cancelled) { fail(NTE_USER_CANCELLED); return; }
        if (!prep || !prep.ok) { fail(prep && prep.hr ? prep.hr : E_FAIL); return; }
        if (!prep.verified) {
          send({ t: "uv", user: Buffer.from(String(prep.user || ""), "utf8").toString("base64"), hint: Buffer.from(String(prep.hint || ""), "utf8").toString("base64"), hwnd: windowHandle() });
          const uv = await nextLine();
          if (cancelled || !uv) { await askRenderer("abort", { opId }); fail(NTE_USER_CANCELLED); return; }
          if (!uv.sig) { await askRenderer("abort", { opId }); fail(uv.hr || NTE_USER_CANCELLED); return; }
          if (!uvKey) await refreshKeys();
          if (!verifyWindowsSignature(uvKey, request, Buffer.from(String(uv.sig), "base64"))) {
            log("passkey: Windows Hello signature rejected");
            await askRenderer("abort", { opId });
            fail(NTE_BAD_SIGNATURE);
            return;
          }
        }
        // Step 2: create / sign.
        const done = await askRenderer("finish", { opId });
        if (cancelled) { fail(NTE_USER_CANCELLED); return; }
        if (!done || !done.ok) { fail(done && done.hr ? done.hr : E_FAIL); return; }
        if (kind === "create") send({ t: "mc", authData: done.authData, credId: done.credId });
        else send({ t: "ga", authData: done.authData, sig: done.sig, credId: done.credId, userId: done.userId, userName: Buffer.from(String(done.userName || ""), "utf8").toString("base64"), displayName: Buffer.from(String(done.displayName || ""), "utf8").toString("base64") });
      } finally {
        busy = false;
        opId = "";
      }
    }
  }

  async function start() {
    if (process.platform !== "win32") return false;
    exe = helperPath(app);
    if (!exe) return false;
    await refreshState();
    if (!state.supported) return false;
    server = net.createServer(handleConnection);
    server.on("error", (err) => log(`passkey pipe: ${err && err.message}`));
    await new Promise((resolve) => server.listen(pipeName(), resolve));
    return true;
  }

  /** Adds 169 to the Windows passkey manager list (the user still turns the switch on in Settings). */
  async function register() {
    if (!exe) return { ok: false, error: "no_helper" };
    const r = await runHelper(exe, ["register"]);
    await refreshState();
    if (r && r.ok) await refreshKeys();
    return { ...r, state };
  }

  async function unregister() {
    if (!exe) return { ok: false };
    const r = await runHelper(exe, ["unregister"]);
    await refreshState();
    return { ...r, state };
  }

  /** Passkey names Windows lists before asking us (site, account name). No keys. */
  async function syncCredentials(list) {
    if (!exe || !state.registered) return { ok: false, skipped: true };
    const enc = (s) => Buffer.from(String(s || ""), "utf8").toString("base64");
    const lines = (Array.isArray(list) ? list : []).slice(0, 2000).map((c) => {
      const id = Buffer.from(String(c.credentialId || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("base64");
      const uid = Buffer.from(String(c.userHandle || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("base64");
      return [id, enc(c.rpId), enc(c.rpName || c.rpId), uid, enc(c.userName), enc(c.displayName || c.userName)].join("\t");
    });
    return runHelper(exe, ["creds"], `${lines.join("\n")}\n`);
  }

  function stop() {
    if (server) { try { server.close(); } catch { /* ignore */ } server = null; }
  }

  return {
    start,
    stop,
    register,
    unregister,
    syncCredentials,
    answer,
    status: async () => ({ helper: Boolean(exe), ...(await refreshState()) }),
    showForPasskey: () => showWindow(),
  };
}

module.exports = { createPasskeyProvider, verifyWindowsSignature, keyFromBcryptBlob, pipeName, helperPath };
