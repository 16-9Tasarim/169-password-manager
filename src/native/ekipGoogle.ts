/**
 * Ekip Merkezi Google sign-in on the phones: the app serves one small page on localhost and opens it in the phone's
 * browser, like the desktop app does. Only the ID token comes back; it is never logged or stored by the native part.
 */
type EkipGooglePlugin = { signIn(options: { email: string; lang: string }): Promise<{ idToken: string }> };

let open = false;
/** The browser is in front for this sign-in (the app ends it after 5 minutes): not a reason to lock the vault. */
export const phoneEkipGoogleOpen = () => open;

export async function phoneEkipGoogleIdToken(email = "") {
  const { registerPlugin } = await import("@capacitor/core");
  const plugin = registerPlugin<EkipGooglePlugin>("PM169EkipGoogle");
  open = true;
  try {
    const { idToken } = await plugin.signIn({ email, lang: document.documentElement.lang === "en" ? "en" : "tr" });
    if (!idToken) throw new Error("google_failed");
    return idToken;
  } finally {
    open = false;
  }
}
