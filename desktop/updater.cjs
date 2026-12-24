const { app, shell } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const MANIFEST_URL = "https://your-firebase-project.web.app/updates/latest.json";
// v1.2.57: latest.json is signed with our own Ed25519 key (kept off the web site and out of the source). The app installs
// only what a correctly signed list names, so a hijacked web site alone cannot push a fake update. Public key only.
const SIGNATURE_URL = `${MANIFEST_URL}.sig`;
const UPDATE_PUBLIC_KEYS = ["MCowBQYDK2VwAyEAQPekbWp26kNSm4R8Oc3PzrexwKEcPnW90fF6Tdwej/A="];

function signedBy(raw, sigText, keys = UPDATE_PUBLIC_KEYS) {
  try {
    const sig = Buffer.from(String(sigText || "").trim(), "base64");
    if (sig.length !== 64) return false;
    return keys.some((spki) => crypto.verify(null, raw, crypto.createPublicKey({ key: Buffer.from(spki, "base64"), format: "der", type: "spki" }), sig));
  } catch {
    return false;
  }
}

function fetchBuffer(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.get(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 4) {
        res.resume();
        resolve(fetchBuffer(new URL(res.headers.location, url).toString(), redirects + 1));
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error("update_fetch_failed"));
        return;
      }
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    });
    req.setTimeout(15000, () => {
      req.destroy();
      reject(new Error("update_fetch_failed"));
    });
    req.on("error", reject);
  });
}

// v1.2.35 (Mac session review): https only (also after redirects), at most 5 redirects, 60 s idle timeout,
// a dropped connection rejects instead of hanging the progress bar, and a short body is refused.
const DOWNLOAD_MAX_REDIRECTS = 5;
const DOWNLOAD_IDLE_MS = 60000;

function downloadFile(url, dest, onProgress, expectedSize = 0, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (!String(url).startsWith("https:")) {
      reject(new Error("update_download_failed"));
      return;
    }
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error("update_download_failed"));
    };
    const req = https.get(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects >= DOWNLOAD_MAX_REDIRECTS) {
          fail(new Error("update_download_failed"));
          return;
        }
        settled = true;
        downloadFile(new URL(res.headers.location, url).toString(), dest, onProgress, expectedSize, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        fail(new Error("update_download_failed"));
        return;
      }
      const total = Number(res.headers["content-length"] || expectedSize || 0);
      let seen = 0;
      const file = fs.createWriteStream(dest);
      res.on("data", (chunk) => {
        seen += chunk.length;
        if (total) onProgress(Math.min(99, Math.round((seen / total) * 100)));
      });
      res.on("aborted", () => {
        file.destroy();
        fail(new Error("update_download_failed"));
      });
      res.on("error", () => {
        file.destroy();
        fail(new Error("update_download_failed"));
      });
      res.pipe(file);
      file.on("finish", () =>
        file.close(() => {
          if (total && seen < total) fail(new Error("update_download_failed"));
          else if (!settled) {
            settled = true;
            resolve(dest);
          }
        })
      );
      file.on("error", fail);
    });
    req.setTimeout(DOWNLOAD_IDLE_MS, () => {
      req.destroy(new Error("update_download_failed"));
    });
    req.on("error", () => fail(new Error("update_download_failed")));
  });
}

function newer(remote, local) {
  const a = String(remote || "0").split(".").map((part) => Number(part) || 0);
  const b = String(local || "0").split(".").map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

async function readManifest() {
  const raw = await fetchBuffer(MANIFEST_URL);
  const manifest = JSON.parse(raw.toString("utf8"));
  const sig = await fetchBuffer(`${SIGNATURE_URL}?v=${encodeURIComponent(String(manifest?.webBuildId || ""))}`).catch(() => Buffer.alloc(0));
  // Non-enumerable: the flag never travels to the page with the manifest.
  Object.defineProperty(manifest, "signed", { value: signedBy(raw, sig.toString("utf8")), enumerable: false });
  return manifest;
}

function zipPath() {
  return path.join(app.getPath("temp"), "169-Password-Manager-Setup.zip");
}

// macOS takes its own package; without one it never offers the Windows installer.
// v1.2.34: Firebase Hosting (Spark) refuses .dmg files ("Executable files are forbidden"), so the signed .dmg ships
// inside a .zip under `macArm64Zip` with its OWN version (the Mac build can lag behind Windows). The old `macArm64`
// key (.dmg url) is still read, but is never published: a 1.2.31 Mac would offer it and fail on the .zip url.
function packageFor(manifest) {
  if (process.platform !== "darwin") return manifest?.windowsX64;
  return manifest?.macArm64Zip || manifest?.macArm64;
}

function hasPackageFor(manifest) {
  if (manifest?.signed !== true) return false; // v1.2.57: unsigned or tampered list: offer nothing
  if (process.platform !== "darwin") return true;
  const entry = packageFor(manifest);
  return Boolean(entry?.url && entry?.sha256);
}

/** The version this platform would actually install (Mac: its own package version). */
function packageVersion(manifest) {
  if (process.platform !== "darwin") return manifest?.version;
  const entry = packageFor(manifest);
  return entry?.version || manifest?.version;
}

function installerPath() {
  if (process.platform === "darwin") return path.join(app.getPath("temp"), "169-Password-Manager.dmg");
  return path.join(app.getPath("temp"), "169-Password-Manager-Setup.exe");
}

function extractInstaller(zipFile, destExe) {
  const folder = path.join(app.getPath("temp"), "169-pm-update");
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  if (process.platform === "win32") {
    // v1.2.2: use the built-in Windows bsdtar (System32\tar.exe, Windows 10 1803+) instead of a hidden shell command,
    // which antivirus software can block. Fall back to "tar" on PATH if System32 lookup fails.
    const systemTar = path.join(process.env.SystemRoot || process.env.windir || "C:\\Windows", "System32", "tar.exe");
    const tarBin = fs.existsSync(systemTar) ? systemTar : "tar.exe";
    execFileSync(tarBin, ["-xf", zipFile, "-C", folder], { windowsHide: true });
  } else {
    execFileSync("unzip", ["-o", zipFile, "-d", folder]);
  }
  const extracted = path.join(folder, "169-Password-Manager-Setup.exe");
  if (!fs.existsSync(extracted)) throw new Error("update_extract_failed");
  fs.copyFileSync(extracted, destExe);
  return destExe;
}

// v1.2.34: the sha256 comes from the same host as the file, so on Mac the .dmg must also carry our Apple signature.
const MAC_TEAM_ID = "YOURTEAMID";
function verifyMacDmg(file) {
  try {
    execFileSync("/usr/bin/codesign", ["--verify", "--strict", file], { stdio: "pipe" });
    const info = require("node:child_process").spawnSync("/usr/bin/codesign", ["-dv", "--verbose=2", file], { encoding: "utf8" });
    const text = `${info.stdout || ""}${info.stderr || ""}`;
    if (!new RegExp(`^TeamIdentifier=${MAC_TEAM_ID}$`, "m").test(text)) throw new Error("team");
  } catch {
    fs.rmSync(file, { force: true });
    throw new Error("update_signature");
  }
  return file;
}

// v1.2.34: the Mac zip holds exactly one .dmg (macOS ships /usr/bin/ditto).
function extractMacDmg(zipFile, destDmg) {
  const folder = path.join(app.getPath("temp"), "169-pm-update");
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  execFileSync("/usr/bin/ditto", ["-x", "-k", zipFile, folder]);
  const dmg = fs.readdirSync(folder).find((name) => name.toLowerCase().endsWith(".dmg") && !name.startsWith("."));
  if (!dmg) throw new Error("update_extract_failed");
  fs.copyFileSync(path.join(folder, dmg), destDmg);
  return destDmg;
}

async function downloadAndVerify(manifest, onProgress) {
  if (manifest?.signed !== true) throw new Error("update_signature");
  const entry = packageFor(manifest);
  if (!entry?.url || !entry?.sha256) throw new Error("update_missing");
  const isMac = process.platform === "darwin";
  const url = String(entry.url).toLowerCase();
  const macDmg = isMac && url.endsWith(".dmg");
  if (!url.startsWith("https://") || !(url.endsWith(".zip") || macDmg)) throw new Error("update_missing");
  const zip = macDmg ? installerPath() : zipPath();
  await downloadFile(entry.url, zip, onProgress, Number(entry.size || 0));
  onProgress(100);
  const hash = crypto.createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
  if (hash !== String(entry.sha256).toLowerCase()) {
    fs.unlinkSync(zip);
    throw new Error("update_checksum");
  }
  if (macDmg) return verifyMacDmg(zip);
  return isMac ? verifyMacDmg(extractMacDmg(zip, installerPath())) : extractInstaller(zip, installerPath());
}

function installAndRelaunch(dest) {
  if (process.platform === "darwin") return shell.openPath(dest); // the user drags the new version to Applications
  // v1.2.2: no detached hidden shell relauncher (antivirus / silent-install chains can kill it).
  // The NSIS installer itself relaunches the app after a silent install (desktop/installer.nsh -> StartApp).
  const installer = spawn(dest, ["/S", "--updated"], { detached: true, stdio: "ignore", windowsHide: true });
  installer.unref();
}

module.exports = { signedBy, UPDATE_PUBLIC_KEYS, downloadFile, readManifest, newer, hasPackageFor, packageVersion, downloadAndVerify, installAndRelaunch, installerPath, zipPath };
