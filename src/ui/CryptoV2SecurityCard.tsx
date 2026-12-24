"use client";

import { useEffect, useState } from "react";
import { KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { computePublicKeyFingerprint, DEFAULT_ADMIN_EMAIL, getTrustedAdminFingerprint, normalizeFingerprint, PINNED_ADMIN_FINGERPRINT } from "@/client/emergencyKit";
import {
  defaultSaveLocalV1Backup,
  executeSafeV1ToV2Migration,
  prepareV2Upgrade,
  type MigrationV2Adapters,
  type PreparedV2Upgrade,
} from "@/client/migrationV2";
import {
  getRememberDevicePreference,
  isDesktopEnvironment,
  setRememberDevicePreference,
} from "@/client/secretKey";
import type { VaultUserV2Doc } from "@/client/cryptoV2";
import { EmergencyKitModal } from "@/ui/EmergencyKitModal";
import { useVault, type Account } from "@/ui/state";

export function CryptoV2SecurityCard({ account }: { account: Account }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const desktop = isDesktopEnvironment();
  const email = account.user.email;

  const [fingerprint, setFingerprint] = useState<string>("");
  // null = not known yet (still reading, or offline)
  const [emailRecoveryOn, setEmailRecoveryOn] = useState<boolean | null>(account.source === "local" ? null : false);
  const [emailRecoveryBusy, setEmailRecoveryBusy] = useState<boolean>(false);
  const [rememberDevice, setRememberDevice] = useState<boolean>(() => getRememberDevicePreference(email));
  const [v2Done, setV2Done] = useState<boolean>(account.user.secretKeyVersion === 2);
  const [newPin, setNewPin] = useState<string>("");
  const [prepared, setPrepared] = useState<PreparedV2Upgrade | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>("");

  useEffect(() => {
    let alive = true;
    setRememberDevice(getRememberDevicePreference(email));
    if (account.user.publicKey) {
      void computePublicKeyFingerprint(account.user.publicKey)
        .then((fp) => { if (alive) setFingerprint(fp); })
        .catch(() => { if (alive) setFingerprint(""); });
    }
    return () => { alive = false; };
  }, [email, account.user.publicKey]);

  // v1.2.51: show what is really stored; the switch used to say «off» even when the recovery copy existed.
  useEffect(() => {
    if (account.source !== "local") return;
    let alive = true;
    setEmailRecoveryOn(null);
    void import("@/lib/firebaseVault")
      .then(({ readEmailRecovery }) => readEmailRecovery(email))
      .then((copy) => { if (alive) setEmailRecoveryOn(Boolean(copy)); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [email, account.source]);

  async function startUpgrade() {
    if (!account.privateKey) {
      v.setToast({ text: en ? "Unlock your vault first." : "Önce kasanı açmalısın.", tone: "error" });
      return;
    }
    // v1.2.48: no default PIN ("1234" was filled in when the box was left empty).
    const pinToUse = newPin.trim();
    if (pinToUse.length < 6) {
      v.setToast({ text: en ? "Vault password must be at least 6 characters." : "Kasa şifresi en az 6 karakter olmalı.", tone: "error" });
      return;
    }
    setBusy(true);
    setStatusMsg("");
    try {
      const { getCurrentFirebaseUid } = await import("@/lib/firebaseVault");
      const uid = (await getCurrentFirebaseUid(email)) || account.user.id || `uid-${email}`;
      const pinnedFp = getTrustedAdminFingerprint();
      let adminSpki = account.user.publicKey || null;
      let expectedFp = fingerprint || pinnedFp;
      if (account.source !== "demo" && email.toLowerCase() === DEFAULT_ADMIN_EMAIL && account.user.publicKey) {
        if (normalizeFingerprint(fingerprint) === normalizeFingerprint(PINNED_ADMIN_FINGERPRINT)) {
          expectedFp = PINNED_ADMIN_FINGERPRINT;
        }
      }
      const prep = await prepareV2Upgrade({
        uid,
        email,
        adminPublicKeySpki: adminSpki,
        adminPinnedFingerprint: expectedFp,
      });
      setPrepared(prep);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "upgrade_prepare_failed";
      v.setToast({ text: msg, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function confirmUpgrade() {
    if (!prepared || !account.privateKey) return;
    setBusy(true);
    try {
      const pinToUse = newPin.trim();
      if (pinToUse.length < 6) { setBusy(false); return; }
      let adapters: MigrationV2Adapters;
      if (account.source === "demo") {
        let memDoc: VaultUserV2Doc | null = null;
        adapters = {
          saveLocalV1Backup: defaultSaveLocalV1Backup,
          writeVaultUserV2: async (_uid, doc) => { memDoc = doc; },
          readVaultUserV2: async () => memDoc,
          deleteOldEmailRecovery: async () => undefined,
        };
      } else {
        const { deleteEmailRecovery, readVaultUserV2, writeVaultUserV2 } = await import("@/lib/firebaseVault");
        adapters = {
          saveLocalV1Backup: defaultSaveLocalV1Backup,
          writeVaultUserV2,
          readVaultUserV2: (uid) => readVaultUserV2(uid, email),
          deleteOldEmailRecovery: deleteEmailRecovery,
        };
      }

      const result = await executeSafeV1ToV2Migration({
        prepared,
        newPin: pinToUse,
        rsaPrivateKey: account.privateKey,
        publicKeySpki: account.user.publicKey,
        v1BackupSnapshot: {
          email,
          itemCount: account.items.length,
          exportedAt: new Date().toISOString(),
        },
        emergencyKitConfirmed: true,
        rememberDevice,
        adapters,
      });

      if (!result.ok) {
        setStatusMsg(`${en ? "Migration aborted safely at" : "Geçiş güvenle durduruldu"} (${result.stage}): ${result.error}`);
        v.setToast({ text: result.error, tone: "error" });
        return;
      }

      setV2Done(true);
      setPrepared(null);
      setNewPin("");
      setEmailRecoveryOn(false);
      setStatusMsg(
        en
          ? "Crypto v2 upgrade verified (round-trip passed) and old email recovery removed."
          : "Güçlü şifrelemeye geçildi ve kontrol edildi; eski e-posta ile kurtarma kaldırıldı."
      );
      v.setToast({
        text: en ? "Crypto v2 active!" : "Güçlü şifreleme açıldı!",
        tone: "ok",
      });
    } finally {
      setBusy(false);
    }
  }

  async function toggleEmailRecovery(next: boolean) {
    if (next) {
      const ok = window.confirm(
        en
          ? "Warning: Enabling email recovery lowers your vault security to your email account security. Continue?"
          : "Uyarı: E-postayla sıfırlama açıldığında kasa güvenliği e-posta hesabınızın güvenliğine iner. Devam etmek istiyor musunuz?"
      );
      if (!ok) return;
    }
    if (account.source !== "local") { setEmailRecoveryOn(next); return; }
    setEmailRecoveryBusy(true);
    try {
      await v.setEmailReset(email, next);
      setEmailRecoveryOn(next);
    } catch {
      v.setToast({ text: en ? "Could not be saved. Check your connection and try again." : "Kaydedilemedi. İnternetini kontrol edip tekrar dene.", tone: "error" });
    } finally {
      setEmailRecoveryBusy(false);
    }
  }

  return (
    <section className="set-card" data-testid="crypto-v2-security-card">
      <div className="set-card-head">
        <span className="badge-icon personal"><ShieldCheck size={16} /></span>
        <div>
          <h3>{en ? "Crypto v2, 128-bit Secret Key & Emergency Kit" : "Güçlü şifreleme, Gizli Anahtar ve Acil Durum Kiti"}</h3>
          <p>
            {en
              ? "Envelope encryption (PBKDF2-SHA256 600k + 128-bit Secret Key → KEK → 256-bit VaultKey)."
              : "Kasanı açmak için iki şey gerekir: ana şifren ve yalnızca sende duran Gizli Anahtar. Biri ele geçse bile tek başına işe yaramaz."}
          </p>
        </div>
      </div>

      {account.source === "local" && account.secrets.totpEnabled && <TwoStepRow email={email} />}

      <div className="set-row" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="set-row-info">
          <strong>{v2Done ? (en ? "Crypto v2 Active" : "Güçlü şifreleme açık") : (en ? "Upgrade Vault to Crypto v2" : "Güçlü şifrelemeye geç")}</strong>
          <span>
            {en
              ? "Takes local v1 backup, generates 28-char PM2 Secret Key & Emergency Kit, verifies round-trip, then removes legacy email recovery."
              : "Önce bir yedek alır, sana özel Gizli Anahtar ve Acil Durum Kiti hazırlar, her şeyin açıldığını kontrol eder; sonra eski kurtarma yöntemini kapatır."}
          </span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input
            type="password"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            placeholder={en ? "New password (6+)" : "Yeni şifre (6+)"}
            aria-label={en ? "New PIN for Crypto v2" : "Yeni PIN"}
            style={{ width: 130 }}
          />
          <button
            type="button"
            className="primary"
            data-testid="open-v2-upgrade-btn"
            disabled={busy}
            onClick={() => void startUpgrade()}
          >
            <KeyRound size={15} />
            {v2Done
              ? en ? "Rotate v2 / Kit" : "Acil Durum Kiti"
              : en ? "Upgrade to v2" : "Güçlü şifrelemeye geç"}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="muted" data-testid="crypto-v2-status" style={{ fontSize: 12, color: "#34d399" }}>
          {statusMsg}
        </div>
      )}

      <div className="set-row" style={{ flexWrap: "wrap", gap: 8 }}>
        <div className="set-row-info">
          <strong>{en ? "Admin-Approved Recovery (RSA-OAEP + SHA-256 Pin)" : "Yönetici onayıyla kurtarma"}</strong>
          <span data-testid="admin-recovery-fingerprint" style={{ fontFamily: "ui-monospace, monospace", fontSize: 11, wordBreak: "break-all" }}>
            {fingerprint || (en ? "Computing fingerprint..." : "Parmak izi hesaplanıyor...")}
          </span>
        </div>
        <span className="pill" style={{ fontSize: 11 }}>RSA-OAEP-SHA256</span>
      </div>

      <div className="set-row">
        <div className="set-row-info">
          <strong style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <ShieldAlert size={14} />
            {en ? "Reset the master password by e-mail" : "Ana şifreyi e-posta ile sıfırlama"}
          </strong>
          <span>
            {en
              ? "On: if you forget it, a link sent to your e-mail resets it, but whoever gets into your e-mail can open the vault too. Off: a forgotten master password cannot be reset by e-mail."
              : "Açık: şifreni unutursan e-postana gelen bağlantıyla sıfırlarsın, ama e-postana giren biri kasanı da açabilir. Kapalı: unutulan şifre e-postayla sıfırlanamaz."}
          </span>
        </div>
        <label className="row" style={{ gap: 8, cursor: "pointer" }}>
          <input
            type="checkbox"
            data-testid="email-recovery-toggle"
            checked={emailRecoveryOn === true}
            disabled={emailRecoveryOn === null || emailRecoveryBusy}
            onChange={(e) => void toggleEmailRecovery(e.target.checked)}
          />
          <span style={{ fontSize: 12, fontWeight: 600 }}>
            {emailRecoveryOn === null ? "…" : emailRecoveryOn ? (en ? "On" : "Açık") : (en ? "Off" : "Kapalı")}
          </span>
        </label>
      </div>

      {!desktop && (
        <div className="set-row">
          <div className="set-row-info">
            <strong>{en ? "Remember this device (Web IndexedDB)" : "Bu cihazı hatırla (bir dahaki sefere Gizli Anahtar sorulmasın)"}</strong>
            <span>
              {en
                ? "Unchecked by default on web: Secret Key stays in memory only and clears when you lock or close the tab."
                : "Tarayıcıda varsayılan kapalıdır: Gizli Anahtar yalnızca sen kullanırken hatırlanır, sekmeyi kapatınca unutulur."}
            </span>
          </div>
          <label className="row" style={{ gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              data-testid="web-remember-device-settings"
              checked={rememberDevice}
              onChange={(e) => {
                const next = e.target.checked;
                setRememberDevice(next);
                setRememberDevicePreference(email, next);
              }}
            />
            <span style={{ fontSize: 12, fontWeight: 600 }}>
              {rememberDevice ? (en ? "Remembered" : "Hatırla") : (en ? "Memory only" : "Sadece oturum")}
            </span>
          </label>
        </div>
      )}

      {prepared && (
        <EmergencyKitModal
          kit={prepared.kit}
          lang={v.settings.lang}
          busy={busy}
          onConfirm={confirmUpgrade}
          onCancel={() => setPrepared(null)}
        />
      )}
    </section>
  );
}

/** Only shown while two-step sign-in is on: new devices ask for a code, and this is where it can be turned off. */
export function TwoStepRow({ email }: { email: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [ask, setAsk] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function turnOff() {
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      await v.turnOffTwoFactor(email, password);
      v.setToast({ text: en ? "Two-step sign-in is off. Sign in again on your other device." : "İki adımlı doğrulama kapandı. Diğer cihazında yeniden giriş yap.", tone: "ok" });
    } catch (err) {
      setError(err instanceof Error && err.message === "bad_password"
        ? (en ? "Wrong master password." : "Ana şifre yanlış.")
        : (en ? "Could not be turned off. Check your connection and try again." : "Kapatılamadı. İnternetini kontrol edip tekrar dene."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="set-row" data-testid="two-step-row" style={{ flexWrap: "wrap", gap: 10 }}>
      <div className="set-row-info">
        <strong>{en ? "Two-step sign-in: on" : "İki adımlı doğrulama: açık"}</strong>
        <span>{en
          ? "New devices ask for a 6-digit code from an authenticator app. If you never added it to such an app, turn it off."
          : "Yeni cihazlar, doğrulama uygulamasındaki 6 haneli kodu ister. Böyle bir uygulamaya eklemediysen kapat."}</span>
        {error && <span role="alert" style={{ color: "var(--danger, #f87171)" }}>{error}</span>}
      </div>
      {ask ? (
        <form className="row" style={{ gap: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); void turnOff(); }}>
          <input type="password" autoFocus data-testid="two-step-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={en ? "Master password" : "Ana şifre"} aria-label={en ? "Master password" : "Ana şifre"} style={{ width: 170 }} />
          <button type="submit" className="primary" data-testid="two-step-confirm" disabled={!password || busy}>{en ? "Turn off" : "Kapat"}</button>
          <button type="button" className="ghost" onClick={() => { setAsk(false); setPassword(""); setError(""); }}>{en ? "Cancel" : "Vazgeç"}</button>
        </form>
      ) : <button type="button" className="ghost" data-testid="two-step-off" onClick={() => setAsk(true)}>{en ? "Turn off" : "Kapat"}</button>}
    </div>
  );
}
