// v1.1.7: decide how a locked account should be opened with the master password.
// After an app restart, remembered accounts are hydrated without an in-memory
// token / encPriv. For Google-created vaults the Firebase account has no
// email/password credential, so falling back to signInWithEmailAndPassword
// always fails. In that case we reuse the persisted Firebase (Google) session.
export type UnlockRoute = "memory" | "persisted_session" | "password_login";

export function chooseUnlockRoute(
  account: { token?: string | null; encPrivCt?: string | null } | null | undefined,
  hasPersistedSession: boolean,
): UnlockRoute {
  if (account?.token && account.encPrivCt) return "memory";
  if (hasPersistedSession) return "persisted_session";
  return "password_login";
}

export function isSessionMissingCode(code: string) {
  return code === "invalid_credentials" || code === "auth/invalid-credential" || code === "recover_signin" || code === "unauthenticated";
}

export function isProviderMismatchCode(code: string) {
  return (
    code === "invalid_credentials" ||
    code === "auth/invalid-credential" ||
    code === "auth/invalid-login-credentials" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found" ||
    code === "auth/operation-not-allowed" ||
    code === "account_missing"
  );
}

export function requiresTotpChallenge(
  secrets: { totpEnabled?: boolean; totpSecret?: string | null } | null | undefined,
  skipTotp = false,
): boolean {
  return !skipTotp && Boolean(secrets?.totpEnabled && secrets.totpSecret && secrets.totpSecret.trim());
}

export function verifyUnlockState(
  account: { locked: boolean; pendingTotp?: boolean } | null | undefined,
): "unlocked" | "pending_totp" | "failed" {
  if (!account) return "failed";
  if (!account.locked) return "unlocked";
  if (account.pendingTotp) return "pending_totp";
  return "failed";
}
