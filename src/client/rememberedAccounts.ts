// Accounts remembered on this device so a restart goes straight to the master password screen.
// Only public metadata is stored here (email, label, color, source). Never the master password or vault key.

export type RememberedAccount = {
  accountId: string;
  email: string;
  label: string;
  color: string;
  source: "local" | "ekip";
  count: number;
};

export const REMEMBERED_KEY = "pm169-remembered-accounts";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storage(): StorageLike | null {
  try {
    if (typeof localStorage === "undefined") return null;
    // v1.2.18: «Bu benim bilgisayarım değil» — accounts are remembered only for this tab.
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pm169.publicMode") === "1") return sessionStorage;
    return localStorage;
  } catch {
    return null;
  }
}

function clean(row: unknown): RememberedAccount | null {
  if (!row || typeof row !== "object") return null;
  const raw = row as Partial<RememberedAccount>;
  const accountId = typeof raw.accountId === "string" ? raw.accountId.trim() : "";
  if (!accountId) return null;
  const source = raw.source === "ekip" || accountId.startsWith("ekip:") ? "ekip" : "local";
  const email = typeof raw.email === "string" && raw.email ? raw.email : accountId.startsWith("ekip:") ? accountId.slice(5) : accountId;
  return {
    accountId,
    email,
    label: typeof raw.label === "string" && raw.label ? raw.label : email,
    color: typeof raw.color === "string" && raw.color ? raw.color : "emerald",
    source,
    count: typeof raw.count === "number" && Number.isFinite(raw.count) ? raw.count : 0,
  };
}

export function parseRemembered(raw: string | null | undefined): RememberedAccount[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const rows: RememberedAccount[] = [];
    for (const item of parsed) {
      const row = clean(item);
      if (row && !rows.some((existing) => existing.accountId === row.accountId)) rows.push(row);
    }
    return rows;
  } catch {
    return [];
  }
}

export function readRememberedAccounts(store: StorageLike | null = storage()): RememberedAccount[] {
  try {
    return parseRemembered(store?.getItem(REMEMBERED_KEY));
  } catch {
    return [];
  }
}

function writeAll(rows: RememberedAccount[], store: StorageLike | null) {
  try {
    if (!store) return;
    if (!rows.length) store.removeItem(REMEMBERED_KEY);
    else store.setItem(REMEMBERED_KEY, JSON.stringify(rows));
  } catch {
    /* storage may be unavailable */
  }
}

export function rememberAccount(row: RememberedAccount, store: StorageLike | null = storage()) {
  const next = clean(row);
  if (!next) return;
  const rows = readRememberedAccounts(store);
  const index = rows.findIndex((existing) => existing.accountId === next.accountId);
  if (index >= 0) rows[index] = { ...rows[index], ...next };
  else rows.push(next);
  writeAll(rows, store);
}

export function forgetAccount(accountId: string, store: StorageLike | null = storage()) {
  writeAll(readRememberedAccounts(store).filter((row) => row.accountId !== accountId), store);
}

/** Which screen a locked app shows on startup. */
export function lockedStartupScreen(accountCount: number, onboarding: unknown): "onboarding" | "unlock" | "welcome" {
  if (onboarding) return "onboarding";
  return accountCount > 0 ? "unlock" : "welcome";
}
