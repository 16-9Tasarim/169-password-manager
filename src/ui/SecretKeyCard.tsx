"use client";

// v1.2.18: «Gizli Anahtarımı göster» — after Windows Hello or the master password, shows the Secret Key this device keeps
// (masked, eye to reveal, copy with the 30 s clipboard rule, hides itself after 60 s). Also the «use on another computer» guide.
import { useEffect, useState } from "react";
import { Copy, Eye, EyeOff, Fingerprint, KeyRound, Laptop, Loader2, Lock, ShieldAlert } from "lucide-react";
import { readLocalSecretKey } from "@/client/secretKey";
import { useVault, type Account } from "@/ui/state";
import { logSecurityEvent } from "@/ui/DevicesView";

const WEB_URL = "https://pm.example.com";

export function SecretKeyCard({ account }: { account: Account }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const email = account.user.email;
  const v2 = account.user.secretKeyVersion === 2;
  const [stage, setStage] = useState<"idle" | "ask" | "shown" | "none">("idle");
  const [key, setKey] = useState("");
  const [reveal, setReveal] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (stage !== "shown") return;
    const t = window.setTimeout(() => { setStage("idle"); setKey(""); setReveal(false); }, 60_000);
    return () => window.clearTimeout(t);
  }, [stage]);
  useEffect(() => { setStage("idle"); setKey(""); setReveal(false); setPw(""); setErr(""); }, [email]);

  async function show(password?: string) {
    setBusy(true);
    setErr("");
    try {
      await v.confirmOwner(email, password);
      const sk = await readLocalSecretKey(email);
      setPw("");
      if (!sk) { setStage("none"); return; }
      setKey(sk);
      setReveal(false);
      setStage("shown");
      void logSecurityEvent(account, "secret_key_shown");
    } catch (error) {
      const code = error instanceof Error ? error.message : "generic";
      if (password === undefined && (code === "biometric_unenrolled" || code === "biometric_unavailable")) { setStage("ask"); return; }
      setErr(code === "bad_password" ? (en ? "Wrong master password." : "Ana şifre yanlış.") : (en ? "Could not confirm it is you." : "Kimliğin doğrulanamadı."));
      setStage("ask");
    } finally {
      setBusy(false);
    }
  }

  const masked = key ? key.replace(/[A-Z0-9](?=[A-Z0-9-]*$)/g, (ch, i) => (i < 4 ? ch : "•")) : "";
  return (
    <section className="set-card secret-key-card" data-testid="secret-key-card">
      <div className="set-card-head">
        <span className="badge-icon personal"><KeyRound size={16} /></span>
        <div>
          <h3>{v2 ? (en ? "My Secret Key" : "Gizli Anahtarım") : (en ? "Offline backup key" : "Çevrimdışı yedek anahtarım")}</h3>
          <p className="muted small">
            {v2
              ? (en ? "Needed with your master password on a new device. It is never stored on the server." : "Yeni bir cihazda ana şifrenle birlikte gerekir. Sunucuda hiç tutulmaz.")
              : (en ? "Opens this device's offline backups together with your master password." : "Bu cihazdaki çevrimdışı yedekleri ana şifrenle birlikte açar.")}
          </p>
        </div>
      </div>
      {stage === "idle" && (
        <button type="button" className="ghost" data-testid="secret-key-show" disabled={busy} onClick={() => void show()}>
          {busy ? <Loader2 className="spin" size={15} /> : <Fingerprint size={15} />}{en ? "Show my key" : "Anahtarımı göster"}
        </button>
      )}
      {stage === "ask" && (
        <div className="secret-key-ask">
          <label className="muted small">{en ? "Confirm with your master password" : "Ana şifrenle onayla"}</label>
          <div className="row">
            <input type="password" autoFocus value={pw} data-testid="secret-key-pw" onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && pw) void show(pw); }} />
            <button type="button" className="primary small" disabled={!pw || busy} onClick={() => void show(pw)}>{busy ? <Loader2 className="spin" size={14} /> : <Lock size={14} />}{en ? "Confirm" : "Onayla"}</button>
            <button type="button" className="ghost small" onClick={() => { setStage("idle"); setPw(""); setErr(""); }}>{en ? "Cancel" : "Vazgeç"}</button>
          </div>
          {err && <p className="error-banner" role="alert" style={{ margin: 0 }}>{err}</p>}
        </div>
      )}
      {stage === "shown" && (
        <div className="secret-key-box" data-testid="secret-key-box">
          <code className="secret-key-value">{reveal ? key : masked}</code>
          <button type="button" className="iconbtn" title={reveal ? (en ? "Hide" : "Gizle") : (en ? "Show" : "Göster")} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff /> : <Eye />}</button>
          <button type="button" className="iconbtn" title={en ? "Copy" : "Kopyala"} onClick={() => void v.copySecret(key)}><Copy /></button>
          <span className="muted small secret-key-note">{en ? "Hides itself in 60 seconds. Keep it written down somewhere safe (your Emergency Kit)." : "60 saniye sonra kendiliğinden gizlenir. Bir kopyasını güvenli bir yerde yazılı tut (Acil Durum Kiti)."}</span>
        </div>
      )}
      {stage === "none" && (
        <p className="muted small" data-testid="secret-key-none">
          <ShieldAlert size={14} /> {en
            ? "This device does not keep the key. It is only in your Emergency Kit (the PDF / paper you saved when the vault was created)."
            : "Bu cihaz anahtarı hatırlamıyor. Anahtar yalnızca Acil Durum Kiti'nde yazılı (kasayı kurarken kaydettiğin PDF / kâğıt)."}
        </p>
      )}
    </section>
  );
}

export function OtherComputerGuide() {
  const v = useVault();
  const en = v.settings.lang === "en";
  return (
    <section className="set-card other-pc-card" data-testid="other-pc-guide">
      <div className="set-card-head">
        <span className="badge-icon personal"><Laptop size={16} /></span>
        <div>
          <h3>{en ? "Use on someone else's computer" : "Başka bir bilgisayarda kullan"}</h3>
          <p className="muted small">{en ? "No install needed and nothing stays behind." : "Kurulum gerekmez, geride hiçbir şey kalmaz."}</p>
        </div>
      </div>
      <ol className="other-pc-steps">
        <li>{en ? <>Open a <strong>private / incognito window</strong> in the browser (Ctrl+Shift+N).</> : <>Tarayıcıda <strong>gizli pencere</strong> aç (Ctrl+Shift+N).</>}</li>
        <li className="other-pc-url">
          <span>{en ? "Go to" : "Şu adrese gir:"} <code>{WEB_URL.replace("https://", "")}</code></span>
          <button type="button" className="ghost small" onClick={() => { void navigator.clipboard?.writeText(WEB_URL); v.setToast({ text: en ? "Address copied" : "Adres kopyalandı" }); }}><Copy size={13} />{en ? "Copy" : "Kopyala"}</button>
        </li>
        <li>{en ? <>Sign in, tick <strong>«This is not my device»</strong>, enter your master password (and Secret Key if asked).</> : <>Giriş yap, <strong>«Bu benim cihazım değil»</strong> kutusunu işaretle, ana şifreni (sorulursa Gizli Anahtar'ını) yaz.</>}</li>
        <li>{en ? <>When done press <strong>Lock all</strong> and close the window. It also closes by itself after 5 idle minutes.</> : <>İşin bitince <strong>Tümünü Kilitle</strong>'ye bas ve pencereyi kapat. Unutursan 5 dakika dokunulmayınca kendiliğinden kapanır.</>}</li>
      </ol>
      <p className="muted small other-pc-warn"><ShieldAlert size={14} /> {en
        ? "On a computer you do not trust, a hidden program could record what you type. Change your master password afterwards from your own computer."
        : "Güvenmediğin bir bilgisayarda gizli bir program yazdıklarını kaydedebilir. Kendi bilgisayarına dönünce ana şifreni değiştirmen önerilir."}</p>
    </section>
  );
}
