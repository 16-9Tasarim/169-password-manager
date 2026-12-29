// v1.2.67: how far an e-mail reset has come on this device, so the lock screen can say what to do next after the app was
// closed. No password, key or code is kept here: only the step and the time from which the new password opens the vault.

export type ResetProgress = { stage: "mail" | "waiting"; at: number; waitUntil?: number };

/** A reset lapses 25 hours after its request (firestore.rules); a mail step older than a day is not shown any more. */
const KEEP_MS = 25 * 60 * 60 * 1000;
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyFor = (email: string) => `pm169.resetProgress.${email.trim().toLowerCase()}`;

function storage(): StorageLike | null {
  try {
    if (typeof localStorage === "undefined") return null;
    // «Bu benim bilgisayarım değil»: nothing about the account stays behind
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pm169.publicMode") === "1") return sessionStorage;
    return localStorage;
  } catch {
    return null;
  }
}

export function saveResetProgress(email: string, row: ResetProgress, store: StorageLike | null = storage()) {
  try { store?.setItem(keyFor(email), JSON.stringify(row)); } catch { /* storage may be unavailable */ }
}

export function readResetProgress(email: string, now = Date.now(), store: StorageLike | null = storage()): ResetProgress | null {
  try {
    const row = JSON.parse(store?.getItem(keyFor(email)) || "null") as ResetProgress | null;
    if (!row || (row.stage !== "mail" && row.stage !== "waiting") || typeof row.at !== "number") return null;
    if (now - row.at > KEEP_MS || (row.stage === "waiting" && typeof row.waitUntil !== "number")) return null;
    return row;
  } catch {
    return null;
  }
}

export function clearResetProgress(email: string, onlyStage?: ResetProgress["stage"], store: StorageLike | null = storage()) {
  try {
    if (onlyStage && readResetProgress(email, Date.now(), store)?.stage !== onlyStage) return;
    store?.removeItem(keyFor(email));
  } catch { /* storage may be unavailable */ }
}
