import { getApiBase } from "@/client/config";
import { hasPhoneBio, phoneBioAvailable, phoneBioRead } from "@/native/phoneBio";

async function cap() {
  try {
    const mod = await import("@capacitor/core");
    return mod.Capacitor;
  } catch {
    return null;
  }
}

export async function isNative() {
  const capacitor = await cap();
  return Boolean(capacitor?.isNativePlatform());
}

export async function copyText(text: string) {
  try {
    const desk = typeof window !== "undefined" ? (window as unknown as { desktopBridge?: { writeSecretClipboard?: (v: string) => Promise<unknown> } }).desktopBridge : undefined;
    if (desk?.writeSecretClipboard) {
      const res = await desk.writeSecretClipboard(text) as { ok?: boolean } | undefined;
      if (!res || res.ok !== false) return;
    }
  } catch {
    /* fallback below */
  }
  try {
    const capacitor = await cap();
    if (capacitor?.isNativePlatform()) {
      const { Clipboard } = await import("@capacitor/clipboard");
      await Clipboard.write({ string: text });
      return;
    }
  } catch {
    /* web fallback */
  }
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    if (typeof document !== "undefined") {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.pointerEvents = "none";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } finally {
        document.body.removeChild(ta);
      }
    }
  }
}

export async function readClipboard() {
  try {
    const capacitor = await cap();
    if (capacitor?.isNativePlatform()) {
      const { Clipboard } = await import("@capacitor/clipboard");
      const result = await Clipboard.read();
      return result.value || "";
    }
  } catch {
    /* web fallback */
  }
  return navigator.clipboard.readText();
}

export async function clearClipboardIfMatch(expected: string) {
  try {
    if (typeof window !== "undefined" && window.desktopBridge?.clearClipboardIfMatch) {
      await window.desktopBridge.clearClipboardIfMatch(expected);
      return;
    }
    const current = await readClipboard();
    if (current === expected) await copyText("");
  } catch {
    /* clipboard read may be denied; do not wipe an unrelated clipboard */
  }
}

export async function haptic() {
  try {
    const capacitor = await cap();
    if (!capacitor?.isNativePlatform()) return;
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* optional */
  }
}

export async function applyNativeChrome() {
  try {
    const capacitor = await cap();
    if (!capacitor?.isNativePlatform()) return;
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: "#121418" });
    const { SplashScreen } = await import("@capacitor/splash-screen");
    await SplashScreen.hide();
  } catch {
    /* web */
  }
}

export function safeAreaStyle() {
  return {
    paddingTop: "env(safe-area-inset-top)",
    paddingBottom: "env(safe-area-inset-bottom)",
    paddingLeft: "env(safe-area-inset-left)",
    paddingRight: "env(safe-area-inset-right)",
  } as const;
}

export function layoutHint() {
  if (typeof window === "undefined") return "desktop";
  const width = window.innerWidth;
  if (width <= 420) return "cover";
  if (width <= 1100) return "tablet";
  return "desktop";
}

export async function biometricAvailable() {
  if (hasPhoneBio()) return phoneBioAvailable();
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enrollBiometric(email: string, label: string) {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "169 Password Manager", id: window.location.hostname },
      user: { id: userId, name: email, displayName: label || email },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("biometric_unavailable");
  return btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
}

export async function verifyBiometric(credentialId: string) {
  const raw = Uint8Array.from(atob(credentialId), (c) => c.charCodeAt(0));
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: raw }],
      rpId: window.location.hostname,
      userVerification: "required",
      timeout: 60000,
    },
  });
  if (!assertion) throw new Error("biometric_unavailable");
}

export async function confirmPlatformBiometric(email: string, label: string) {
  if (window.desktopBridge?.bioStatus) {
    const status = await window.desktopBridge.bioStatus();
    if (status.available) {
      await window.desktopBridge.bioUnlock?.(email, label);
      return;
    }
  }
  if (hasPhoneBio()) { await phoneBioRead(email, label); return; }
  const available = await biometricAvailable();
  if (!available) throw new Error("biometric_unavailable");
  const { idbGet } = await import("@/client/idb");
  const row = await idbGet<{ credentialId?: string }>("remember", email);
  if (!row?.credentialId) throw new Error("biometric_unenrolled");
  await verifyBiometric(row.credentialId);
}

export function apiOrigin() {
  return getApiBase() || (typeof window !== "undefined" ? window.location.origin : "");
}
