// Renderer wrapper for the 5-attempt local PIN counter.
// Uses Electron main process IPC (userData/pin-attempts.json) on desktop,
// and falls back to localStorage + IndexedDB wipe on web.

import { clearLocalSecretKey } from "@/client/secretKey";

export const MAX_PIN_ATTEMPTS = 5;

export type PinAttemptStatus = {
  count: number;
  max: number;
  remaining: number;
  lockedOut: boolean;
};

function normKey(accountKey: string): string {
  return String(accountKey || "").trim().toLowerCase();
}

function webStorageKey(accountKey: string): string {
  return `pm2-pin-attempts:${normKey(accountKey)}`;
}

function formatStatus(count: number): PinAttemptStatus {
  const safe = Math.max(0, Math.min(MAX_PIN_ATTEMPTS, Number(count) || 0));
  return {
    count: safe,
    max: MAX_PIN_ATTEMPTS,
    remaining: Math.max(0, MAX_PIN_ATTEMPTS - safe),
    lockedOut: safe >= MAX_PIN_ATTEMPTS,
  };
}

export async function getPinAttemptStatus(accountKey: string): Promise<PinAttemptStatus> {
  const norm = normKey(accountKey);
  if (!norm) return formatStatus(0);
  if (typeof window !== "undefined" && window.desktopBridge?.pinAttemptStatus) {
    return await window.desktopBridge.pinAttemptStatus(norm);
  }
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(webStorageKey(norm)) : null;
    return formatStatus(raw ? Number(raw) : 0);
  } catch {
    return formatStatus(0);
  }
}

export async function recordPinFailure(accountKey: string): Promise<PinAttemptStatus> {
  const norm = normKey(accountKey);
  if (!norm) return formatStatus(0);
  if (typeof window !== "undefined" && window.desktopBridge?.pinAttemptFail) {
    const status = await window.desktopBridge.pinAttemptFail(norm);
    if (status.lockedOut) {
      await clearLocalSecretKey(norm).catch(() => undefined);
    }
    return status;
  }
  const current = await getPinAttemptStatus(norm);
  const next = formatStatus(current.count + 1);
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(webStorageKey(norm), String(next.count));
    }
  } catch {
    /* ignore */
  }
  if (next.lockedOut) {
    await clearLocalSecretKey(norm).catch(() => undefined);
  }
  return next;
}

export async function resetPinAttempts(accountKey: string): Promise<PinAttemptStatus> {
  const norm = normKey(accountKey);
  if (!norm) return formatStatus(0);
  if (typeof window !== "undefined" && window.desktopBridge?.pinAttemptReset) {
    return await window.desktopBridge.pinAttemptReset(norm);
  }
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(webStorageKey(norm));
    }
  } catch {
    /* ignore */
  }
  return formatStatus(0);
}
