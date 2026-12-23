// v1.2.8 — office-vault optimistic concurrency helpers (pure, unit-tested).
/** v1.2.8: Firestore Timestamp → ISO (null if missing / pending). */
export function tsIso(value: unknown): string | null {
  const v = value as { toMillis?: () => number; seconds?: number } | null | undefined;
  if (!v) return null;
  if (typeof v.toMillis === "function") return new Date(v.toMillis()).toISOString();
  if (typeof v.seconds === "number") return new Date(v.seconds * 1000).toISOString();
  return null;
}

/** v1.2.8: true when the server copy changed after this device loaded it (someone else saved meanwhile). */
export function isStaleEdit(loadedIso: string | null, serverIso: string | null): boolean {
  if (!loadedIso || !serverIso) return false;
  return new Date(serverIso).getTime() > new Date(loadedIso).getTime();
}
