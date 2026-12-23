export type OnboardingState = { email: string; step: "create" | "unlock"; google: boolean } | null;

export type VaultSurface = "welcome" | "onboarding" | "vault" | "overlay";

export function vaultSurface(unlocked: boolean, onboarding: OnboardingState): VaultSurface {
  if (onboarding && unlocked) return "overlay";
  if (onboarding) return "onboarding";
  if (!unlocked) return "welcome";
  return "vault";
}

export function appendVaultAccount<T extends { accountId: string }>(accounts: T[], next: T) {
  return [...accounts.filter((account) => account.accountId !== next.accountId), next];
}

export function addedBesideExisting(accounts: { accountId: string; email?: string }[], email: string) {
  return accounts.some((account) => account.accountId !== email && account.email !== email);
}

type AccountIdentity = { accountId: string; source?: string; user: { email: string } };

/** Same matching rule as the vault's patch(): by accountId, or by email for non-Ekip accounts. */
export function matchesAccountId(account: AccountIdentity, id: string) {
  return account.accountId === id || (account.source !== "ekip" && account.user.email === id);
}

/**
 * Upsert used when an account must wait for TOTP verification. On a fresh first-run device
 * the account list is empty, so a plain map() would silently drop the new account.
 */
export function upsertPendingTotpAccount<T extends AccountIdentity>(
  prev: T[],
  id: string,
  update: (account: T) => T,
  create: () => T,
): T[] {
  if (prev.some((account) => matchesAccountId(account, id))) {
    return prev.map((account) => (matchesAccountId(account, id) ? update(account) : account));
  }
  return [...prev, create()];
}

/** True when the account (unlocked or waiting for TOTP) is present in the list. */
export function accountPresent<T extends AccountIdentity>(accounts: T[], id: string) {
  return accounts.some((account) => matchesAccountId(account, id));
}

/** WebAuthn RP ID: the current page host ("localhost" on the embedded desktop origin). */
export function webAuthnRpId(hostname: string) {
  return hostname;
}
