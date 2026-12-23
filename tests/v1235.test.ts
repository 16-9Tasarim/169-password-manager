// v1.2.35: Microsoft Store build, Mac updates from GitHub Releases, hardened update download.
import assert from "node:assert/strict";
import fs from "node:fs";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

const read = (p: string) => fs.readFileSync(p, "utf8");

async function main() {
  await check("1. mac-release.json points at a versioned GitHub release asset with valid hashes", () => {
    const mac = JSON.parse(read("desktop/mac-release.json"));
    assert.match(mac.version, /^\d+\.\d+\.\d+$/);
    assert.match(mac.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/v\d+\.\d+\.\d+\/.+\.zip$/);
    assert.ok(mac.url.includes(`/download/v${mac.version}/`), "asset tag matches version (never /latest/)");
    assert.match(mac.sha256, /^[0-9a-f]{64}$/);
    assert.match(mac.dmgSha256, /^[0-9a-f]{64}$/);
    assert.ok(Number(mac.size) > 50_000_000);
  });

  await check("2. Update meta publishes macArm64Zip from mac-release.json, nothing large on Hosting", () => {
    const meta = read("scripts/write-update-meta.mjs");
    assert.ok(meta.includes('"mac-release.json"'));
    assert.ok(meta.includes("manifest.macArm64Zip ="));
    assert.ok(!/manifest\.macArm64\s*=/.test(meta), "old macArm64 key is never published");
  });

  await check("3. Update download: https only, redirect limit, idle timeout, dropped connection rejects", () => {
    const up = read("desktop/updater.cjs");
    const fn = up.slice(up.indexOf("function downloadFile"), up.indexOf("function newer"));
    assert.ok(fn.includes('startsWith("https:")'), "https only");
    assert.ok(!fn.includes("http.get") && !fn.includes("? https : http"), "no plain http client");
    assert.ok(fn.includes("DOWNLOAD_MAX_REDIRECTS"), "redirect limit");
    assert.ok(fn.includes("setTimeout(DOWNLOAD_IDLE_MS"), "idle timeout");
    assert.ok(fn.includes('"aborted"'), "aborted handler");
    assert.ok(fn.includes("seen < total"), "short body refused");
    assert.ok(up.includes("verifyMacDmg") && up.includes("YOURTEAMID"), "Mac signature check kept");
  });

  await check("4. Store build: no in-app updater, no self-registered startup, StartupTask hidden start", () => {
    const main = read("desktop/main.cjs");
    assert.ok(main.includes("STORE_BUILD = Boolean(process.windowsStore)"));
    assert.ok(main.includes("storeBuild: true") && main.includes("desktopUpdate: false"));
    assert.ok(main.includes('error: "store"'));
    assert.ok(main.includes("STORE_LOGIN_START"));
  });

  await check("5. appx identity matches Partner Center", () => {
    const yml = read("desktop/electron-builder.yml");
    assert.ok(yml.includes("identityName: YourPublisher.169PasswordManager"));
    assert.ok(yml.includes("CN=00000000-0000-0000-0000-000000000000"));
    assert.ok(yml.includes("16:9 Game Studio"));
    assert.ok(!yml.includes("PLACEHOLDER_PUBLISHER_ID"));
    for (const f of ["StoreLogo.png", "Square44x44Logo.png", "Square150x150Logo.png", "Wide310x150Logo.png"]) assert.ok(fs.existsSync(`desktop/build/appx/${f}`), f);
  });

  await check("6. Firefox manifest installs: no port wildcards, AMO data collection declared", () => {
    const ff = JSON.parse(read("extensions/firefox/manifest.json"));
    const patterns = [...ff.host_permissions, ...ff.content_scripts[0].matches];
    assert.ok(patterns.every((p: string) => !p.includes(":*/")), "no :* port wildcard");
    assert.equal(ff.browser_specific_settings.gecko.update_url, "https://your-firebase-project.web.app/updates/firefox-updates.json");
    assert.ok(JSON.parse(read("public/updates/firefox-updates.json")).addons[ff.browser_specific_settings.gecko.id], "update manifest is valid JSON for this id");
    assert.deepEqual(ff.browser_specific_settings.gecko.data_collection_permissions.required, ["authenticationInfo", "personallyIdentifyingInfo", "financialAndPaymentInfo"]);
  });

  await check("7. Mac download link in the app is the signed .dmg, never the .zip; no Mac App Store card", () => {
    const app = read("src/ui/App.tsx");
    assert.match(app, /MAC_DMG_URL = "https:\/\/github\.com\/[^"]+\/releases\/download\/v\d+\.\d+\.\d+\/[^"]+\.dmg"/);
    assert.ok(!app.includes('"Mac App Store"'));
  });

  await check("8. Firefox gets the Mozilla-signed .xpi; the update list carries its hash", async () => {
    const { createHash } = await import("node:crypto");
    // Release artifact: present in the release checkout, absent in a fresh clone (built and signed per release).
    if (!fs.existsSync("public/downloads/169-firefox-extension.xpi")) { console.log("    (no signed .xpi in this checkout: skipped)"); return; }
    const xpi = fs.readFileSync("public/downloads/169-firefox-extension.xpi");
    const sha = createHash("sha256").update(xpi).digest("hex");
    // The signed file must be a Mozilla-signed zip (META-INF/cose.sig) whose version matches the extension source.
    assert.ok(xpi.includes(Buffer.from("META-INF/cose.sig")));
    const ffVersion = JSON.parse(read("extensions/firefox/manifest.json")).version;
    assert.ok(JSON.parse(read("public/updates/firefox-updates.json")).addons["password-manager@example.com"].updates.some((u: { version: string }) => u.version === ffVersion));
    const upd = JSON.parse(read("public/updates/firefox-updates.json")).addons["password-manager@example.com"].updates;
    assert.ok(upd.some((u: { update_hash: string; update_link: string }) => u.update_hash === `sha256:${sha}` && u.update_link.endsWith(".xpi")));
    assert.ok(read("src/ui/ExtensionsView.tsx").includes("/downloads/169-firefox-extension.xpi"));
    assert.ok(read("firebase.json").includes("application/x-xpinstall"));
  });

  await check("9. v1.2.36: Edge store ID allowed; in-app Firefox install opens the signed .xpi in its own host folder", () => {
    const ex = read("desktop/extensions.cjs");
    assert.ok(ex.includes('EDGE_STORE_ID = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"'));
    assert.ok(ex.includes("FIREFOX_XPI_URL = \"https://your-firebase-project.web.app/downloads/169-firefox-extension.xpi\""));
    const fx = ex.slice(ex.indexOf('if (family === "firefox")'), ex.indexOf("const source = path.join(bundledRoot()"));
    assert.ok(fx.includes("native-messaging-firefox") && fx.includes("openBrowser(browser, FIREFOX_XPI_URL)") && !fx.includes("about:debugging"));
    assert.ok(read("desktop/mac.cjs").includes("CHROMIUM_IDS"));
    assert.ok(!read("extensions/safari/manifest.json").includes(":*/"));
    assert.ok(read("scripts/build-safari.mjs").includes('"--entitlements", "desktop/mac/safari/App.entitlements"'));
  });

  console.log(`v1.2.35–36 tests: ${passed}/9 passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
