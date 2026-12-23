/**
 * Face ID / Touch ID / fingerprint inside the phone apps. The browser method (WebAuthn) needs a real web address and
 * does not work there. The key that opens the wrapped vault stays in the iPhone Keychain / Android Keystore; the phone
 * hands it out only after the biometric check. Web and desktop never reach this code.
 */
type BiometryPlugin = {
  status(): Promise<{ available: boolean }>;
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
  return call((bio) => bio.status()).then((state) => Boolean(state.available)).catch(() => false);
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

export async function phoneBioRemove(key: string) {
  if (!hasPhoneBio()) return;
  await call((bio) => bio.remove({ key })).catch(() => undefined);
}
