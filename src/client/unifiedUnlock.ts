// v1.2.5: one app unlock (Windows Hello / PIN / master password on any account) opens every
// linked account that this device already remembers. Pure orchestration so it is unit-testable.

export type SiblingCandidate = { accountId: string; source?: string; locked: boolean; pendingTotp?: boolean };

export function siblingIdsToUnlock(accounts: SiblingCandidate[], primaryId: string, remembered: Set<string> | string[]) {
  const known = remembered instanceof Set ? remembered : new Set(remembered);
  return accounts
    .filter((account) => account.accountId !== primaryId && account.locked && !account.pendingTotp)
    .filter((account) => account.source !== "demo")
    .filter((account) => known.has(account.accountId))
    .map((account) => account.accountId);
}

/** Runs every sibling unlock in parallel; a failing sibling never rejects the whole batch. */
export async function unlockSiblingsSettled(
  ids: string[],
  unlockOne: (accountId: string) => Promise<boolean>,
): Promise<{ opened: string[]; failed: string[] }> {
  const results = await Promise.allSettled(ids.map((id) => unlockOne(id)));
  const opened: string[] = [];
  const failed: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled" && result.value) opened.push(ids[index]);
    else failed.push(ids[index]);
  });
  return { opened, failed };
}

export type PendingEkipRef<T> = { current: T | null };

/** Clears the pending Ekip Merkezi vault-password prompt (modal cancel). */
export function resetPendingEkip<T>(ref: PendingEkipRef<T>): null {
  ref.current = null;
  return null;
}
