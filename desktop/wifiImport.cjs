// v1.2.13: read the Wi-Fi networks saved in Windows (with their passwords) so they can be put into the vault.
// Uses Windows' own `netsh` tool (no PowerShell). The exported profile files go to a private temp folder that is
// deleted right after reading. Only networks with a real password are returned: open networks (airport / café /
// hotel hotspots with a web login page) and company networks that use a user name (802.1X / Enterprise) are skipped.
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function decodeXml(value) {
  return String(value || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function tag(xml, name) {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i").exec(xml);
  return m ? decodeXml(m[1].trim()) : "";
}

// Returns { kind: "ok", ssid, password, security } or { kind: "skip", ssid, reason }.
function parseWifiProfile(xml) {
  const ssidBlock = /<SSID>([\s\S]*?)<\/SSID>/i.exec(xml);
  const ssid = (ssidBlock && tag(ssidBlock[1], "name")) || tag(xml, "name");
  const auth = tag(xml, "authentication");
  const authLower = auth.toLowerCase();
  const oneX = tag(xml, "useOneX").toLowerCase() === "true";
  if (!ssid) return { kind: "skip", ssid: "", reason: "no_name" };
  if (authLower === "open" || authLower === "owe" || !authLower) return { kind: "skip", ssid, reason: "open" };
  if (oneX || /^(wpa|wpa2|wpa3|wpa3ent|wpa3enterprise|wpa3ent192)$/.test(authLower)) return { kind: "skip", ssid, reason: "enterprise" };
  const protectedKey = tag(xml, "protected").toLowerCase() === "true";
  const password = tag(xml, "keyMaterial");
  if (!password || protectedKey) return { kind: "skip", ssid, reason: "no_password" };
  const security = /wpa3/.test(authLower) ? "WPA3" : /wpa2/.test(authLower) ? "WPA2" : /wpa/.test(authLower) ? "WPA" : authLower === "shared" || /wep/i.test(tag(xml, "encryption")) ? "WEP" : auth;
  return { kind: "ok", ssid, password, security };
}

function runNetsh(args) {
  return new Promise((resolve, reject) => {
    execFile("netsh", args, { windowsHide: true, timeout: 20000 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout || ""))));
  });
}

async function readSavedWifi() {
  if (process.platform !== "win32") return { ok: false, error: "unsupported", networks: [], skipped: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm169-wifi-"));
  try {
    await runNetsh(["wlan", "export", "profile", "key=clear", `folder=${dir}`]);
    const networks = [];
    const skipped = [];
    const seen = new Set();
    for (const file of fs.readdirSync(dir)) {
      if (!file.toLowerCase().endsWith(".xml")) continue;
      const parsed = parseWifiProfile(fs.readFileSync(path.join(dir, file), "utf8"));
      if (parsed.kind === "ok") {
        if (seen.has(parsed.ssid)) continue;
        seen.add(parsed.ssid);
        networks.push({ ssid: parsed.ssid, password: parsed.password, security: parsed.security });
      } else if (parsed.ssid) {
        skipped.push({ ssid: parsed.ssid, reason: parsed.reason });
      }
    }
    networks.sort((a, b) => a.ssid.localeCompare(b.ssid, "tr"));
    return { ok: true, networks, skipped };
  } catch (error) {
    return { ok: false, error: error && error.code === "ENOENT" ? "netsh_missing" : "netsh_failed", networks: [], skipped: [] };
  } finally {
    // The exported files contain clear-text passwords: always remove them.
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

module.exports = { parseWifiProfile, readSavedWifi };
