"use client";

// v1.2.55: «Şifre ve güvenlik» in Settings — change the master password (old one needed), a new recovery code, two-step
// sign-in (turn on with an authenticator app + backup codes, new backup codes) and a pending e-mail reset request.
import { useEffect, useState } from "react";
import { Clock3, Copy, KeyRound, Loader2, Lock, RefreshCw, ShieldAlert, ShieldCheck, Smartphone, X } from "lucide-react";
import { randomBase32 } from "@/client/crypto";
import { useVault, type Account } from "@/ui/state";
import { TwoStepRow } from "@/ui/CryptoV2SecurityCard";

export function PasswordSecurityCard({ account }: { account: Account }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const email = account.user.email;
  const open = !account.locked && Boolean(account.privateKey);
  return (
    <section className="set-card pwsec-card" data-testid="password-security-card">
      <div className="set-card-head">
        <span className="badge-icon personal"><Lock size={16} /></span>
        <div>
          <h3>{en ? "Password & security" : "Şifre ve güvenlik"}</h3>
          <p>{en ? "Your master password, the recovery code and two-step sign-in." : "Ana şifren, kurtarma kodun ve iki adımlı doğrulama."}</p>
        </div>
      </div>
      {!open ? <p className="muted" style={{ margin: 0 }}>{en ? "Open this vault first." : "Önce bu hesabın kasasını aç."}</p> : (
        <>
          <ChangeMasterRow email={email} en={en} />
          <RecoveryCodeRow email={email} en={en} />
          {account.secrets.totpEnabled ? <><TwoStepRow email={email} /><BackupCodesRow email={email} en={en} /></> : <TwoStepOnRow email={email} en={en} />}
          <PendingResetRow email={email} en={en} key={`pr-${v.resetOffer ? 1 : 0}`} />
        </>
      )}
    </section>
  );
}

function ChangeMasterRow({ email, en }: { email: string; en: boolean }) {
  const v = useVault();
  const [ask, setAsk] = useState(false);
  const [oldPw, setOldPw] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => { setAsk(false); setOldPw(""); setPw(""); setPw2(""); };
  async function save() {
    if (busy || !oldPw || !pw) return;
    setBusy(true);
    try { await v.changeMasterPassword(email, oldPw, pw, pw2); close(); } catch { /* the toast says why */ } finally { setBusy(false); }
  }
  return (
    <div className="set-row" data-testid="change-master-row" style={{ flexWrap: "wrap", gap: 10 }}>
      <div className="set-row-info">
        <strong>{en ? "Change master password" : "Ana şifreyi değiştir"}</strong>
        <span>{en ? "You need the current one. Your records stay as they are; your other devices ask once for the new one." : "Şu anki şifren gerekir. Kayıtların aynen kalır; diğer cihazların bir kez yeni şifreyi sorar."}</span>
      </div>
      {!ask ? (
        <button type="button" className="ghost" data-testid="change-master-open" onClick={() => setAsk(true)}><KeyRound size={15} />{en ? "Change" : "Değiştir"}</button>
      ) : (
        <form className="pwsec-form stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input type="password" autoFocus data-testid="change-master-old" value={oldPw} onChange={(e) => setOldPw(e.target.value)} placeholder={en ? "Current master password" : "Şu anki ana şifre"} autoComplete="current-password" />
          <input type="password" data-testid="change-master-new" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={en ? "New master password (6+)" : "Yeni ana şifre (en az 6)"} autoComplete="new-password" />
          <input type="password" data-testid="change-master-new2" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder={en ? "New master password again" : "Yeni ana şifre tekrar"} autoComplete="new-password" />
          <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="ghost" onClick={close}>{en ? "Cancel" : "Vazgeç"}</button>
            <button type="submit" className="primary" data-testid="change-master-save" disabled={busy || !oldPw || !pw || !pw2}>{busy ? <Loader2 className="spin" size={15} /> : <ShieldCheck size={15} />}{en ? "Save" : "Kaydet"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function CodeList({ codes, en, onDone, testid }: { codes: string[]; en: boolean; onDone: () => void; testid: string }) {
  const v = useVault();
  return (
    <div className="pwsec-codes stack" data-testid={testid}>
      <div className="pwsec-code-grid">{codes.map((c) => <code key={c}>{c}</code>)}</div>
      <p className="muted" style={{ margin: 0 }}>{en ? "Shown only now. Write it down or keep it somewhere safe outside this app." : "Yalnız şimdi gösteriliyor. Bir yere yaz ya da bu uygulamanın dışında güvenli bir yerde sakla."}</p>
      <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
        <button type="button" className="ghost" onClick={() => void v.copySecret(codes.join("\n"))}><Copy size={15} />{en ? "Copy" : "Kopyala"}</button>
        <button type="button" className="primary" data-testid={`${testid}-done`} onClick={onDone}>{en ? "I saved it" : "Kaydettim"}</button>
      </div>
    </div>
  );
}

function RecoveryCodeRow({ email, en }: { email: string; en: boolean }) {
  const v = useVault();
  const [sure, setSure] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  async function make() {
    if (!sure) { setSure(true); return; }
    setBusy(true);
    try { setCode(await v.renewRecoveryCode(email)); setSure(false); }
    catch { v.setToast({ tone: "error", text: en ? "Could not be saved. Check your connection." : "Kaydedilemedi. İnternetini kontrol et." }); }
    finally { setBusy(false); }
  }
  return (
    <div className="set-row" data-testid="recovery-code-row" style={{ flexWrap: "wrap", gap: 10 }}>
      <div className="set-row-info">
        <strong>{en ? "Recovery code" : "Kurtarma kodu"}</strong>
        <span>{en ? "Opens the vault if you forget the master password. A new code makes the old one stop working at once." : "Ana şifreni unutursan kasayı açar. Yeni kod oluşturunca eskisi hemen geçersiz olur."}</span>
      </div>
      {code ? <CodeList codes={[code]} en={en} testid="recovery-code-new" onDone={() => setCode("")} /> : (
        <button type="button" className={sure ? "primary" : "ghost"} data-testid="recovery-code-make" disabled={busy} onClick={() => void make()}>
          {busy ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />}{sure ? (en ? "Yes, make a new code" : "Evet, yeni kod oluştur") : (en ? "New recovery code" : "Yeni kurtarma kodu")}
        </button>
      )}
    </div>
  );
}

function TwoStepOnRow({ email, en }: { email: string; en: boolean }) {
  const v = useVault();
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!secret) { setQr(""); return; }
    let alive = true;
    const uri = `otpauth://totp/${encodeURIComponent(`169 Password Manager:${email}`)}?secret=${secret}&issuer=${encodeURIComponent("169 Password Manager")}&period=30&digits=6`;
    void import("qrcode").then((QR) => QR.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M", color: { dark: "#0b0d10", light: "#ffffff" } }))
      .then((url) => { if (alive) setQr(url); }).catch(() => undefined);
    return () => { alive = false; };
  }, [secret, email]);
  async function confirm() {
    if (busy || code.replace(/\s+/g, "").length !== 6) return;
    setBusy(true);
    try { setCodes(await v.turnOnTwoStep(email, secret, code)); setSecret(""); setCode(""); } catch { /* toast */ } finally { setBusy(false); }
  }
  if (codes.length) return (
    <div className="set-row" style={{ flexWrap: "wrap", gap: 10 }}>
      <div className="set-row-info"><strong>{en ? "Two-step sign-in is on — backup codes" : "İki adımlı doğrulama açık — yedek kodlar"}</strong>
        <span>{en ? "Each code works once, if the phone is not at hand." : "Telefonun yanında değilse her biri bir kez işe yarar."}</span></div>
      <CodeList codes={codes} en={en} testid="two-step-backup" onDone={() => setCodes([])} />
    </div>
  );
  return (
    <div className="set-row" data-testid="two-step-on-row" style={{ flexWrap: "wrap", gap: 10 }}>
      <div className="set-row-info">
        <strong>{en ? "Two-step sign-in: off" : "İki adımlı doğrulama: kapalı"}</strong>
        <span>{en
          ? "When on, a NEW device also asks for the 6-digit code of an authenticator app (Google Authenticator, Microsoft Authenticator…). Your own devices do not ask again."
          : "Açıkken YENİ bir cihaz, doğrulama uygulamasındaki (Google Authenticator, Microsoft Authenticator…) 6 haneli kodu da ister. Kendi cihazların bir daha sormaz."}</span>
      </div>
      {!secret ? (
        <button type="button" className="ghost" data-testid="two-step-start" onClick={() => setSecret(randomBase32(32))}><Smartphone size={15} />{en ? "Turn on" : "Aç"}</button>
      ) : (
        <div className="pwsec-totp stack" data-testid="two-step-setup">
          <div className="row" style={{ gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
            {qr ? <img src={qr} alt={en ? "QR code for the authenticator app" : "Doğrulama uygulaması için karekod"} width={164} height={164} className="pwsec-qr" /> : <div className="pwsec-qr"><Loader2 className="spin" /></div>}
            <ol className="pwsec-steps">
              <li>{en ? "Open the authenticator app on your phone and scan this code." : "Telefonundaki doğrulama uygulamasını aç ve bu karekodu okut."}</li>
              <li>{en ? "Cannot scan? Type this key:" : "Okutamıyor musun? Bu anahtarı yaz:"} <code className="pwsec-secret">{secret.replace(/(.{4})/g, "$1 ").trim()}</code></li>
              <li>{en ? "Type the 6-digit code the app shows:" : "Uygulamanın gösterdiği 6 haneli kodu yaz:"}</li>
            </ol>
          </div>
          <form className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }} onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
            <input inputMode="numeric" autoComplete="one-time-code" data-testid="two-step-code" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, "").slice(0, 7))} placeholder="000000" style={{ width: 120, letterSpacing: "0.2em", textAlign: "center" }} />
            <button type="button" className="ghost" onClick={() => { setSecret(""); setCode(""); }}><X size={15} />{en ? "Cancel" : "Vazgeç"}</button>
            <button type="submit" className="primary" data-testid="two-step-save" disabled={busy || code.replace(/\s+/g, "").length !== 6}>{busy ? <Loader2 className="spin" size={15} /> : <ShieldCheck size={15} />}{en ? "Turn on" : "Aç"}</button>
          </form>
        </div>
      )}
    </div>
  );
}

function BackupCodesRow({ email, en }: { email: string; en: boolean }) {
  const v = useVault();
  const [codes, setCodes] = useState<string[]>([]);
  const [sure, setSure] = useState(false);
  async function make() {
    if (!sure) { setSure(true); return; }
    try { setCodes(await v.renewBackupCodes(email)); setSure(false); }
    catch { v.setToast({ tone: "error", text: en ? "Could not be saved." : "Kaydedilemedi." }); }
  }
  return (
    <div className="set-row" data-testid="backup-codes-row" style={{ flexWrap: "wrap", gap: 10 }}>
      <div className="set-row-info">
        <strong>{en ? "Backup codes" : "Yedek kodlar"}</strong>
        <span>{en ? "For when the phone is not at hand. New codes make the old ones stop working." : "Telefon yanında değilken kullanılır. Yenileri oluşturunca eskiler geçersiz olur."}</span>
      </div>
      {codes.length ? <CodeList codes={codes} en={en} testid="backup-codes-new" onDone={() => setCodes([])} /> : (
        <button type="button" className={sure ? "primary" : "ghost"} data-testid="backup-codes-make" onClick={() => void make()}><RefreshCw size={15} />{sure ? (en ? "Yes, new codes" : "Evet, yeni kodlar") : (en ? "New backup codes" : "Yeni yedek kodlar")}</button>
      )}
    </div>
  );
}

function PendingResetRow({ email, en }: { email: string; en: boolean }) {
  const v = useVault();
  const [row, setRow] = useState<{ atMs: number; device: string } | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void import("@/lib/firebaseVault")
      .then(async ({ readResetRequest, RESET_OPEN_MS }) => {
        const r = await readResetRequest(email);
        if (alive) setRow(r && Date.now() < r.atMs + RESET_OPEN_MS ? r : null);
      })
      .catch(() => { if (alive) setRow(null); });
    return () => { alive = false; };
  }, [email]);
  if (row === undefined) return null;
  const fmt = (ms: number) => new Date(ms).toLocaleString(en ? "en-GB" : "tr-TR", { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="set-row" data-testid="pending-reset-row">
      <div className="set-row-info">
        <strong className="row" style={{ gap: 6 }}>{row ? <ShieldAlert size={14} /> : <Clock3 size={14} />}{en ? "E-mail reset requests" : "E-postayla sıfırlama isteği"}</strong>
        <span>{row
          ? (en ? `Pending since ${fmt(row.atMs)} (${row.device || "unknown device"}). It can go on from ${fmt(row.atMs + 3600_000)}.` : `${fmt(row.atMs)} tarihinden beri bekliyor (${row.device || "bilinmeyen cihaz"}). ${fmt(row.atMs + 3600_000)} itibarıyla yapılabilir.`)
          : (en ? "None. A reset by e-mail waits 1 hour, and every device of yours can cancel it meanwhile." : "Yok. E-postayla sıfırlama 1 saat bekler; bu sürede cihazlarının hepsi iptal edebilir.")}</span>
      </div>
      {row && <button type="button" className="primary danger" data-testid="pending-reset-row-cancel" onClick={() => void v.cancelPendingReset(email).then(() => setRow(null)).catch(() => undefined)}>{en ? "Cancel" : "İptal et"}</button>}
    </div>
  );
}
