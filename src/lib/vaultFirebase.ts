/** Firebase Hosting addresses that also serve the Google sign-in helper pages (/__/auth/handler). */
export const FIREBASE_HOSTED = ["pm.example.com", "your-firebase-project.web.app"];

/**
 * v1.2.43: on our own Firebase Hosting address the Google sign-in window runs on the SAME site as the page.
 * With the helper on your-firebase-project.firebaseapp.com (another site) Chrome's storage partitioning drops the
 * answer after the account is chosen → «Google giriş penceresi kapatıldı». Desktop (localhost), phone apps and
 * the desktop-auth page keep firebaseapp.com.
 */
export function authDomainFor(host: string | undefined, protocol: string | undefined): string {
  return protocol === "https:" && host && FIREBASE_HOSTED.includes(host) ? host : "your-firebase-project.firebaseapp.com";
}

/** Public Firebase web config for the dedicated 169 vault project. Not a secret. */
export const VAULT_FIREBASE = {
  apiKey: "YOUR_FIREBASE_WEB_API_KEY",
  authDomain: authDomainFor(
    typeof window === "undefined" ? undefined : window.location.hostname,
    typeof window === "undefined" ? undefined : window.location.protocol,
  ),
  projectId: "your-firebase-project",
  storageBucket: "your-firebase-project.firebasestorage.app",
  messagingSenderId: "000000000000",
  appId: "1:000000000000:web:0000000000000000000000",
};

/** v1.2.42: public address (own domain). The Firebase address keeps working: updates, extensions, store links. */
export const VAULT_HOST = "https://pm.example.com";
export const LEGACY_HOST = "https://your-firebase-project.web.app";

export const PRESEEDED_EMAILS = [
  "owner@example.com",
  "office1@example.com",
  "office2@example.com",
  "member@example.com",
] as const;

export const ALLOWLIST_ADMINS = [
  "owner@example.com",
  "office1@example.com",
  "office2@example.com",
] as const;

export const OFFICE_ADMINS = ["office1@example.com", "office2@example.com"] as const;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isPreseeded(email: string) {
  return (PRESEEDED_EMAILS as readonly string[]).includes(normalizeEmail(email));
}

export function isAllowlistAdmin(email: string) {
  return (ALLOWLIST_ADMINS as readonly string[]).includes(normalizeEmail(email));
}

export function isOfficeAdmin(email: string) {
  return (OFFICE_ADMINS as readonly string[]).includes(normalizeEmail(email));
}
