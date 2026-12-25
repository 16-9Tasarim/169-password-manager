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
  notesTr: "Eklenti yeni bir girişi kaydederken doğru kasayı kendisi seçer (ofis sitesi → ofis kasası) ve istersen başka kasayı seçebilirsin. Toplu kategori değiştirme çok daha hızlı. Ofis kasası kilitliyken yakalanan ofis şifresi kişisel kasaya kaçmaz, kasa açılınca ofise yazılır. Ekip Merkezi 169 eklentisinin yüklü olup olmadığını görebilir. Güvenlik: uygulama artık yalnız bizim imzaladığımız güncellemeleri kurar (site ele geçirilse bile sahte güncelleme kurulamaz). Web tarayıcısında hatırlanan kasa tarayıcı kapanınca unutulur; sonraki açılışta ana şifre bir kez sorulur. Uygulama klasöründen kurulan tarayıcı eklentisi açılışta kendiliğinden güncellenir. Ayarlar sadeleşti: güvenlik seçenekleri artık anlaşılır açıklamalı ve gerçek açma/kapama düğmeli; çalışmayan «Yönetici onayıyla kurtarma» satırı ve gereksiz «Güçlü şifrelemeye geç» kaldırıldı. Güvenlik: e-postayla ana şifre sıfırlama artık 1 saat bekler; bu sürede diğer cihazlarına «Sen misin? İptal et» uyarısı gelir, 24 saat içinde eski ana şifreyle geri alınabilir. Ayarlar → Şifre ve güvenlik: ana şifreyi değiştir, yeni kurtarma kodu, iki adımlı doğrulamayı karekodla aç, yedek kodlar. Ana şifre değişse de kategoriler, klasörler ve ayarlar artık kaybolmaz. Tarayıcıda kasa 1 saat kullanılmazsa kilitlenir (uygulamalarda değişmedi). Web sitesinin güvenlik kuralı sıkılaştırıldı. Windows Hello: ana şifre değişince kayıt artık silinmez; yeni şifreyle bir kez açınca kendiliğinden yenilenir (Ayarlar'dan yeniden açmaya gerek yok). Kategoriler düzeldi: kaybolan kategori adları geri gelir ve bir daha silinmez; otomatik kategorileme her siteyi doğru yere koyar (en belirgin adres kazanır, uymayanlar «Çeşitli»), «Yanlış kategorileri düzelt» düğmesi, elle seçtiğin kategori bir daha otomatik değişmez; yer imi başlıklarında sitenin adı başa gelir. Güvenlik güncellemesi: ana şifre değişince eski Windows Hello kaydı silinir (Hello Ayarlar'dan bir kez yeniden açılır); e-postadaki sıfırlama sayfasından dönünce pencere doğrudan geçici şifre adımında açılır (yeniden bağlantı göndermeye döngü kalktı); çevrimdışı yedek yalnız internet yokken açılır; iki adımlı doğrulamalı hesap yeni cihazda internetsiz açılmaz; 1.2.48 öncesi zayıf yedekler silinir; hatırlanan kasa anahtarı Windows korumasında saklanır; yeni ana şifre en az 6 karakter; e-posta ile sıfırlamada diğer cihazlarda uyarı çıkar. Ayrıca: iki adımlı doğrulama Ayarlar → Güvenlik\u0027ten kapatılabilir, e-posta sıfırlama anahtarı gerçek durumu gösterir.",
  notesEn: "When the extension saves a new login it picks the right vault (office site → office vault) and you can choose another. Bulk category changes are much faster. An office password caught while the office vault is locked no longer lands in the personal vault; it is saved to the office when that vault opens. Ekip Merkezi can see whether the 169 extension is installed. Security: the app now installs only updates we signed (a hijacked web site cannot push a fake update). In a web browser the remembered vault is forgotten when the browser closes; the next visit asks for the master password once. A browser extension installed from the app folder updates itself at start-up. Simpler Settings: security options now have plain explanations and real on/off switches; the non-working «admin-approved recovery» row and the unneeded «upgrade to Crypto v2» were removed. Security: a master password reset by e-mail now waits 1 hour; meanwhile your other devices show «Was it you? Cancel», and within 24 hours it can be undone with the old master password. Settings → Password & security: change the master password, a new recovery code, turn on two-step sign-in with a QR code, backup codes. Categories, folders and settings no longer get lost when the master password changes. In a browser tab the vault locks after 1 hour without use (apps unchanged). The web site's security policy was tightened. Windows Hello: the record is no longer deleted after a master password change; one unlock with the new password renews it by itself (no need to turn it on again). Categories fixed: lost category names come back and are never dropped again; auto-categorize puts every site in the right place (most specific address wins, the rest go to «Çeşitli»), a «Fix wrong categories» button, a category you pick by hand is never changed automatically; bookmark titles start with the site name. Security update: after a master password change the old Windows Hello record is removed (turn Hello on again once in Settings); coming back from the e-mail reset page opens the temporary-password step directly (no more loop back to sending a link); the offline backup opens only without internet; an account with two-step sign-in cannot be opened offline on a new device; weak backups from before 1.2.48 are removed; the remembered vault key is sealed by Windows; new master passwords need 6 characters; an e-mail reset warns your other devices. Also: two-step sign-in can be turned off under Settings → Security, and the e-mail reset switch shows its real state.",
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
