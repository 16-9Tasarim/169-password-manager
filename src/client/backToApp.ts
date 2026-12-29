// v1.2.68: the page behind the reset mail ends in the phone's browser. On Android this address brings the app back to the
// front. The app is told nothing (no e-mail, no code): it knows which reset is open (resetProgress.ts).
export const ANDROID_PACKAGE = "com.onaltiyadokuz.passwordmanager";
export const APP_SCHEME = "pm169";

/** null = not an Android browser, or already inside the app. `page` is where the browser stays when the app is missing or older. */
export function backToAppUrl(userAgent: string, insideApp: boolean, page: string): string | null {
  if (insideApp || !/Android/i.test(userAgent)) return null;
  return `intent://reset#Intent;scheme=${APP_SCHEME};package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(page)};end`;
}
