import type { FirebaseApp } from "firebase/app";
import { browserLocalPersistence, getAuth, indexedDBLocalPersistence, initializeAuth, type Auth } from "firebase/auth";
import { isPhoneApp } from "@/native/googleSignIn";

/**
 * getAuth() also prepares Google's popup window. Inside a phone app that window can never answer and
 * every sign-in waits for it, so phones get the same auth without the popup part.
 */
export function authFor(app: FirebaseApp): Auth {
  if (!isPhoneApp()) return getAuth(app);
  try {
    return initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  } catch {
    return getAuth(app); // already initialised for this app: returns the same instance
  }
}
