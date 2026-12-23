"use client";

import { useEffect, useState } from "react";
import { getApps, initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup } from "firebase/auth";
import { EKIP_FIREBASE } from "@/ekip/config";

/**
 * v1.2.4: Ekip Merkezi Google sign-in for the desktop app.
 * Served by the desktop embedded server on http://localhost:<port> (localhost is an
 * authorized domain on the Ekip Merkezi Firebase project) and opened in the system
 * browser, because Google sign-in popups inside Electron and on your-firebase-project.web.app
 * (not authorized on the Ekip project) fail.
 */
function authApp() {
  return getApps().find((row) => row.name === "ekip-desktop-auth") ?? initializeApp({ ...EKIP_FIREBASE }, "ekip-desktop-auth");
}

function readHandoff() {
  const params = new URLSearchParams(window.location.search);
  const port = Number(params.get("port") || sessionStorage.getItem("pm169-ekip-port") || "");
  const state = params.get("state") || sessionStorage.getItem("pm169-ekip-state") || "";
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

export default function EkipAuthPage() {
  const [message, setMessage] = useState("Ekip Merkezi için Google hesabını seç.");
  const [done, setDone] = useState(false);
  const [needClick, setNeedClick] = useState(false);
  const [handoff, setHandoff] = useState<{ port: number; state: string } | null>(null);

  async function chooseGoogle(port: number, state: string) {
    const auth = getAuth(authApp());
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const cred = await signInWithPopup(auth, provider);
    const oauth = GoogleAuthProvider.credentialFromResult(cred);
    const idToken = oauth?.idToken || "";
    if (!idToken && !oauth?.accessToken) throw new Error("missing_token");
    setDone(true);
    setNeedClick(false);
    setMessage("Bağlantı tamamlandı — 169 Password Manager uygulamasına dönülüyor...");
    sendToApp(port, state, idToken, oauth?.accessToken || "");
  }

  useEffect(() => {
    if (window.location.hostname === "127.0.0.1") {
      const next = new URL(window.location.href);
      next.hostname = "localhost";
      window.location.replace(next.toString());
      return;
    }
    const next = readHandoff();
    if (!Number.isInteger(next.port) || next.port < 1024 || next.port > 65535 || next.state.length < 16) {
      setMessage("Bu sayfa 169 Password Manager içinden açılır. Uygulamaya dönüp Ekip Merkezi > Google ile bağlan’a bas.");
      return;
    }
    sessionStorage.setItem("pm169-ekip-port", String(next.port));
    sessionStorage.setItem("pm169-ekip-state", next.state);
    setHandoff(next);
    void chooseGoogle(next.port, next.state).catch((error: unknown) => {
      setNeedClick(true);
      setMessage(`Google ile Ekip Merkezi bağlantısı tamamlanamadı. Yeniden denemek için düğmeye bas. (${errorCode(error)})`);
    });
  }, []);

  return (
    <main style={{ maxWidth: 440, margin: "18vh auto", padding: 24, fontFamily: "sans-serif", textAlign: "center" }}>
      <h1>169 Password Manager</h1>
      <p style={{ fontWeight: 600 }}>Ekip Merkezi Hesabı Bağla</p>
      {done && <p style={{ color: "#10b981", fontSize: 42, margin: "12px 0" }}>✓</p>}
      <p style={{ color: done ? "#10b981" : undefined }}>{message}</p>
      {needClick && handoff && (
        <button
          type="button"
          onClick={() => {
            setNeedClick(false);
            setMessage("Ekip Merkezi için Google hesabını seç.");
            void chooseGoogle(handoff.port, handoff.state).catch((error: unknown) => {
              setNeedClick(true);
              setMessage(`Google ile Ekip Merkezi bağlantısı tamamlanamadı. Yeniden denemek için düğmeye bas. (${errorCode(error)})`);
            });
          }}
          style={{ marginTop: 16, padding: "12px 18px", border: 0, borderRadius: 12, background: "#10b981", color: "#04110c", fontWeight: 700 }}
        >
          Google Hesabını Seç
        </button>
      )}
    </main>
  );
}
