import { extractFaviconHost, faviconUrlFor } from "../src/client/favicon";
import { IMPORT_FORMATS, IMPORT_FORMAT_LABELS } from "../src/client/importers";
import { BANK_ACCOUNT_TYPES, BANK_CURRENCIES, CATEGORY_COLORS, EXPIRY_CATEGORIES, isExpiryReminderEntry } from "../src/client/types";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { accountPresent, upsertPendingTotpAccount, webAuthnRpId } from "@/client/accountShell";

import { generateVaultKeyV2 } from "@/client/cryptoV2";
import {
  compareSemver,
  isEmbeddedDesktopRuntime,
  shouldShowDesktopUpdateBanner,
  shouldShowWebReloadBanner,
} from "@/client/updatePolicy";
import { generateSecretKey } from "@/client/secretKey";
import {
  createSelfContainedOfflineBackup,
  unlockSelfContainedOfflineBackup,
} from "@/client/offlineBackup";
import {
  computePublicKeyFingerprint,
  PINNED_ADMIN_FINGERPRINT,
  verifyAdminPublicKeyPin,
} from "@/client/emergencyKit";

const require = createRequire(import.meta.url);
const embedded = require("../desktop/embeddedServer.cjs");
const bridgeCrypto = require("../desktop/bridgeCrypto.cjs");
const nativeHost = require("../desktop/native-host.cjs");
const offlineBackupDesk = require("../desktop/offlineBackup.cjs");
const clipboardGuard = require("../desktop/clipboardGuard.cjs");

function rawHttpRequest(port: number, reqPath: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request(
      { hostname: "127.0.0.1", port, path: reqPath, method: "GET", headers },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => { body += c; });
        res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, body }));
      }
    );
    req.on("error", reject);
    req.end();
  });
}

import { requiresTotpChallenge, verifyUnlockState } from "../src/client/unlockPlan";
import { FIRESTORE_BATCH_SIZE, chunkArray, createVaultJob, updateVaultJobProgress, vaultJobPercent } from "../src/client/bulkVault";
import { expandRecurringEvent, type CalendarEvent } from "../src/client/calendar";
import { parsePhotonFeatures } from "../src/client/addressLookup";
import { collectDueNotifications } from "../src/client/notifications";
import { generateNetscapeBookmarksHtml, parseNetscapeBookmarksHtml } from "../src/client/bookmarks";
import { DEFAULT_SHORTCUTS, findShortcutConflict, formatKeyEvent, toElectronAccelerator } from "../src/client/shortcuts";
import { emptyEntry, type OpenItem } from "../src/client/types";

async function run() {
  let passed = 0;

  // 1. Real Admin Pinned Fingerprint verification
  {
    const liveAdminSpki =
      "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEApnb8jG8yC716Hag9aLS5JiaaHgd+Oyaimr84N9RTU1WSUSeSHvku7BkAR9SAq7pExTAK/RFHCAhKYCxUVDd7sthZYVdgDejrwNHF09AiVXQi7U8cSJhOdoF2C2jYEuRtkq+oJtcElUFyUQ9tO/tCSmFqrXiHIpeCM7aY3YiN7srEJfYGUE1I0zPMxqIgOlm+xfMWK38D8iEFaxqDS9BTABpgfz3mIEqMnSF7gdgPPnDE3HT81JIO+7hAIE+MBKWae4HPlQ4+UMHjzjdVbficCZoSfBufTtxBh6FbXej/nDHMHkY7jp68hlR+koffT3MrwI8N+qSDmUDZCtSmy9wD0aUtRHV8VlHTnq5LhxidGXxiS0I9a4evsxvWVmfb1W5ZeNh420+2E8Rd3Kmr0pBokthJnVX64ePAchpP4OTZiAcmO2fmO3YbYfnnEw9lR6E/Qzh8RokiGImT93LmmKUyYINnkc+GleGp6egKKd6ah6E4Eg6bh7ZRAZsFUp3S+JFzAgMBAAE=";
    const fp = await computePublicKeyFingerprint(liveAdminSpki);
    assert.equal(fp, PINNED_ADMIN_FINGERPRINT);
    const check = await verifyAdminPublicKeyPin(liveAdminSpki);
    assert.equal(check.matched, true);
    passed++;
    console.log("  [PASS] 1. Pinned admin SHA-256 fingerprint matches live owner@example.com SPKI");
  }

  // 2. Embedded Electron origin server (strict Host, strict CSP, X-Frame-Options: DENY, path traversal blocked)
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pm169-emb-"));
    fs.writeFileSync(path.join(tmpRoot, "index.html"), "<!doctype html><html><body>OK-PM169</body></html>");
    const srv = await embedded.startEmbeddedServer({ rootDir: tmpRoot, port: 0 });
    try {
      assert.match(srv.url, /^http:\/\/localhost:\d+$/);
      const ok = await rawHttpRequest(srv.port, "/", { host: `localhost:${srv.port}` });
      assert.equal(ok.status, 200);
      assert.ok(ok.body.includes("OK-PM169"));
      assert.equal(ok.headers["x-frame-options"], "DENY");
      assert.equal(ok.headers["x-content-type-options"], "nosniff");
      assert.ok(String(ok.headers["content-security-policy"] || "").includes("frame-ancestors 'none'"));

      // Bad Host header (DNS rebinding) -> 403
      const badHost = await rawHttpRequest(srv.port, "/", { host: "evil.example.com" });
      assert.equal(badHost.status, 403);

      // Path traversal -> 403
      const trav1 = await rawHttpRequest(srv.port, "/../etc/passwd", { host: `localhost:${srv.port}` });
      assert.equal(trav1.status, 403);
      const trav2 = await rawHttpRequest(srv.port, "/%2e%2e/%2e%2e/etc/passwd", { host: `localhost:${srv.port}` });
      assert.equal(trav2.status, 403);
    } finally {
      await srv.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
    passed++;
    console.log("  [PASS] 2. Embedded server enforces localhost origin, strict CSP, Host check, and blocks path traversal");
  }

  // 3. Bridge 6-digit manual pairing + mutual AES-256-GCM + HMAC + replay/tamper/lockout protection
  {
    assert.equal(bridgeCrypto.isValidBridgeHost("127.0.0.1:16945"), true);
    assert.equal(bridgeCrypto.isValidBridgeHost("localhost:16945"), true);
    assert.equal(bridgeCrypto.isValidBridgeHost("evil.com:16945"), false);

    const mgr = bridgeCrypto.createBridgePairingManager();
    const { code } = mgr.startPairing();
    assert.match(code, /^\d{6}$/);

    // Wrong code rejected
    const bad = mgr.finishPairing({ code: "000000", clientNonce: "client-nonce-1234567890" });
    if (code !== "000000") {
      assert.equal(bad.ok, false);
      assert.equal(bad.status, 401);
    }

    // Valid 6-digit code completes pairing & wraps 256-bit session key
    const clientNonce = crypto.randomBytes(16).toString("base64url");
    const paired = mgr.finishPairing({ code, clientNonce, clientLabel: "Chrome Test" });
    assert.equal(paired.ok, true);
    assert.equal(paired.status, 200);

    // Code is single-use
    const reuse = mgr.finishPairing({ code, clientNonce, clientLabel: "Replay" });
    assert.equal(reuse.ok, false);

    // Unwrap session key on client side
    const clientKey = mgr.unwrapClientSessionKey({
      code,
      clientNonce,
      serverNonce: paired.serverNonce,
      sessionId: paired.sessionId,
      wrappedSessionKey: paired.wrappedSessionKey,
    });
    assert.equal(clientKey.length, 32);

    // Mutual AES-256-GCM + HMAC request & response
    const reqEnv = bridgeCrypto.encryptBridgeMessage(
      clientKey,
      { action: "entries-for-origin", body: { origin: "https://example.com" } },
      { sessionId: paired.sessionId, direction: "c2s" }
    );
    const { session, payload } = mgr.decryptFromClient(reqEnv);
    assert.equal(payload.action, "entries-for-origin");

    // Replay of same nonce MUST fail
    assert.throws(() => mgr.decryptFromClient(reqEnv), /replay_detected/);

    // Tampered ciphertext MUST fail HMAC check
    const reqEnv2 = bridgeCrypto.encryptBridgeMessage(
      clientKey,
      { action: "status", body: {} },
      { sessionId: paired.sessionId, direction: "c2s" }
    );
    reqEnv2.ct = Buffer.from("tampered-data").toString("base64");
    assert.throws(() => mgr.decryptFromClient(reqEnv2), /hmac_mismatch/);

    // Server -> Client encrypted reply
    const replyEnv = mgr.encryptToClient(session, { ok: true, unlocked: true, entries: [] });
    const decryptedReply = bridgeCrypto.decryptBridgeMessage(clientKey, replyEnv, {
      expectedSessionId: paired.sessionId,
      expectedDirection: "s2c",
    });
    assert.equal(decryptedReply.unlocked, true);

    // 5 bad pairing attempts lock out pairing session
    const mgr2 = bridgeCrypto.createBridgePairingManager();
    const p2 = mgr2.startPairing();
    const wrong = p2.code === "999999" ? "111111" : "999999";
    for (let i = 0; i < 4; i++) {
      const r = mgr2.finishPairing({ code: wrong, clientNonce: "nonce-1234567890abcdef" });
      assert.equal(r.status, 401);
    }
    const fifth = mgr2.finishPairing({ code: wrong, clientNonce: "nonce-1234567890abcdef" });
    assert.equal(fifth.status, 429);

    passed++;
    console.log("  [PASS] 3. Bridge 6-digit pairing, mutual AES-256-GCM+HMAC, replay/tamper/lockout verified");
  }

  // 4. Native Messaging 4-byte LE framing round-trip
  {
    const m1 = { action: "status", payload: {} };
    const m2 = { action: "entries-for-origin", payload: { origin: "https://github.com" } };
    const combined = Buffer.concat([nativeHost.encodeNativeMessage(m1), nativeHost.encodeNativeMessage(m2)]);
    // Simulate split chunk delivery
    const part1 = combined.subarray(0, 10);
    const part2 = combined.subarray(10);
    const d1 = nativeHost.decodeNativeMessages(part1);
    assert.equal(d1.messages.length, 0);
    const d2 = nativeHost.decodeNativeMessages(Buffer.concat([d1.remaining, part2]));
    assert.equal(d2.messages.length, 2);
    assert.deepEqual(d2.messages[0], m1);
    assert.deepEqual(d2.messages[1], m2);
    assert.equal(d2.remaining.length, 0);
    passed++;
    console.log("  [PASS] 4. Native Messaging 4-byte LE framing round-trip (chunked multi-message) verified");
  }

  // 5. 6-copy GFS atomic offline backup rotation (40-day simulation) + 100% offline unlock round-trip
  {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "pm169-bak-"));
    try {
      const uid = "uid-offline-test-123";
      const email = "owner@example.com";
      const pin = "4829";
      const secretKey = (await generateSecretKey()).formatted;
      const vk = (await generateVaultKeyV2()).raw;

      const start = new Date("2026-10-01T12:00:00.000Z");
      for (let day = 0; day < 40; day++) {
        const dt = new Date(start.getTime() + day * 86400000);
        const env = await createSelfContainedOfflineBackup({
          uid,
          email,
          pin,
          secretKey,
          vaultKeyRaw32: vk,
          itemCount: day + 1,
          payload: {
            day,
            items: [{ id: `item-${day}`, data: { name: `Banka ${day}`, pass: `Sifre-${day}!` } }],
          },
        });
        offlineBackupDesk.saveRotatingBackup(tmpBase, email, env, dt);
      }

      const summary = offlineBackupDesk.listRotatingBackups(tmpBase, email);
      assert.equal(summary.totalCopies, 6);
      assert.equal(summary.dailyCount, 3);
      assert.equal(summary.weeklyCount, 2);
      assert.equal(summary.monthlyCount, 1);

      // Verify zero leftover .tmp files anywhere in backup directory
      // v1.2.18: the chosen backup folder holds one sub-folder per account (no extra «offline-backups» level).
      const bakRoot = tmpBase;
      const subdirs = fs.readdirSync(bakRoot).filter((d) => /^[0-9a-f]{24}$/.test(d));
      const allFiles = fs.readdirSync(path.join(bakRoot, subdirs[0]));
      assert.equal(allFiles.some((f) => f.includes(".tmp.")), false);
      assert.equal(allFiles.filter((f) => f.endsWith(".pm169bak.json")).length, 6);

      // 100% Offline Unlock from latest backup using ONLY PIN + Secret Key
      const latest = offlineBackupDesk.readLatestBackup(tmpBase, email);
      assert.ok(latest);
      assert.equal(latest.formatVersion, 2);
      assert.ok(latest.wrappedVaultKey?.ct);
      assert.ok(latest.kdfSalt);
      const opened = await unlockSelfContainedOfflineBackup<{ day: number; items: { id: string; data: { pass: string } }[] }>({
        backup: latest,
        pin,
        secretKey,
      });
      assert.equal(opened.payload.day, 39);
      assert.equal(opened.payload.items[0].data.pass, "Sifre-39!");

      // Wrong PIN MUST fail offline unlock
      await assert.rejects(
        () => unlockSelfContainedOfflineBackup({ backup: latest, pin: "9999", secretKey }),
        /OperationError|decrypt|wrong/i
      );
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
    passed++;
    console.log("  [PASS] 5. 6-copy GFS atomic rotation (3 daily + 2 weekly + 1 monthly) & 100% offline unlock verified");
  }

  // 6. Windows 11 Win+V clipboard exclusion flags + exact-match auto-clear
  {
    let text = "";
    const buffers: Record<string, Buffer> = {};
    const mockClipboard = {
      writeText: (t: string) => { text = t; },
      readText: () => text,
      clear: () => { text = ""; },
      writeBuffer: (fmt: string, buf: Buffer) => { buffers[fmt] = buf; },
    };

    const res = clipboardGuard.writeSecretToClipboard(mockClipboard, "TopSecret#169", "win32");
    assert.equal(res.winHistoryExcluded, true);
    assert.equal(text, "TopSecret#169");
    assert.deepEqual(buffers["CanIncludeInClipboardHistory"], Buffer.from([0, 0, 0, 0]));
    assert.deepEqual(buffers["CanUploadToCloudClipboard"], Buffer.from([0, 0, 0, 0]));
    assert.deepEqual(buffers["ExcludeClipboardContentFromMonitorProcessing"], Buffer.from([1, 0, 0, 0]));

    // User copies unrelated text -> auto-clear MUST NOT wipe it
    text = "Unrelated User Note";
    const c1 = clipboardGuard.clearClipboardIfExactMatch(mockClipboard, "TopSecret#169");
    assert.equal(c1.cleared, false);
    assert.equal(text, "Unrelated User Note");

    // Clipboard still holds secret -> auto-clear wipes it
    text = "TopSecret#169";
    const c2 = clipboardGuard.clearClipboardIfExactMatch(mockClipboard, "TopSecret#169");
    assert.equal(c2.cleared, true);
    assert.equal(text, "");

    // Real Windows Electron behavior: writeBuffer calls EmptyClipboard() and wipes CF_UNICODETEXT.
    // writeSecretToClipboard MUST detect the clobber and restore the exact text so Ctrl+V works!
    let winText = "";
    const clobberingWinClipboard = {
      writeText: (t: string) => { winText = t; },
      readText: () => winText,
      clear: () => { winText = ""; },
      writeBuffer: () => { winText = ""; },
    };
    const resWin = clipboardGuard.writeSecretToClipboard(clobberingWinClipboard, "MyPass!2026", "win32");
    assert.equal(resWin.ok, true);
    assert.equal(winText, "MyPass!2026", "writeBuffer clobber must be detected and text restored");
    assert.equal(clobberingWinClipboard.readText(), "MyPass!2026");
    passed++;
    console.log("  [PASS] 6. Windows 11 Win+V clipboard exclusion flags & exact-match auto-clear verified");
  }

  // 7. Update banner policy (real .exe loop fix: live latest.json still v1.1.7)
  {
    const localBuildId = "v1.2.0-LOCAL";
    const remoteOldBuild = "v1.1.7-20261219T223242Z";
    // Desktop embedded app: never a web-reload banner, whatever the remote says
    for (const remoteVersion of ["1.1.7", "1.2.0", "1.2.1", "2.0.0"]) {
      assert.equal(shouldShowWebReloadBanner({ isDesktop: true, remoteVersion, currentVersion: "1.2.0", remoteBuildId: "other-build", localBuildId }), false);
    }
    // Older remote version: never any banner (strict semver)
    assert.equal(compareSemver("1.1.7", "1.2.0") < 0, true);
    assert.equal(compareSemver("1.2.0", "1.2.0"), 0);
    assert.equal(compareSemver("1.10.0", "1.9.9") > 0, true);
    assert.equal(compareSemver("v1.2.1", "1.2.0") > 0, true);
    assert.equal(shouldShowWebReloadBanner({ isDesktop: false, remoteVersion: "1.1.7", currentVersion: "1.2.0", remoteBuildId: remoteOldBuild, localBuildId }), false);
    assert.equal(shouldShowWebReloadBanner({ isDesktop: true, remoteVersion: "1.1.7", currentVersion: "1.2.0", remoteBuildId: remoteOldBuild, localBuildId }), false);
    // Web: same version, different build -> reload banner
    assert.equal(shouldShowWebReloadBanner({ isDesktop: false, remoteVersion: "1.2.0", currentVersion: "1.2.0", remoteBuildId: "v1.2.0-NEW", localBuildId }), true);
    assert.equal(shouldShowWebReloadBanner({ isDesktop: false, remoteVersion: "1.2.0", currentVersion: "1.2.0", remoteBuildId: localBuildId, localBuildId }), false);
    // Web: newer version -> banner
    assert.equal(shouldShowWebReloadBanner({ isDesktop: false, remoteVersion: "1.2.1", currentVersion: "1.2.0", remoteBuildId: "v1.2.1-X", localBuildId }), true);
    // Desktop detection: bridge, pm169Desktop, Electron UA, loopback origins
    assert.equal(isEmbeddedDesktopRuntime({ hasDesktopBridge: true, hostname: "your-firebase-project.web.app" }), true);
    assert.equal(isEmbeddedDesktopRuntime({ hasPm169Desktop: true, hostname: "your-firebase-project.web.app" }), true);
    assert.equal(isEmbeddedDesktopRuntime({ hostname: "localhost", protocol: "http:" }), true);
    assert.equal(isEmbeddedDesktopRuntime({ hostname: "127.0.0.1", protocol: "http:" }), true);
    assert.equal(isEmbeddedDesktopRuntime({ hostname: "your-firebase-project.web.app", protocol: "https:", userAgent: "Mozilla/5.0 Chrome/134" }), false);
    // Desktop packaged update: only strictly newer remote versions
    assert.equal(shouldShowDesktopUpdateBanner({ isDesktop: true, desktopUpdate: true, remoteVersion: "1.1.7", currentVersion: "1.2.0" }), false);
    assert.equal(shouldShowDesktopUpdateBanner({ isDesktop: true, desktopUpdate: false, remoteVersion: "1.1.7", currentVersion: "1.2.0" }), false);
    assert.equal(shouldShowDesktopUpdateBanner({ isDesktop: true, desktopUpdate: true, remoteVersion: "1.2.1", currentVersion: "1.2.0" }), true);
    // desktop/updater.cjs strict newer(): remote must be > current
    const updaterSrc = fs.readFileSync(path.join(process.cwd(), "desktop", "updater.cjs"), "utf8");
    const newerFn = new Function(`${updaterSrc.slice(updaterSrc.indexOf("function newer("), updaterSrc.indexOf("async function readManifest"))}; return newer;`)() as (a: string, b: string) => boolean;
    assert.equal(newerFn("1.1.7", "1.2.0"), false);
    assert.equal(newerFn("1.2.0", "1.2.0"), false);
    assert.equal(newerFn("1.2.1", "1.2.0"), true);
    passed++;
    console.log("  [PASS] 7. Update banner policy: desktop never shows web reload; older remote (1.1.7 < 1.2.0) never shows any banner; updater.cjs strict newer()");
  }


  {
    type Row = { accountId: string; source: string; user: { email: string }; pendingTotp: boolean; locked: boolean };
    const make = (email: string): Row => ({ accountId: email, source: "local", user: { email }, pendingTotp: true, locked: true });
    const email = "owner@example.com";
    // Old behaviour: patch() over an empty list drops the account.
    const oldPatch: Row[] = ([] as Row[]).map((row) => row);
    assert.equal(oldPatch.length, 0);
    const fresh = upsertPendingTotpAccount<Row>([], email, (row) => ({ ...row, pendingTotp: true }), () => make(email));
    assert.equal(fresh.length, 1);
    assert.equal(fresh[0].pendingTotp, true);
    assert.equal(accountPresent(fresh, email), true);
    const existing: Row[] = [{ ...make(email), pendingTotp: false, locked: true }, make("other@example.com")];
    const updated = upsertPendingTotpAccount<Row>(existing, email, (row) => ({ ...row, pendingTotp: true }), () => make(email));
    assert.equal(updated.length, 2);
    assert.equal(updated[0].pendingTotp, true);
    assert.equal(accountPresent([], email), false);
    const state = fs.readFileSync(path.join(process.cwd(), "src/ui/state.tsx"), "utf8");
    assert.ok(state.includes("upsertPendingTotpAccount<Account>("), "decryptAccount must upsert pendingTotp accounts");
    assert.ok(!/if \(secrets\.totpEnabled && !skipTotp\) \{\s*patch\(/.test(state), "pendingTotp branch must not use patch()");
    assert.ok(state.includes("assertAccountAdded(email);"), "unlockGoogle must refuse to clear onboarding without the account");
    assert.ok(state.includes("async function unlockGoogle(password: string, bio = false)"));
    const app = fs.readFileSync(path.join(process.cwd(), "src/ui/App.tsx"), "utf8");
    assert.ok(app.includes("v.unlockGoogle(password, bio)"), "OnboardingScreen must pass the Windows Hello checkbox");
    assert.ok(app.includes("account.pendingTotp"), "locked view must auto-open TOTP modal");
    passed++;
    console.log("  [PASS] 8. First-run pendingTotp upsert never drops the account when accounts is empty; onboarding guard + bio wiring present");
  }

  {
    assert.equal(webAuthnRpId("localhost"), "localhost");
    assert.equal(new URL("http://localhost:16948/").hostname, "localhost");
    const bridge = fs.readFileSync(path.join(process.cwd(), "src/native/bridge.ts"), "utf8");
    const enroll = bridge.slice(bridge.indexOf("export async function enrollBiometric"), bridge.indexOf("export async function verifyBiometric"));
    assert.ok(enroll.includes("id: window.location.hostname"), "enrollBiometric rp.id must be the page host");
    assert.ok(!/rp:\s*\{[^}]*web\.app/.test(bridge), "WebAuthn rp.id must not be hardcoded to the live host");
    assert.ok(!/rpId:\s*"[^"]*web\.app"/.test(bridge));
    passed++;
    console.log('  [PASS] 9. WebAuthn RP ID resolves to "localhost" on http://localhost:16948 (not your-firebase-project.web.app)');
  }
  {
    // 10. Regression test for t124u: silent unlock loop on LockedVaultScreen when blobs/settings has TOTP or empty totpSecret
    assert.equal(requiresTotpChallenge({ totpEnabled: true, totpSecret: "" }), false, "empty totpSecret must not trap user in 2FA gate");
    assert.equal(requiresTotpChallenge({ totpEnabled: true, totpSecret: "   " }), false);
    assert.equal(requiresTotpChallenge({ totpEnabled: false, totpSecret: "JBSWY3DPEHPK3PXP" }), false);
    assert.equal(requiresTotpChallenge({ totpEnabled: true, totpSecret: "JBSWY3DPEHPK3PXP" }), true);
    assert.equal(requiresTotpChallenge({ totpEnabled: true, totpSecret: "JBSWY3DPEHPK3PXP" }, true), false, "skipTotp must bypass 2FA");

    assert.equal(verifyUnlockState(null), "failed");
    assert.equal(verifyUnlockState({ locked: true, pendingTotp: false }), "failed");
    assert.equal(verifyUnlockState({ locked: true, pendingTotp: true }), "pending_totp");
    assert.equal(verifyUnlockState({ locked: false, pendingTotp: false }), "unlocked");

    const state = fs.readFileSync(path.join(process.cwd(), "src/ui/state.tsx"), "utf8");
    const app = fs.readFileSync(path.join(process.cwd(), "src/ui/App.tsx"), "utf8");
    assert.ok(state.includes("if (requiresTotpChallenge(secrets, skipTotp || isTrusted2faDevice(user.email)))"), "decryptAccount must use requiresTotpChallenge");
    assert.ok(state.includes('throw new ApiError(401, "invalid_totp")'), "confirmTotp must throw on invalid/empty 2FA code");
    assert.ok(state.includes('throw new ApiError(500, "unlock_state_failed")'), "unlockPassword must enforce post-condition");
    assert.ok(state.includes("pendingBioEmailRef.current = email"), "unlockGoogle must defer Windows Hello when waitingTotp");
    assert.ok(app.includes("onBeforeUnlock={() => setTotpDismissed(null)}"), "LockedVaultScreen must clear totpDismissed on unlock attempt");
    assert.ok(app.includes('data-testid="pending-totp-banner"'), "LockedVaultScreen must surface pending 2FA banner");
    assert.ok(app.includes('data-testid="totp-modal"'), "UnlockModal must render interactive TOTP form with inline error");
    assert.ok(!app.includes("v.confirmTotp(email, totp).then(onClose)"), "UnlockModal must not blindly close on confirmTotp");
    assert.ok(app.includes("disabled={!secret.trim()}"), "TwoFactor must prevent saving an empty TOTP secret");
    passed++;
    console.log("  [PASS] 10. LockedVaultScreen never loops silently on 2FA/empty-secret blobs; confirmTotp throws & preserves modal; deferred Windows Hello wired");
  }
  {
    // 11. v1.2.1: Firestore writeBatch chunking (1480 -> 4 chunks of 400/400/400/280), global vaultJob lifecycle, biometric active status card
    assert.equal(FIRESTORE_BATCH_SIZE, 400);
    const items1480 = Array.from({ length: 1480 }, (_, i) => `item-${i}`);
    const chunks = chunkArray(items1480, FIRESTORE_BATCH_SIZE);
    assert.equal(chunks.length, 4, "1,480 items must split into 4 batches of max 400");
    assert.deepEqual(chunks.map((c) => c.length), [400, 400, 400, 280]);
    assert.deepEqual(chunkArray([], 400), []);

    const job = createVaultJob("clear", "user@example.com", 1480, "Kasa temizleniyor... 0 / 1480");
    assert.equal(job.done, 0);
    assert.equal(job.total, 1480);
    assert.equal(vaultJobPercent(job), 0);
    const mid = updateVaultJobProgress(job, job.id, 800, 1480, "Kasa temizleniyor... 800 / 1480");
    assert.ok(mid);
    assert.equal(mid.done, 800);
    assert.equal(vaultJobPercent(mid), 54);
    // Mismatched job id must not mutate active job
    assert.equal(updateVaultJobProgress(mid, "other-id", 10, 10)?.done, 800);
    const done = updateVaultJobProgress(mid, job.id, 1480, 1480);
    assert.equal(vaultJobPercent(done!), 100);

    const fb = fs.readFileSync(path.join(process.cwd(), "src/lib/firebaseVault.ts"), "utf8");
    const state = fs.readFileSync(path.join(process.cwd(), "src/ui/state.tsx"), "utf8");
    const app = fs.readFileSync(path.join(process.cwd(), "src/ui/App.tsx"), "utf8");
    assert.ok(fb.includes("export async function bulkDeleteItems("), "firebaseVault must export bulkDeleteItems");
    assert.ok(fb.includes("export async function bulkUpsertItems("), "firebaseVault must export bulkUpsertItems");
    assert.ok(fb.includes("writeBatch(session.db)"), "bulk helpers must use Firestore writeBatch");
    assert.ok(state.includes("vaultJob: VaultJob | null;"), "VaultContext must expose global vaultJob");
    assert.ok(state.includes("endVaultJob(job.id);"), "vaultJob must always clear in finally");
    assert.ok(state.includes("async function disableBiometric("), "state must expose disableBiometric");
    assert.ok(app.includes('data-testid="vault-job-banner"'), "Shell must render global VaultJobBanner");
    assert.ok(app.includes('data-testid="biometric-settings-card"'), "Settings must render BiometricSettingsRow with live status");
    assert.ok(app.includes('data-testid="biometric-status-badge"'), "Biometric card must render Active/Off status badge");
    passed++;
    console.log("  [PASS] 11. v1.2.1 bulk writeBatch chunking (1480 -> 4 batches), global vaultJob lifecycle, and Biometric active status badge");
  }
  {
    // 12. v1.2.1 Calendar recurrence expansion, Photon address parser, due notifications, Windows native Notification IPC, Photon CSP, context-aware + Add
    const dailyEv: CalendarEvent = { id: "c1", date: "2026-12-01", title: "Standup", kind: "custom", recurrence: "daily", interval: 1, recurrenceEndType: "count", recurrenceCount: 4 };
    assert.deepEqual(expandRecurringEvent(dailyEv, "2026-12-01", "2026-12-31").map((e) => e.date), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);

    const weekdayEv: CalendarEvent = { id: "c2", date: "2026-12-04", title: "Work", kind: "custom", recurrence: "weekdays", recurrenceEndType: "until", recurrenceUntil: "2026-12-08" };
    // Dec 4 = Fri, Dec 5/6 = Sat/Sun skipped, Dec 7 = Mon, Dec 8 = Tue
    assert.deepEqual(expandRecurringEvent(weekdayEv, "2026-12-01", "2026-12-31").map((e) => e.date), ["2026-12-04", "2026-12-07", "2026-12-08"]);

    const weeklyEv: CalendarEvent = { id: "c3", date: "2026-12-01", title: "Sync", kind: "custom", recurrence: "weekly", interval: 2, recurrenceEndType: "never" };
    assert.deepEqual(expandRecurringEvent(weeklyEv, "2026-12-01", "2026-12-31").map((e) => e.date), ["2026-12-01", "2026-12-15", "2026-12-29"]);

    const monthlyEv: CalendarEvent = { id: "c4", date: "2026-01-31", title: "Bill", kind: "custom", recurrence: "monthly", interval: 1, recurrenceEndType: "count", recurrenceCount: 3 };
    assert.deepEqual(expandRecurringEvent(monthlyEv, "2026-01-01", "2026-04-30").map((e) => e.date), ["2026-01-31", "2026-02-28", "2026-03-31"]);

    const parsedAddr = parsePhotonFeatures([
      { properties: { street: "Bağdat Caddesi", housenumber: "120", district: "Caddebostan", county: "Kadıköy", city: "İstanbul", postcode: "34728", country: "Türkiye" } },
    ]);
    assert.equal(parsedAddr.length, 1);
    assert.equal(parsedAddr[0].address, "Bağdat Caddesi 120, Caddebostan");
    assert.equal(parsedAddr[0].city, "İstanbul");
    assert.equal(parsedAddr[0].zip, "34728");
    assert.equal(parsedAddr[0].country, "Türkiye");

    const calData = emptyEntry("memo");
    calData.template = "calendar";
    calData.name = "Domain Yenileme";
    calData.fields = { eventDate: "2026-12-20", allDay: "false", startTime: "10:00", leadTime: "1h", recurrence: "none" };
    const docData = emptyEntry("document");
    docData.name = "Pasaport";
    docData.fields = { expiresOn: "2026-12-27" }; // 7 days from Dec 20
    const mockItems: { item: OpenItem; accountId: string }[] = [
      { accountId: "a@b.com", item: { id: "ev1", teamId: null, data: calData, expiresOn: null, createdBy: "a@b.com", updatedBy: "a@b.com", createdAt: null, updatedAt: null, deletedAt: null, iv: "", ct: "", wraps: {}, revision: 1, acl: [], aesKey: {} as CryptoKey, ownerEmail: "a@b.com", via: [] } },
      { accountId: "a@b.com", item: { id: "doc1", teamId: null, data: docData, expiresOn: null, createdBy: "a@b.com", updatedBy: "a@b.com", createdAt: null, updatedAt: null, deletedAt: null, iv: "", ct: "", wraps: {}, revision: 1, acl: [], aesKey: {} as CryptoKey, ownerEmail: "a@b.com", via: [] } },
    ];
    const due = collectDueNotifications(mockItems, [], new Date(2026, 11, 20, 9, 15, 0), "tr");
    assert.equal(due.length, 2, "Should trigger 1h-before calendar reminder + 7-day document expiry milestone");
    assert.ok(due.some((d) => d.title.includes("Domain Yenileme")));
    assert.ok(due.some((d) => d.title.includes("Pasaport")));

    const mainJs = fs.readFileSync(path.join(process.cwd(), "desktop/main.cjs"), "utf8");
    const embJs = fs.readFileSync(path.join(process.cwd(), "desktop/embeddedServer.cjs"), "utf8");
    const fbJson = fs.readFileSync(path.join(process.cwd(), "firebase.json"), "utf8");
    assert.ok(mainJs.includes('setAppUserModelId("com.onaltiyadokuz.passwordmanager")'), "main.cjs must set Windows AppUserModelId");
    assert.ok(mainJs.includes('ipcMain.handle("desktop:notify"'), "main.cjs must register desktop:notify IPC");
    assert.ok(embJs.includes("https://photon.komoot.io"), "embeddedServer CSP must allow photon.komoot.io");
    assert.ok(fbJson.includes("https://photon.komoot.io"), "firebase.json CSP must allow photon.komoot.io");
    passed++;
    console.log("  [PASS] 12. v1.2.1 Calendar recurrence, Photon address lookup, due notifications, Windows native Notification IPC, and CSP");
  }
  {
    // 13. v1.2.1 Netscape HTML bookmarks round-trip (Safari/Chrome/Edge/Opera/Brave), desktop bookmarks IPC, Light Theme sidebar contrast
    const sampleBms = [
      { name: "169 Studio", url: "https://example.com", folder: "Work" },
      { name: "GitHub", url: "https://github.com", folder: "" },
    ];
    const html = generateNetscapeBookmarksHtml(sampleBms);
    assert.ok(html.includes("NETSCAPE-Bookmark-file-1"));
    const parsed = parseNetscapeBookmarksHtml(html);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].url, "https://github.com");
    assert.equal(parsed[1].url, "https://example.com");
    assert.ok(parsed[1].folder?.includes("Work"));

    const mainJs = fs.readFileSync(path.join(process.cwd(), "desktop/main.cjs"), "utf8");
    assert.ok(mainJs.includes('ipcMain.handle("desktop:detect-browsers"'));
    assert.ok(mainJs.includes('ipcMain.handle("desktop:import-bookmarks"'));
    assert.ok(mainJs.includes('ipcMain.handle("desktop:export-bookmarks"'));
    const css = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    assert.ok(css.includes('html[data-theme="light"] .sidebar .navbtn'));
    passed++;
    console.log("  [PASS] 13. v1.2.1 Netscape HTML bookmarks round-trip, desktop bookmarks IPC, and Light Theme sidebar contrast");
  }
  {
    // 14. v1.2.1 Customizable keyboard shortcuts & Electron live globalShortcut IPC
    assert.equal(formatKeyEvent({ ctrlKey: true, metaKey: false, altKey: true, shiftKey: false, key: "f" }), "Ctrl+Alt+F");
    assert.equal(formatKeyEvent({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, key: "a" }), null);
    assert.equal(toElectronAccelerator("Ctrl+Shift+L"), "CommandOrControl+Shift+L");
    assert.equal(findShortcutConflict(DEFAULT_SHORTCUTS, "appSearch", "Ctrl+G"), "appGenerator");
    assert.equal(findShortcutConflict(DEFAULT_SHORTCUTS, "appSearch", "Ctrl+Alt+F"), null);
    const mainJs = fs.readFileSync(path.join(process.cwd(), "desktop/main.cjs"), "utf8");
    assert.ok(mainJs.includes('ipcMain.handle("desktop:set-shortcuts"'));
    passed++;
    console.log("  [PASS] 14. v1.2.1 Customizable keyboard shortcuts (capture, conflict detection, Electron set-shortcuts IPC)");
  }
  {
    // 15. v1.2.2 Windows Hello unlock skips 2FA; silent-update relaunch without PowerShell
    const totpSecrets = { totpEnabled: true, totpSecret: "JBSWY3DPEHPK3PXP" } as any;
    assert.equal(requiresTotpChallenge(totpSecrets, false), true);
    assert.equal(requiresTotpChallenge(totpSecrets, true), false);
    const stateSrc = fs.readFileSync(path.join(process.cwd(), "src/ui/state.tsx"), "utf8");
    const bioStart = stateSrc.indexOf("async function unlockBiometric(");
    const bioEnd = stateSrc.indexOf("async function confirmTotp(", bioStart);
    const bioSrc = stateSrc.slice(bioStart, bioEnd);
    const bioDecrypts = bioSrc.match(/await decryptAccount\([^;]*\);/g) || [];
    assert.ok(bioDecrypts.length >= 1);
    for (const call of bioDecrypts) assert.match(call, /,\s*true\s*\);$/);
    const updaterSrc122 = fs.readFileSync(path.join(process.cwd(), "desktop", "updater.cjs"), "utf8");
    assert.ok(!/powershell/i.test(updaterSrc122));
    assert.ok(updaterSrc122.includes('spawn(dest, ["/S", "--updated"]'));
    const nsh = fs.readFileSync(path.join(process.cwd(), "desktop", "installer.nsh"), "utf8");
    assert.match(nsh, /\$\{If\} \$\{Silent\}[\s\S]*StdUtils.ExecShellAsUser[\s\S]*\$\{EndIf\}/);
    assert.ok(!/--force-run/.test(updaterSrc122));
    // v1.2.7: must match the version being released (package.json), never a stale literal.
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")).version;
    assert.match(pkgVersion, /^1\.2\.\d+$/);
    assert.ok(Number(pkgVersion.split(".")[2]) >= 6);
    passed++;
    console.log("  [PASS] 15. v1.2.2 Windows Hello unlock passes skipTotp=true (no 2FA prompt); updater.cjs PowerShell-free; NSIS silent install relaunches app via StartApp");
  }
  {
    // 16. v1.2.2 Trusted-device 2FA: 6-digit code only on a brand-new device, never on trusted-device PIN / Hello unlocks
    const st = fs.readFileSync(path.join(process.cwd(), "src/ui/state.tsx"), "utf8");
    assert.ok(st.includes('const TRUSTED_2FA_PREFIX = "pm169.trusted2fa."'));
    assert.ok(st.includes("requiresTotpChallenge(secrets, skipTotp || isTrusted2faDevice(user.email))"));
    const dec = st.slice(st.indexOf("async function decryptAccount("));
    assert.ok(dec.indexOf("markTrusted2faDevice(user.email);") > 0 && dec.indexOf("markTrusted2faDevice(user.email);") < dec.indexOf("async function ensureEmailRecovery"));
    const bio = st.slice(st.indexOf("async function unlockBiometric("), st.indexOf("async function confirmTotp("));
    assert.ok(bio.includes("markTrusted2faDevice("));
    const create = st.slice(st.indexOf("async function createVault("), st.indexOf("\n  async function ", st.indexOf("async function createVault(") + 10));
    assert.ok(create.includes("markTrusted2faDevice(email)"));
    const out = st.slice(st.indexOf("async function logout(id: string)"), st.indexOf("async function unlockPassword("));
    assert.ok(out.includes("clearTrusted2faDevice("));
    // Simulate the rule with an in-memory storage
    const store = new Map<string, string>();
    const key = (e: string) => `pm169.trusted2fa.${e.trim().toLowerCase()}`;
    const trusted = (e: string) => store.get(key(e)) === "1";
    const secrets = { totpEnabled: true, totpSecret: "JBSWY3DPEHPK3PXP" } as any;
    const email = "owner@example.com";
    assert.equal(requiresTotpChallenge(secrets, false || trusted(email)), true, "new device asks 2FA");
    store.set(key(email), "1"); // confirmTotp / Hello / createVault succeeded
    assert.equal(requiresTotpChallenge(secrets, false || trusted(email)), false, "trusted device PIN unlock is 1 step");
    assert.equal(requiresTotpChallenge(secrets, true || trusted("other@example.com")), false, "Hello always skips");
    store.delete(key(email)); // logout / remove account
    assert.equal(requiresTotpChallenge(secrets, false || trusted(email)), true, "after sign-out 2FA asked once again");
    passed++;
    console.log("  [PASS] 16. v1.2.2 Trusted-device 2FA: new device asks 6-digit code once; trusted device PIN / Windows Hello unlock skips it; sign-out clears trust");
  }
  {
    // 17. v1.2.3 Polish: clean import labels, Google S2 favicons + CSP, Bank currency, Categories (no purple), Expiry modal, sticky footer, quick copy, SecurityDashboard Ignore
    for (const fmt of IMPORT_FORMATS) {
      const lbl = IMPORT_FORMAT_LABELS[fmt];
      assert.ok(lbl && lbl.tr.length > fmt.length && lbl.en.length > fmt.length, `missing label for ${fmt}`);
      assert.notEqual(lbl.tr.toLowerCase(), fmt);
    }
    assert.equal(extractFaviconHost("https://www.github.com/login"), "github.com");
    assert.equal(extractFaviconHost("android://com.app"), null);
    assert.equal(extractFaviconHost("ios://com.app"), null);
    assert.equal(extractFaviconHost("http://localhost:3000"), null);
    assert.equal(extractFaviconHost("http://192.168.1.1"), null);
    assert.equal(faviconUrlFor("https://netflix.com"), "https://www.google.com/s2/favicons?domain=netflix.com&sz=64");
    for (const rel of ["firebase.json", "desktop/embeddedServer.cjs", "middleware.ts"]) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.ok(src.includes("https://www.google.com") && src.includes("https://*.gstatic.com"), `CSP missing favicon hosts in ${rel}`);
    }
    assert.ok(BANK_CURRENCIES.some((c) => c.code === "TRY") && BANK_CURRENCIES.some((c) => c.code === "USD") && BANK_CURRENCIES.some((c) => c.code === "EUR"));
    assert.ok(BANK_ACCOUNT_TYPES.some((t) => t.id === "vadesiz") && BANK_ACCOUNT_TYPES.some((t) => t.id === "doviz"));
    assert.ok(CATEGORY_COLORS.length >= 6 && CATEGORY_COLORS.every((c) => !/purple|violet/i.test(c.id + c.en + c.tr)));
    assert.ok(EXPIRY_CATEGORIES.length >= 6);
    assert.equal(isExpiryReminderEntry({ kind: "memo", template: "expiry" }), true);
    assert.equal(isExpiryReminderEntry({ kind: "web", template: "" }), false);
    const i18nSrc = fs.readFileSync(path.join(process.cwd(), "src/i18n.ts"), "utf8");
    assert.ok(!i18nSrc.includes("TOTP / otpauth"), "i18n must not expose raw TOTP / otpauth");
    const appSrc = fs.readFileSync(path.join(process.cwd(), "src/ui/App.tsx"), "utf8");
    assert.ok(appSrc.includes("modal-foot-sticky") && appSrc.includes("ExpiryReminderModal") && appSrc.includes("CategorySidebarSection"));
    assert.ok(appSrc.includes("quick-copy-user") && appSrc.includes("quick-copy-pass") && appSrc.includes("quick-copy-iban"));
    assert.ok(!appSrc.includes('v.t("item.safe")') && !appSrc.includes('v.t("item.emergency")'), "EditorModal must not show safe/emergency checkboxes");
    const secSrc = fs.readFileSync(path.join(process.cwd(), "src/ui/SecurityDashboard.tsx"), "utf8");
    assert.ok(secSrc.includes('L("Yoksay", "Ignore")'));
    passed++;
    console.log("  [PASS] 17. v1.2.3 All 9 UX/Polish features verified (labels, favicons+CSP, Bank currency, Categories, Expiry modal, sticky footer, quick copy, Ignore)");
  }
  console.log(`\nAll ${passed}/17 Phase 2 unit tests passed!`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
