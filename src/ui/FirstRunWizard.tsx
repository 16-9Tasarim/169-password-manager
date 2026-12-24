"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, KeyRound, Lock, Mail, MailCheck, Pencil, RefreshCw, Send, ShieldCheck, Ticket } from "lucide-react";
import { looksLikeInviteCode, pendingInvite, setPendingInvite } from "@/client/inviteCode";
import { submitAccessRequest } from "@/lib/firebaseVault";
import { WEB_BUILD_ID } from "@/client/webBuild";
import { isValidSecretKey, saveLocalSecretKey } from "@/client/secretKey";
import { BrandMark } from "@/ui/marks";
import { PublicModeToggle } from "@/ui/DevicesView";
import { useVault, vaultErrorCode } from "@/ui/state";
import { errorText } from "@/i18n";

// v1.2.37: one simple sign-in screen. Google is the main way in (invite-only list);
// e-mail sign-in and the invite code are small links; «Geri» sits top-left.
// Removed: «Temiz Kurulum», «Klasik Giriş», the duplicate Google buttons. Ekip Merkezi
// links itself after the 169 vault opens (its key follows the 169 account since v1.2.31).
export function FirstRunWizard() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [step, setStep] = useState<"main" | "email" | "invite" | "signup" | "verify" | "apply">(() => (pendingInvite() ? "invite" : "main"));
  const [confirm, setConfirm] = useState("");
  const [resendWait, setResendWait] = useState(0);
  const checking = useRef(false);
  const [inviteCode, setInviteCode] = useState(() => pendingInvite());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secretKeyInput, setSecretKeyInput] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signInError, setSignInError] = useState("");
  // v1.2.45: beta access request (no invite code).
  const [applyName, setApplyName] = useState("");
  const [applyEmail, setApplyEmail] = useState("");
  const [applyNote, setApplyNote] = useState("");
  const [applied, setApplied] = useState<"" | "access_requested" | "access_pending">("");

  // The toast disappears after a few seconds; keep the reason on the card.
  function signInGoogle() {
    setSignInError("");
    void v.loginGoogle().catch((error: unknown) => {
      const code = vaultErrorCode(error);
      if (code === "access_pending") { setApplied(code); setStep("apply"); return; }
      setSignInError(errorText(v.settings.lang, code));
    });
  }

  // v1.2.45: beta request with any e-mail address — no sign-in; an admin approves and sends an invite code.
  async function submitApply() {
    setSignInError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(applyEmail.trim())) { setSignInError(errorText(v.settings.lang, "invalid-email")); return; }
    // Brakes on this device, before anything reaches the server: the same address again → «already waiting» with no
    // request at all; 30 s between tries; at most 5 tries an hour and 3 sent requests a day. (The server itself
    // allows one request per address and 30 a day for everyone together.)
    const read = (key: string, ms: number) => { try { return (JSON.parse(localStorage.getItem(key) || "[]") as number[]).filter((at) => Date.now() - at < ms); } catch { return []; } };
    const mail = applyEmail.trim().toLowerCase();
    const mine = (() => { try { return JSON.parse(localStorage.getItem("pm169.applyMails") || "[]") as string[]; } catch { return []; } })();
    if (mine.includes(mail)) { setApplied("access_pending"); return; }
    const tries = read("pm169.applyTries", 3_600_000);
    const sent = read("pm169.applySent", 86_400_000);
    const wait = tries.length ? 30_000 - (Date.now() - Math.max(...tries)) : 0;
    if (wait > 0) { setSignInError(en ? `Please wait ${Math.ceil(wait / 1000)} seconds and try again.` : `${Math.ceil(wait / 1000)} saniye bekleyip yeniden dene.`); return; }
    if (tries.length >= 5 || sent.length >= 3) { setSignInError(errorText(v.settings.lang, "rate_limited")); return; }
    try { localStorage.setItem("pm169.applyTries", JSON.stringify([...tries, Date.now()])); } catch { /* private mode */ }
    setBusy(true);
    try {
      setApplied(await submitAccessRequest({ email: applyEmail, name: applyName, note: applyNote }));
      try {
        localStorage.setItem("pm169.applySent", JSON.stringify([...sent, Date.now()]));
        localStorage.setItem("pm169.applyMails", JSON.stringify([...mine, mail].slice(-10)));
      } catch { /* private mode */ }
    } catch (error) {
      const code = vaultErrorCode(error);
      setSignInError(errorText(v.settings.lang, code));
    } finally {
      setBusy(false);
    }
  }
  const signInStatus = (
    <>
      {v.googleWaiting && <p className="muted" role="status" style={{ margin: 0 }}>{v.t("auth.googleWait")}</p>}
      {v.googleWaiting && <button type="button" className="ghost" onClick={() => void v.cancelGoogle()}>{v.t("auth.googleCancel")}</button>}
      {!v.googleWaiting && v.busy && <p className="muted" role="status" style={{ margin: 0 }}>{v.busy}</p>}
      {signInError && !v.busy && <p role="alert" data-testid="wizard-signin-error" style={{ color: "#f87171", margin: 0, fontSize: 14 }}>{signInError}</p>}
    </>
  );

  async function submitEmail() {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || password.length < 4) {
      setSignInError(en ? "Enter your email and master password (4+ chars)." : "E-posta ve en az 4 karakterli kasa şifreni gir.");
      return;
    }
    const cleanSk = secretKeyInput.trim();
    if (cleanSk) {
      if (!(await isValidSecretKey(cleanSk))) {
        setSignInError(en ? "The Secret Key is not right. Check your Emergency Kit." : "Gizli Anahtar hatalı. Acil Durum Kitini kontrol et.");
        return;
      }
      await saveLocalSecretKey(cleanEmail, cleanSk, { rememberDevice: true });
    }
    setBusy(true);
    setSignInError("");
    try {
      await v.login(cleanEmail, password);
    } catch (error) {
      setSignInError(errorText(v.settings.lang, vaultErrorCode(error)));
    } finally {
      setBusy(false);
    }
  }

  // v1.2.41 — invite sign-up with any e-mail: account → verification link → (link clicked) code redeemed + vault.
  async function submitSignup() {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) { setSignInError(errorText(v.settings.lang, "invalid-email")); return; }
    if (password.trim().length < 6) { setSignInError(errorText(v.settings.lang, "weak")); return; }
    if (password !== confirm) { setSignInError(v.t("auth.mismatch")); return; }
    setBusy(true);
    setSignInError("");
    try {
      const result = await v.signupEmail(cleanEmail, password, inviteCode);
      if (result === "verify") { setStep("verify"); setResendWait(60); }
    } catch (error) {
      setSignInError(errorText(v.settings.lang, vaultErrorCode(error)));
    } finally {
      setBusy(false);
    }
  }

  async function checkVerified(manual: boolean) {
    if (checking.current) return;
    checking.current = true;
    if (manual) { setBusy(true); setSignInError(""); }
    try {
      const done = await v.finishEmailSignup(email.trim().toLowerCase(), password);
      if (!done && manual) setSignInError(errorText(v.settings.lang, "email_unverified"));
    } catch (error) {
      setSignInError(errorText(v.settings.lang, vaultErrorCode(error)));
      if (["invite_invalid", "invite_used", "invite_expired"].includes(vaultErrorCode(error))) setStep("invite");
    } finally {
      checking.current = false;
      if (manual) setBusy(false);
    }
  }

  async function resend() {
    setSignInError("");
    try { await v.resendSignupEmail(email.trim().toLowerCase()); setResendWait(60); }
    catch (error) { setSignInError(errorText(v.settings.lang, vaultErrorCode(error))); }
  }

  async function changeAddress() {
    await v.cancelSignup(email.trim().toLowerCase()).catch(() => undefined);
    setSignInError("");
    setStep("signup");
  }

  // While waiting, look every 4 s (only when the page is visible) whether the link was clicked.
  useEffect(() => {
    if (step !== "verify") return;
    const timer = window.setInterval(() => { if (!document.hidden) void checkVerified(false); }, 4000);
    const onFocus = () => void checkVerified(false);
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  useEffect(() => {
    if (resendWait <= 0) return;
    const timer = window.setTimeout(() => setResendWait((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendWait]);

  function back() {
    setSignInError("");
    if (step === "verify") { void changeAddress(); return; }
    setStep(step === "signup" ? "invite" : "main");
  }

  const backButton = (
    <button type="button" className="wizard-back" data-testid="wizard-back" onClick={back}>
      <ArrowLeft size={16} strokeWidth={2} /> {en ? "Back" : "Geri"}
    </button>
  );

  return (
    <div className="auth" data-testid="first-run-wizard">
      <div className="auth-card stack wizard-card">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          {step === "main" ? (
            <div className="brand">
              <BrandMark size={40} />
              <div>
                <strong>{v.t("app.name")}</strong>
                <div className="muted" style={{ fontSize: 12 }}>{WEB_BUILD_ID.split("-")[0]} · {en ? "only you can open your vault" : "kasanı yalnızca sen açabilirsin"}</div>
              </div>
            </div>
          ) : backButton}
          <button type="button" className="ghost lang-btn" onClick={() => v.setSettings({ ...v.settings, lang: en ? "tr" : "en" })}>
            {en ? "TR" : "EN"}
          </button>
        </div>

        {step === "main" && (
          <>
            <h1 className="wizard-title">{en ? "Sign in" : "Giriş yap"}</h1>
            <p className="muted" style={{ margin: 0 }}>
              {en ? "Your passwords are encrypted on this device. Only you hold the key." : "Şifrelerin bu cihazda şifrelenir; anahtarı yalnızca sende durur."}
            </p>
            <button type="button" className="primary wizard-google" data-testid="wizard-google" disabled={v.googleWaiting || Boolean(v.busy)} onClick={signInGoogle}>
              <span className="g-chip"><GoogleG /></span> {v.t("auth.google")}
            </button>
            {signInStatus}
            <div className="wizard-links">
              <button type="button" className="link-btn" data-testid="wizard-existing-btn" onClick={() => { setSignInError(""); setStep("email"); }}>
                <Mail size={14} /> {en ? "Sign in with e-mail" : "E-posta ile giriş"}
              </button>
              <button type="button" className="link-btn" data-testid="wizard-invite-btn" onClick={() => { setSignInError(""); setStep("invite"); }}>
                <Ticket size={14} /> {en ? "I have an invite code" : "Davet kodum var"}
              </button>
              <button type="button" className="link-btn" data-testid="wizard-apply-btn" onClick={() => { setSignInError(""); setApplied(""); setStep("apply"); }}>
                <Send size={14} /> {en ? "No invite code — apply for the beta" : "Davet kodum yok — beta için başvur"}
              </button>
              <button type="button" className="link-btn" data-testid="wizard-forgot" onClick={() => v.openReset(email.trim().toLowerCase())}>
                <KeyRound size={14} /> {en ? "Forgot my master password" : "Ana şifremi unuttum"}
              </button>
            </div>
            <PublicModeToggle en={en} />
          </>
        )}

        {step === "invite" && (
          <>
            <h2 className="wizard-title"><Ticket size={18} /> {en ? "New user with an invite code" : "Davet koduyla yeni kullanıcı"}</h2>
            <ol className="invite-steps">
              <li>{en ? "Type the invite code you were sent." : "Sana gönderilen davet kodunu yaz."}</li>
              <li>{en ? "Continue with your e-mail (Gmail, iCloud, Outlook, Yahoo…) or with Google." : "E-postanla (Gmail, iCloud, Outlook, Yahoo…) ya da Google ile devam et."}</li>
              <li>{en ? "Create your own master password — only you will know it." : "Kendi ana kasa şifreni oluştur; onu yalnızca sen bileceksin."}</li>
            </ol>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Ticket size={13} /> {en ? "Invite code" : "Davet kodu"}</span>
              <input className="mono invite-input" data-testid="invite-code-input" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="169-XXXXX-XXXXX" autoComplete="off" spellCheck={false} />
            </label>
            {inviteCode.trim() && !looksLikeInviteCode(inviteCode) && (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>{en ? "The code looks like 169-K7QM4-X2PHW (10 letters / digits)." : "Kod 169-K7QM4-X2PHW biçiminde olmalı (10 harf / rakam)."}</p>
            )}
            <button
              type="button"
              className="primary"
              data-testid="invite-email-btn"
              disabled={Boolean(v.busy) || !looksLikeInviteCode(inviteCode)}
              onClick={() => { setPendingInvite(inviteCode); setSignInError(""); setStep("signup"); }}
            >
              <Mail size={15} /> {en ? "Sign up with e-mail" : "E-postayla kayıt ol"}
            </button>
            <button
              type="button"
              className="primary wizard-google"
              data-testid="invite-google-btn"
              disabled={v.googleWaiting || Boolean(v.busy) || !looksLikeInviteCode(inviteCode)}
              onClick={() => { setPendingInvite(inviteCode); signInGoogle(); }}
            >
              <span className="g-chip"><GoogleG /></span>
              {v.googleWaiting ? (en ? "Waiting for Google…" : "Google bekleniyor…") : (en ? "Quick: continue with Google" : "Hızlı: Google ile devam et")}
            </button>
            {signInStatus}
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              {en
                ? "The code works once. After that you sign in normally. Your vault is yours alone: nobody else, including whoever invited you, can open it."
                : "Kod bir kez kullanılır; sonra her zamanki gibi girersin. Kasan yalnızca senindir: seni davet eden dahil kimse açamaz."}
            </p>
          </>
        )}

        {step === "apply" && (applied ? (
          <div className="stack apply-done" data-testid="apply-done" role="status">
            <h2 className="wizard-title"><CheckCircle2 size={18} /> {applied === "access_requested" ? (en ? "Request sent" : "Başvurun alındı") : (en ? "Request under review" : "Başvurun inceleniyor")}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {en
                ? `We'll look at it soon. Once it is approved, an invite code is sent to ${applyEmail.trim() || "your e-mail"}: open 169, choose «I have an invite code» and sign up with it (check spam too).`
                : `En kısa sürede bakılacak. Onaylanınca ${applyEmail.trim() || "e-postana"} adresine bir davet kodu gelecek: 169'u aç, «Davet kodum var»ı seç ve o kodla kayıt ol (Gereksiz klasörüne de bak).`}
            </p>
            <button type="button" className="ghost" onClick={() => { setApplied(""); setStep("main"); }}>{en ? "Back to sign in" : "Giriş ekranına dön"}</button>
          </div>
        ) : (
          <form className="stack" style={{ gap: 12 }} data-testid="apply-form" onSubmit={(e) => { e.preventDefault(); void submitApply(); }}>
            <h2 className="wizard-title"><Send size={18} /> {en ? "Apply for the beta" : "Beta için başvur"}</h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              {en
                ? "169 Password Manager is invite-only for now. Leave your name, e-mail and a short note. Once approved, an invite code is sent to that address — any provider works (Gmail, Hotmail, iCloud…)."
                : "169 Password Manager şimdilik davetle kullanılıyor. Adını, e-postanı ve kısa bir not bırak. Onaylanınca o adrese davet kodu gelir; her e-posta olur (Gmail, Hotmail, iCloud…)."}
            </p>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted">{en ? "Your name" : "Adın"}</span>
              <input className="input" data-testid="apply-name" value={applyName} maxLength={60} onChange={(e) => setApplyName(e.target.value)} autoComplete="name" placeholder={en ? "First and last name" : "Ad soyad"} />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Mail size={13} /> {en ? "Your e-mail" : "E-postan"}</span>
              <input className="input" type="email" data-testid="apply-email" value={applyEmail} maxLength={100} onChange={(e) => setApplyEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="ornek@hotmail.com" />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted">{en ? "Short note (optional)" : "Kısa not (isteğe bağlı)"}</span>
              <textarea className="input" data-testid="apply-note" rows={3} value={applyNote} maxLength={300} onChange={(e) => setApplyNote(e.target.value)} placeholder={en ? "e.g. where you heard of us, what you'll use it for" : "örn. bizi nereden duydun, ne için kullanacaksın"} />
            </label>
            <button type="submit" className="primary" data-testid="apply-send-btn" disabled={busy || applyName.trim().length < 2 || !applyEmail.includes("@")}>
              <Send size={15} /> {busy ? (en ? "Sending…" : "Gönderiliyor…") : (en ? "Send request" : "Başvuruyu gönder")}
            </button>
            {signInError && <p role="alert" data-testid="wizard-signin-error" style={{ color: "#f87171", margin: 0, fontSize: 14 }}>{signInError}</p>}
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              {en
                ? "Only your name, note and e-mail are sent — to the 169 admins, nobody else. Nothing from a vault."
                : "Yalnızca adın, notun ve e-postan gönderilir; yalnız 169 yöneticileri görür. Kasayla ilgili hiçbir şey gitmez."}
            </p>
          </form>
        ))}

        {step === "signup" && (
          <form className="stack" style={{ gap: 12 }} data-testid="signup-form" onSubmit={(e) => { e.preventDefault(); void submitSignup(); }}>
            <h2 className="wizard-title"><Mail size={18} /> {en ? "Sign up with e-mail" : "E-postayla kayıt ol"}</h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              {en ? "Any e-mail works: Gmail, iCloud, Outlook / Hotmail, Yahoo, your company address…" : "Her e-posta olur: Gmail, iCloud, Outlook / Hotmail, Yahoo, şirket adresin…"}
            </p>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Mail size={13} /> {v.t("auth.email")}</span>
              <input type="email" data-testid="signup-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@icloud.com" autoComplete="email" autoFocus />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Lock size={13} /> {en ? "Create your master password" : "Ana kasa şifreni oluştur"}</span>
              <input type="password" data-testid="signup-password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Lock size={13} /> {en ? "Repeat it" : "Tekrar yaz"}</span>
              <input type="password" data-testid="signup-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </label>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              {en ? "Only you know this password; we never see it. Write it down somewhere safe." : "Bu şifreyi yalnızca sen bilirsin; biz göremeyiz. Güvenli bir yere not et."}
            </p>
            <button type="submit" className="primary" data-testid="signup-submit" disabled={busy}>
              <ShieldCheck size={15} /> {busy ? (en ? "Please wait…" : "Bekle…") : (en ? "Create account" : "Hesabımı oluştur")}
            </button>
            {signInStatus}
          </form>
        )}

        {step === "verify" && (
          <div className="stack verify-box" style={{ gap: 12 }} data-testid="signup-verify">
            <div className="verify-icon"><MailCheck size={30} /></div>
            <h2 className="wizard-title" style={{ justifyContent: "center", textAlign: "center" }}>{en ? "Check your inbox" : "E-postanı kontrol et"}</h2>
            <p style={{ margin: 0, textAlign: "center" }}>
              {en ? <>We sent a verification link to <strong>{email.trim().toLowerCase()}</strong>.</> : <><strong>{email.trim().toLowerCase()}</strong> adresine bir doğrulama bağlantısı gönderdik.</>}
            </p>
            <p className="muted" style={{ margin: 0, textAlign: "center", fontSize: 13 }}>
              {en
                ? "Click the link (look in the spam folder too). This page continues by itself; your vault is created right after."
                : "Bağlantıya tıkla (Gereksiz / Spam klasörüne de bak). Bu sayfa kendiliğinden devam eder; kasan hemen ardından oluşur."}
            </p>
            <div className="verify-wait muted" role="status"><span className="verify-dot" /> {en ? "Waiting for the link to be clicked…" : "Bağlantıya tıklanması bekleniyor…"}</div>
            <button type="button" className="primary" data-testid="signup-check" disabled={busy} onClick={() => void checkVerified(true)}>
              <Check size={15} /> {en ? "I clicked it, continue" : "Tıkladım, devam et"}
            </button>
            <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
              <button type="button" className="link-btn" data-testid="signup-resend" disabled={resendWait > 0} onClick={() => void resend()}>
                <RefreshCw size={14} /> {resendWait > 0 ? (en ? `Send again (${resendWait})` : `Yeniden gönder (${resendWait})`) : (en ? "Send again" : "Yeniden gönder")}
              </button>
              <button type="button" className="link-btn" data-testid="signup-change" onClick={() => void changeAddress()}>
                <Pencil size={14} /> {en ? "Change address" : "Adresi değiştir"}
              </button>
            </div>
            {signInStatus}
          </div>
        )}

        {step === "email" && (
          <form className="stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void submitEmail(); }}>
            <h2 className="wizard-title"><Mail size={18} /> {en ? "Sign in with e-mail" : "E-posta ile giriş"}</h2>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Mail size={13} /> {v.t("auth.email")}</span>
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@gmail.com" autoComplete="username" autoFocus />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted"><Lock size={13} /> {v.t("auth.master")}</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </label>
            {showSecret ? (
              <label className="stack" style={{ gap: 4 }}>
                <span className="muted"><KeyRound size={13} /> {en ? "Secret Key (from your Emergency Kit)" : "Gizli Anahtar (Acil Durum Kitinden)"}</span>
                <input value={secretKeyInput} onChange={(e) => setSecretKeyInput(e.target.value)} placeholder="PM2-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" spellCheck={false} />
              </label>
            ) : (
              <button type="button" className="link-btn" data-testid="wizard-secret-toggle" onClick={() => setShowSecret(true)}>
                <KeyRound size={14} /> {en ? "First time on this device? Add your Secret Key" : "Bu cihazda ilk kez mi? Gizli Anahtarını ekle"}
              </button>
            )}
            <button type="submit" className="primary" disabled={busy}>
              <ShieldCheck size={15} /> {busy ? (en ? "Connecting…" : "Bağlanıyor…") : (en ? "Sign in" : "Giriş yap")}
            </button>
            {signInStatus}
            <button type="button" className="link-btn" onClick={() => v.openReset(email.trim().toLowerCase())}>
              <KeyRound size={14} /> {en ? "Forgot my master password" : "Ana şifremi unuttum"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" style={{ flex: "none" }}>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z" />
    </svg>
  );
}
