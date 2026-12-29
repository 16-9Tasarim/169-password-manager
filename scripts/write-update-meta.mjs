import { createHash, createPrivateKey, sign as edSign } from "node:crypto";
import os from "node:os";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const webBuildId = process.env.PM169_WEB_BUILD_ID || `v${pkg.version}-${stamp}`;

await writeFile(
  path.join(root, "src", "client", "webBuild.ts"),
  `export const WEB_BUILD_ID = ${JSON.stringify(webBuildId)};\n`,
);

const manifest = {
  version: pkg.version,
  webBuildId,
  releaseDate: new Date().toISOString().slice(0, 10),
  notesTr: "Sol menüde Kayıt türleri altında Notlar'ın hemen altında «Kitaplar» satırı (kitap sayısıyla, dokununca doğrudan kitaplar açılır). Yeni kayıt penceresinde «Kitap» seçeneği: kitap adını yazıp seçince kitap penceresi açılır, kapak ve yazar kendiliğinden gelir. Kayıt, kitap, takvim, belge, hatırlatma ve kategori pencerelerinde en üstte hep görünen «Geri» ve × düğmesi: kapatınca yazdıkların kaydedilir, yalnız «Vazgeç» kaydetmeden kapatır. Telefonda bu pencereler tam ekran açılır. Notlar telefonda kendi sayfasında açılır ve çıkınca kaydedilir. Android geri tuşu açık pencereyi kaydedip kapatır. Vivaldi tarayıcısı desteği; internetsizken yanlış ana şifrede doğru uyarı; çok kayıtlı kategori silme hızlandı.",
  notesEn: "The side menu now shows «Books» right under Notes in the record types (with its count; tap to open your books). The add window now has a Book choice: type the title, pick it and the book window opens with cover and author filled in. Entry, book, calendar, document, reminder and category windows now have a Back and × button that always stays at the top: closing saves what you typed, and only Cancel closes without saving. On the phone these windows open full screen. Notes open on their own page on the phone and are saved when you leave. Android's back button saves and closes the open window. Vivaldi browser support; the right message for a wrong master password without internet; deleting a category with many records is much faster.",
  // 26.12.2026: the Windows zip is downloaded from GitHub Releases (unlimited, free), not Firebase Hosting: 204 MB
  // updater downloads used up the Hosting bandwidth quota (509) and now cost money on Blaze. Before deploying,
  // attach this exact zip to release v<version> in your-org/your-releases-repo (label None, so the
  // Mac release stays Latest) and check its sha256 after download. Never use /latest/ here.
  windowsX64: {
    // 1.2.60: this PC cannot upload to GitHub Releases (no gh), and a GitHub link without an uploaded file gave a 404. The zip is
    // served from our own Hosting (signed list + SHA-256 protect it).
    url: "https://your-firebase-project.web.app/updates/169-Password-Manager-Setup.zip",
    sha256: "",
    size: 0,
  },
};

const exe = path.join(root, "desktop", "dist", "169-Password-Manager-Setup.exe");
const zipName = "169-Password-Manager-Setup.zip";

async function placeZip(zipPath) {
  for (const dir of [path.join(root, "public", "updates"), path.join(root, "out", "updates")]) {
    await mkdir(dir, { recursive: true });
    await rm(path.join(dir, "169-Password-Manager-Setup.exe"), { force: true });
    const target = path.join(dir, zipName);
    if (path.resolve(target) !== path.resolve(zipPath)) {
      await writeFile(target, await readFile(zipPath));
    }
  }
}

try {
  await stat(exe);
  const staging = path.join(root, "desktop", "dist", zipName);
  await rm(staging, { force: true });
  const py = "import os, sys, zipfile\nwith zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:\n    zf.write(sys.argv[2], os.path.basename(sys.argv[2]))";
  const zipped = spawnSync("python3", ["-c", py, staging, exe], { stdio: "inherit" });
  if (zipped.status !== 0) throw new Error("zip_failed");
  const info = await stat(staging);
  const hash = createHash("sha256").update(await readFile(staging)).digest("hex");
  manifest.windowsX64.sha256 = hash;
  manifest.windowsX64.size = info.size;
  await placeZip(staging);
} catch {
  await mkdir(path.join(root, "public", "updates"), { recursive: true });
  try {
    const previous = JSON.parse(await readFile(path.join(root, "public", "updates", "latest.json"), "utf8"));
    if (previous.windowsX64?.sha256) {
      manifest.windowsX64.sha256 = previous.windowsX64.sha256;
      manifest.windowsX64.size = previous.windowsX64.size;
    }
  } catch {
    /* no previous manifest */
  }
  if (!manifest.windowsX64.sha256) {
    console.error("update zip metadata is missing");
    process.exit(1);
  }
}

// v1.2.35: the signed, notarized Mac build lives on GitHub Releases (Firebase Hosting refuses executables on Spark;
// decided by Çağla). desktop/mac-release.json = { version, url (https://github.com/... .zip or .dmg), sha256, size, dmgSha256 }
// filled from the Mac session's release. Nothing large is put on Hosting.
try {
  const mac = JSON.parse(await readFile(path.join(root, "desktop", "mac-release.json"), "utf8"));
  const url = String(mac.url || "");
  if (/^\d+\.\d+\.\d+$/.test(String(mac.version || "")) && /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/.+\.(zip|dmg)$/i.test(url) && /^[0-9a-f]{64}$/.test(String(mac.sha256 || ""))) {
    manifest.macArm64Zip = { version: String(mac.version), url, sha256: String(mac.sha256), size: Number(mac.size || 0), dmgSha256: String(mac.dmgSha256 || "") };
  }
} catch {
  /* no Mac package for this release */
}

const body = `${JSON.stringify(manifest, null, 2)}\n`;
// v1.2.57: sign the exact bytes of latest.json with our Ed25519 key (never in the project, never on the site). The desktop
// app (desktop/updater.cjs) offers an update only when this signature checks out. No key → no release build, unless
// PM169_ALLOW_UNSIGNED=1 is set for a local test build (apps then simply see no update in it).
const keyFile = process.env.PM169_UPDATE_KEY || path.join(os.homedir(), ".pm169-keys", "update-signing.pem");
let signature = "";
try {
  signature = edSign(null, Buffer.from(body, "utf8"), createPrivateKey(await readFile(keyFile, "utf8"))).toString("base64");
} catch {
  if (process.env.PM169_ALLOW_UNSIGNED !== "1") {
    console.error(`write-update-meta: signing key not found (${keyFile}). Set PM169_UPDATE_KEY, or PM169_ALLOW_UNSIGNED=1 for a test build.`);
    process.exit(1);
  }
  console.warn("write-update-meta: UNSIGNED test build - desktop apps will not offer this update");
}
await writeFile(path.join(root, "public", "updates", "latest.json.sig"), `${signature}\n`);
await writeFile(path.join(root, "public", "updates", "latest.json"), body);
await writeFile(path.join(root, "public", "release-manifest.json"), body);
try {
  await mkdir(path.join(root, "out", "updates"), { recursive: true });
  await rm(path.join(root, "out", "updates", "169-Password-Manager-Setup.exe"), { force: true });
  await writeFile(path.join(root, "out", "updates", "latest.json"), body);
  await writeFile(path.join(root, "out", "updates", "latest.json.sig"), `${signature}\n`);
  await writeFile(path.join(root, "out", "release-manifest.json"), body);
} catch {
  /* hosting output is optional until the static export exists */
}

console.log(webBuildId);
