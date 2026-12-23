/**
 * Google sign-in inside the phone apps (Capacitor). A popup opens the system browser there and can
 * never answer back, so the phone's own Google sheet is used and only the ID token comes back.
 * Web and desktop never reach this code.
 */
const WEB_CLIENT_ID = "YOUR_OAUTH_CLIENT_ID.apps.googleusercontent.com";
const IOS_CLIENT_ID = "YOUR_OAUTH_CLIENT_ID.apps.googleusercontent.com";

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };
type GoogleSignInPlugin = { signIn(options: { clientId: string }): Promise<{ idToken: string }> };

export function isPhoneApp() {
  if (typeof window === "undefined") return false;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor?.isNativePlatform?.() === true;
}

export async function phoneGoogleIdToken() {
  const { Capacitor, registerPlugin } = await import("@capacitor/core");
  const plugin = registerPlugin<GoogleSignInPlugin>("PM169GoogleSignIn");
  // Capacitor plugins are proxies: never return one from an async function (it would look like a promise).
  const { idToken } = await plugin.signIn({ clientId: Capacitor.getPlatform() === "ios" ? IOS_CLIENT_ID : WEB_CLIENT_ID });
  if (!idToken) throw new Error("google_failed");
  return idToken;
}
