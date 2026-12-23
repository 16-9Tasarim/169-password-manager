export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function json(body: unknown, status = 200, extra?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...Object.fromEntries(new Headers(extra)) },
  });
}

const NATIVE = new Set(["capacitor://localhost", "ionic://localhost", "https://localhost", "http://localhost"]);

function configuredOrigins() {
  const listed = `${process.env.APP_ORIGIN || ""},${process.env.EXTENSION_ORIGINS || ""}`
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const ids = `${process.env.EXTENSION_IDS || ""}`
    .split(",")
    .map((value) => value.trim())
    .filter((value) => /^[a-z0-9._-]{8,128}$/i.test(value));
  for (const id of ids) {
    listed.push(`chrome-extension://${id}`, `moz-extension://${id}`, `safari-web-extension://${id}`);
  }
  return listed;
}

export function originAllowed(origin: string | null) {
  if (!origin) return false;
  if (NATIVE.has(origin)) return true;
  if (configuredOrigins().includes(origin)) return true;
  try {
    const url = new URL(origin);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (local && (url.protocol === "http:" || url.protocol === "https:")) return true;
  } catch {
    return false;
  }
  return false;
}

export function assertOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return;
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  if (site === "same-origin" || site === "same-site" || site === "none") return;
  if (site === "cross-site") {
    if (originAllowed(origin)) return;
    throw new HttpError(403, "forbidden_origin");
  }
  if (origin && !originAllowed(origin) && origin !== "null") throw new HttpError(403, "forbidden_origin");
}

export function applyCors(req: Request, res: Response) {
  const origin = req.headers.get("origin");
  const headers = new Headers(res.headers);
  if (origin && originAllowed(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "Origin");
    headers.set("access-control-allow-headers", "authorization, content-type");
    headers.set("access-control-allow-methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS");
    headers.set("access-control-max-age", "600");
  }
  return new Response(res.body, { status: res.status, headers });
}

export async function readJson(req: Request, max = 1_000_000, allowEmpty = false): Promise<Record<string, unknown>> {
  const advertised = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(advertised) && advertised > max) throw new HttpError(413, "too_large");
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, "too_large");
  if (!text.trim()) {
    if (allowEmpty) return {};
    throw new HttpError(400, "invalid_input");
  }
  try {
    const data = JSON.parse(text) as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new HttpError(400, "invalid_input");
    return data as Record<string, unknown>;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_input");
  }
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export function emailOf(value: unknown) {
  if (typeof value !== "string") throw new HttpError(400, "invalid_input");
  const email = value.trim().toLowerCase();
  if (email.length < 6 || email.length > 254 || !EMAIL.test(email)) throw new HttpError(400, "invalid_input");
  return email;
}

export function textOf(value: unknown, max: number, opts?: { min?: number; allowEmpty?: boolean }) {
  if (typeof value !== "string") throw new HttpError(400, "invalid_input");
  const text = value.trim();
  if (!opts?.allowEmpty && text.length === 0) throw new HttpError(400, "invalid_input");
  if (text.length > max || text.length < (opts?.min ?? 0)) throw new HttpError(400, "invalid_input");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new HttpError(400, "invalid_input");
  return text;
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function b64Of(value: unknown, max: number) {
  if (typeof value !== "string" || value.length === 0 || value.length > max || !B64.test(value)) {
    throw new HttpError(400, "invalid_input");
  }
  return value;
}

export function boxOf(value: unknown, maxCt = 400_000) {
  if (!value || typeof value !== "object") throw new HttpError(400, "invalid_input");
  const box = value as Record<string, unknown>;
  return { iv: b64Of(box.iv, 64), ct: b64Of(box.ct, maxCt) };
}

export function iso(value: unknown) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function clientIp(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for");
  const raw = (forwarded?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();
  return raw.slice(0, 80);
}

export const COLORS = new Set(["emerald", "cyan", "amber", "teal", "rose", "lime", "orange", "steel"]);

export function colorOf(value: unknown) {
  if (typeof value !== "string" || !COLORS.has(value)) return "emerald";
  return value;
}
