export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterSec: number;
  constructor(status: number, code: string, retryAfterSec = 0) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const { firebaseApi } = await import("@/lib/firebaseVault");
  try {
    return await firebaseApi<T>(path, opts);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "request_failed";
    throw new ApiError(400, code || "request_failed");
  }
}
