import { createHash } from "node:crypto";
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
  notesTr: "Tarayıcı eklentileri ve otomatik doldurma «Sitenin tamamı» kayıtlarında siteyi telefondaki gibi tanıyor (github.io gibi ortak adreslerde başkasının sitesine şifre önerilmez). Yönetim'de bir üyeyi yönetici yapabilir ya da yeniden üyeliğe alabilirsin. Davet kodu olmayanlar giriş ekranından her e-postayla beta için başvurabiliyor; başvurular Yönetim'de onaylanıyor. Kilit penceresi daha derli toplu. Yeni adres: pm.example.com (eski adres de çalışmaya devam ediyor). Davet koduyla her e-posta adresiyle (iCloud, Outlook/Hotmail, Yahoo…) kayıt: doğrulama bağlantısı gelir, tıklayınca kasa oluşur; Google hızlı seçenek olarak kalır. Sol menü artık kayıt sayısına göre sıralanıyor (kaydı olmayanlar A'dan Z'ye). Kilit simgesiyle menüyü açıp sürükleyerek kendi sıranı kurabilir, gözle gizleyebilirsin; sıran tüm cihazlarında aynı görünür.",
  notesEn: "Browser extensions and autofill recognise sites like the phone app for «Entire site» records (no password offered to someone else's site on shared hosts such as github.io). Under Admin you can make a member an admin, or a member again. People without an invite code can apply for the beta from the sign-in screen with any e-mail; admins approve requests under Admin. A tidier lock window. New address: pm.example.com (the old address keeps working). Invite sign-up with any e-mail (iCloud, Outlook/Hotmail, Yahoo…): a verification link arrives, the vault is created once it is clicked; Google stays as the quick option. The side menu is now ordered by record count (empty types A to Z). Unlock it with the lock icon to drag your own order or hide entries; it follows you to every device.",
  windowsX64: {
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
await writeFile(path.join(root, "public", "updates", "latest.json"), body);
await writeFile(path.join(root, "public", "release-manifest.json"), body);
try {
  await mkdir(path.join(root, "out", "updates"), { recursive: true });
  await rm(path.join(root, "out", "updates", "169-Password-Manager-Setup.exe"), { force: true });
  await writeFile(path.join(root, "out", "updates", "latest.json"), body);
  await writeFile(path.join(root, "out", "release-manifest.json"), body);
} catch {
  /* hosting output is optional until the static export exists */
}

console.log(webBuildId);
