"use client";

import { useEffect, useState } from "react";
import { getApps, initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, getRedirectResult, signInWithPopup, signInWithRedirect, type UserCredential } from "firebase/auth";
import { VAULT_FIREBASE } from "@/lib/vaultFirebase";

function authApp() {
  return getApps().find((row) => row.name === "desktop-auth") ?? initializeApp({ ...VAULT_FIREBASE, authDomain: "your-firebase-project.firebaseapp.com" }, "desktop-auth");
}

function readHandoff() {
  const params = new URLSearchParams(window.location.search);
  const port = Number(params.get("port") || sessionStorage.getItem("pm169-port") || "");
  const state = params.get("state") || sessionStorage.getItem("pm169-state") || "";
  return { port, state };
}

function sendToApp(port: number, state: string, idToken: string, accessToken: string) {
  const next = new URL(`http://127.0.0.1:${port}/auth/callback`);
  next.searchParams.set("state", state);
  next.searchParams.set("idToken", idToken);
  if (accessToken) next.searchParams.set("accessToken", accessToken);
  window.location.replace(next.toString());
}

function errorCode(error: unknown) {
  if (error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code) return String((error as { code: unknown }).code);
  if (error instanceof Error && error.message) return error.message;
  return "unknown";
}

export default function DesktopAuthPage() {
  const [message, setMessage] = useState("Google hesabını seç.");
  const [done, setDone] = useState(false);
  const [needClick, setNeedClick] = useState(false);
  const [handoff, setHandoff] = useState<{ port: number; state: string } | null>(null);

  function googleProvider() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return provider;
  }

  async function finish(port: number, state: string, cred: UserCredential) {
    const oauth = GoogleAuthProvider.credentialFromResult(cred);
    const idToken = oauth?.idToken || (await cred.user.getIdToken());
    if (!idToken) throw new Error("missing_token");
    setDone(true);
    setNeedClick(false);
    setMessage("Giriş tamamlandı — 169 Password Manager uygulamasına dönülüyor...");
    sendToApp(port, state, idToken, oauth?.accessToken || "");
  }

  async function chooseGoogle(port: number, state: string) {
    const auth = getAuth(authApp());
    try {
      await finish(port, state, await signInWithPopup(auth, googleProvider()));
    } catch (error) {
      // v1.2.29: Chrome blocks a popup that is not opened by a click (this page starts it on load: Mac «google_timeout»).
      // Go to Google in this same tab instead; getRedirectResult picks the answer up when the tab comes back.
      const code = errorCode(error);
      if (code !== "auth/popup-blocked" && code !== "auth/cancelled-popup-request" && code !== "auth/operation-not-supported-in-this-environment") throw error;
      setMessage("Google hesabı seçme sayfasına geçiliyor...");
      await signInWithRedirect(auth, googleProvider());
    }
  }

  useEffect(() => {
    if (window.location.hostname === "your-firebase-project.web.app" || window.location.hostname === "pm.example.com") {
      const next = new URL(window.location.href);
      next.hostname = "your-firebase-project.firebaseapp.com";
      window.location.replace(next.toString());
      return;
    }
    const next = readHandoff();
    if (!Number.isInteger(next.port) || next.port < 1024 || next.port > 65535 || next.state.length < 16) {
      setMessage("Bu sayfa 169 Password Manager içinden açılır. Uygulamaya dönüp Google ile Giriş Yap’a bas.");
      return;
    }
    sessionStorage.setItem("pm169-port", String(next.port));
    sessionStorage.setItem("pm169-state", next.state);
    setHandoff(next);
    void getRedirectResult(getAuth(authApp()))
      .then((back) => (back ? finish(next.port, next.state, back) : chooseGoogle(next.port, next.state)))
      .catch((error: unknown) => {
      const code = errorCode(error);
      setNeedClick(true);
      if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request") {
        setMessage("Devam etmek için aşağıdaki yeşil düğmeye bas ve Google hesabını seç.");
        return;
      }
      if (code === "auth/popup-closed-by-user") {
        setMessage(`Google penceresi kapandı. Yeniden seçmek için düğmeye bas. (${code})`);
        return;
      }
      setMessage(`Google girişi tamamlanamadı. Yeniden denemek için düğmeye bas. (${code})`);
      });
  }, []);

  return (
    <main style={{ maxWidth: 420, margin: "18vh auto", padding: 24, fontFamily: "sans-serif", textAlign: "center" }}>
      <h1>169 Password Manager</h1>
      {done && <p style={{ color: "#10b981", fontSize: 42, margin: "12px 0" }}>✓</p>}
      <p style={{ color: done ? "#10b981" : undefined }}>{message}</p>
      {needClick && handoff && (
        <button
          type="button"
          onClick={() => {
            setNeedClick(false);
            setMessage("Google hesabını seç.");
            void chooseGoogle(handoff.port, handoff.state).catch((error: unknown) => {
              setNeedClick(true);
              setMessage(`Google girişi tamamlanamadı. Yeniden denemek için düğmeye bas. (${errorCode(error)})`);
            });
          }}
          style={{ marginTop: 16, width: "100%", padding: "16px 20px", border: 0, borderRadius: 14, background: "#10b981", color: "#04110c", fontWeight: 700, fontSize: 17, cursor: "pointer", boxShadow: "0 10px 30px rgba(16,185,129,0.35)" }}
        >
          Google Hesabını Seç ve Devam Et
        </button>
      )}
    </main>
  );
}
