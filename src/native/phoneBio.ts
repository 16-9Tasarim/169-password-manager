/**
 * Face ID / Touch ID / fingerprint inside the phone apps. The browser method (WebAuthn) needs a real web address and
 * does not work there. The key that opens the wrapped vault stays in the iPhone Keychain / Android Keystore; the phone
 * hands it out only after the biometric check. Web and desktop never reach this code.
 */
import { setAppleBio } from "@/client/bioName";

type BiometryPlugin = {
  status(): Promise<{ available: boolean; kind?: string }>;
  save(options: { key: string; secret: string; reason: string }): Promise<void>;
  read(options: { key: string; reason: string }): Promise<{ secret: string }>;
  remove(options: { key: string }): Promise<void>;
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

export function phoneKind(): "ios" | "android" | "" {
  if (typeof window === "undefined") return "";
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  const name = cap?.isNativePlatform?.() === true ? cap.getPlatform?.() : "";
  return name === "ios" || name === "android" ? name : "";
}

export function hasPhoneBio() {
  return phoneKind() !== "";
}

let plugin: BiometryPlugin | null = null;
// Capacitor plugins are proxies: never return one from an async function (it would look like a promise).
async function call<T>(run: (bio: BiometryPlugin) => Promise<T>): Promise<T> {
  const { registerPlugin } = await import("@capacitor/core");
  plugin ??= registerPlugin<BiometryPlugin>("PM169Biometry");
  return run(plugin);
}

export async function phoneBioAvailable() {
  if (!hasPhoneBio()) return false;
  return call((bio) => bio.status()).then((state) => { setAppleBio(state.kind); return Boolean(state.available); }).catch(() => false);
}

/** Asks for the biometric check, then keeps the secret in the Keychain / Keystore. */
export function phoneBioSave(key: string, secret: string, reason: string) {
  return call((bio) => bio.save({ key, secret, reason }));
}

/** The phone shows its biometric check; without it there is no secret. */
export async function phoneBioRead(key: string, reason: string) {
  const { secret } = await call((bio) => bio.read({ key, reason }));
  if (!secret) throw new Error("biometric_failed");
  return secret;
}

// v1.2.53: Face ID / fingerprint turns on by itself after a sign-in on the phone. The mark says this account was asked
// already (turned on, declined or turned off in Settings), so nobody is asked at every unlock.
const AUTO_KEY = "pm169.bioAuto.";
export function bioAutoAsked(key: string) {
  try { return window.localStorage.getItem(AUTO_KEY + key.trim().toLowerCase()) === "1"; } catch { return true; }
}
export function markBioAutoAsked(key: string) {
  if (!hasPhoneBio()) return;
  try { window.localStorage.setItem(AUTO_KEY + key.trim().toLowerCase(), "1"); } catch { /* ignore */ }
}

export async function phoneBioRemove(key: string) {
  if (!hasPhoneBio()) return;
  try { window.localStorage.removeItem(AUTO_KEY + key.trim().toLowerCase()); } catch { /* ignore */ }
  await call((bio) => bio.remove({ key })).catch(() => undefined);
}
