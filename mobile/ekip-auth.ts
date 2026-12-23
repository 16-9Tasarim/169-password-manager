import { initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup } from "firebase/auth";
import { EKIP_FIREBASE } from "@/ekip/config";

/**
 * Ekip Merkezi Google sign-in for the phone apps. The app itself serves this page on http://localhost:<port> and opens
 * it in the phone's browser: localhost is an authorized domain on the Ekip project (same way as the desktop app).
 * The one-time `state` arrives after «#» and proves that the answer belongs to this request.
 */
const hash = new URLSearchParams(window.location.hash.slice(1));
const state = hash.get("state") || "";
const email = hash.get("email") || "";
const en = hash.get("lang") === "en";
history.replaceState(null, "", window.location.pathname);

document.title = "169 Password Manager";
document.body.style.cssText = "margin:0;background:#121418;color:#e8eaed;font-family:system-ui,sans-serif;text-align:center";
document.body.innerHTML = '<main style="max-width:420px;margin:0 auto;padding:16vh 24px"><h1 style="font-size:24px">169 Password Manager</h1><p id="who" style="font-weight:600"></p><p id="msg" role="status" style="line-height:1.5"></p><button id="go" type="button" style="margin-top:16px;width:100%;padding:16px 20px;border:0;border-radius:14px;background:#10b981;color:#04110c;font-weight:700;font-size:17px"></button></main>';
const el = (id: string) => document.getElementById(id)!;
const button = el("go") as HTMLButtonElement;
const say = (text: string) => { el("msg").textContent = text; };
el("who").textContent = en ? "Connect Ekip Merkezi" : "Ekip Merkezi'ni bağla";
button.textContent = en ? "Choose Google account" : "Google hesabını seç";
say(email ? (en ? `Continue with ${email}.` : `${email} hesabıyla devam et.`) : "");

const auth = getAuth(initializeApp(EKIP_FIREBASE));
const provider = new GoogleAuthProvider();
provider.setCustomParameters(email ? { login_hint: email } : { prompt: "select_account" });

// Browsers open Google's window only from a tap, so nothing starts by itself.
button.onclick = async () => {
  button.disabled = true;
  try {
    const oauth = GoogleAuthProvider.credentialFromResult(await signInWithPopup(auth, provider));
    if (!oauth?.idToken) throw new Error("missing_token");
    const sent = await fetch("/done", { method: "POST", headers: { "Content-Type": "application/json", "X-State": state }, body: JSON.stringify({ idToken: oauth.idToken }) });
    if (!sent.ok) throw new Error("app_closed");
    button.remove();
    say(en ? "Done. You can go back to 169 Password Manager." : "Tamamlandı. 169 Password Manager'a dönebilirsin.");
  } catch (error) {
    button.disabled = false;
    const code = String((error as { code?: string }).code || (error as Error).message || "unknown");
    say(en ? `Could not finish. Tap the button to try again. (${code})` : `Tamamlanamadı. Yeniden denemek için düğmeye dokun. (${code})`);
  } finally {
    // Nothing of this sign-in stays in the browser.
    await auth.signOut().catch(() => undefined);
  }
};
