#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const HOST_NAME = "com.onaltiyadokuz.passwordmanager";

function encodeNativeMessage(payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

function decodeNativeMessages(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 4 <= buffer.length) {
    const size = buffer.readUInt32LE(offset);
    if (size === 0 || size > 1024 * 1024) {
      throw new Error("invalid_native_message_length");
    }
    if (offset + 4 + size > buffer.length) break;
    const raw = buffer.subarray(offset + 4, offset + 4 + size).toString("utf8");
    messages.push(JSON.parse(raw));
    offset += 4 + size;
  }
  return { messages, remaining: buffer.subarray(offset) };
}

function defaultIpcConfigPath() {
  if (process.platform === "win32" && process.env.APPDATA) {
    return path.join(process.env.APPDATA, "169 Password Manager", "native-ipc.json");
  }
  if (process.platform === "darwin" && process.env.HOME) {
    return path.join(process.env.HOME, "Library", "Application Support", "169 Password Manager", "native-ipc.json");
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || ".", ".config"), "169 Password Manager", "native-ipc.json");
}

function readIpcConfig(configPath = defaultIpcConfigPath()) {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (parsed && typeof parsed.port === "number" && typeof parsed.secret === "string" && parsed.secret.length >= 32) {
      return parsed;
    }
  } catch { /* app not running */ }
  return null;
}

function forwardToDesktop(message, config) {
  return new Promise((resolve) => {
    if (!config) {
      resolve({ ok: false, error: "desktop_not_running", host: HOST_NAME });
      return;
    }
    const ts = Date.now();
    const nonce = crypto.randomBytes(12).toString("hex");
    const bodyStr = JSON.stringify(message || {});
    const sig = crypto
      .createHmac("sha256", Buffer.from(config.secret, "utf8"))
      .update(`${ts}|${nonce}|${bodyStr}`, "utf8")
      .digest("hex");
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: config.port,
        path: "/native-rpc",
        method: "POST",
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-length": Buffer.byteLength(bodyStr),
          "x-pm169-ts": String(ts),
          "x-pm169-nonce": nonce,
          "x-pm169-sig": sig,
        },
        timeout: 4000,
      },
      (res) => {
        let out = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => { out += chunk; });
        res.on("end", () => {
          try {
            resolve(JSON.parse(out));
          } catch {
            resolve({ ok: false, error: "invalid_desktop_response", host: HOST_NAME });
          }
        });
      }
    );
    req.on("error", () => resolve({ ok: false, error: "desktop_unreachable", host: HOST_NAME }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: "desktop_timeout", host: HOST_NAME });
    });
    req.end(bodyStr);
  });
}

// v1.2.60: Sticky-like — the extension button «Uygulamayı aç» starts 169 when it is closed. Only the app this host
// belongs to is started (the same executable that runs this script), never anything named by the browser.
let launchedAt = 0;
function launchDesktopApp() {
  if (Date.now() - launchedAt < 8000) return { ok: true, launched: true };
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(process.execPath, ["--from-extension"], { detached: true, stdio: "ignore", env, windowsHide: false });
    child.unref();
    launchedAt = Date.now();
    return { ok: true, launched: true };
  } catch {
    return { ok: false, error: "launch_failed", host: HOST_NAME };
  }
}

function runStdioHost() {
  let pendingBuf = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    pendingBuf = Buffer.concat([pendingBuf, chunk]);
    let decoded;
    try {
      decoded = decodeNativeMessages(pendingBuf);
    } catch (err) {
      process.stdout.write(encodeNativeMessage({ ok: false, error: err.message, host: HOST_NAME }));
      pendingBuf = Buffer.alloc(0);
      return;
    }
    pendingBuf = decoded.remaining;
    for (const msg of decoded.messages) {
      if (msg && msg.type === "ping") {
        process.stdout.write(encodeNativeMessage({ ok: true, host: HOST_NAME, protocol: 2, running: Boolean(readIpcConfig()) }));
        continue;
      }
      const wantsLaunch = msg && msg.action === "launch-app";
      void forwardToDesktop(msg, readIpcConfig()).then((reply) => {
        if (wantsLaunch && (!reply || reply.ok === false)) reply = launchDesktopApp();
        process.stdout.write(encodeNativeMessage(reply));
      });
    }
  });
}

if (require.main === module) {
  runStdioHost();
}

module.exports = {
  HOST_NAME,
  encodeNativeMessage,
  decodeNativeMessages,
  readIpcConfig,
  forwardToDesktop,
  launchDesktopApp,
};
