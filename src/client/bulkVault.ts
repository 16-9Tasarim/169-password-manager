export const FIRESTORE_BATCH_SIZE = 400;

export type VaultJobKind = "clear" | "import" | "dedupe";

export type VaultJob = {
  id: string;
  kind: VaultJobKind;
  accountId: string;
  done: number;
  total: number;
  label: string;
};

export function chunkArray<T>(items: readonly T[], size = FIRESTORE_BATCH_SIZE): T[][] {
  const chunkSize = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export function createVaultJob(kind: VaultJobKind, accountId: string, total: number, label: string): VaultJob {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return { id, kind, accountId, done: 0, total: Math.max(0, total), label };
}

export function updateVaultJobProgress(
  job: VaultJob | null,
  id: string,
  done: number,
  total: number,
  label?: string,
): VaultJob | null {
  if (!job || job.id !== id) return job;
  const safeTotal = Math.max(0, total);
  const safeDone = Math.max(0, safeTotal ? Math.min(done, safeTotal) : done);
  return {
    ...job,
    done: safeDone,
    total: safeTotal,
    ...(label !== undefined ? { label } : {}),
  };
}

export function vaultJobPercent(job: Pick<VaultJob, "done" | "total">): number {
  if (job.total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((job.done / job.total) * 100)));
}
