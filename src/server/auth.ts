import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { HttpError, clientIp } from "@/server/http";

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function scryptAsync(password: Buffer, salt: Buffer, keylen: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, keylen, SCRYPT, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

export type Actor = {
  id: string;
  email: string;
  plan: string;
  isDemo: boolean;
  sessionId: string;
  role: string;
  accountKind: string;
};

export function id() {
  return crypto.randomUUID();
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

async function pepper() {
  const rows = await sql<{ value: string }>("select value from server_kv where key = 'pepper'");
  if (rows[0]?.value) return rows[0].value;
  const created = randomBytes(32).toString("base64");
  await sql("insert into server_kv (key, value) values ('pepper', $1) on conflict (key) do nothing", [created]);
  const again = await sql<{ value: string }>("select value from server_kv where key = 'pepper'");
  if (!again[0]?.value) throw new HttpError(500, "server_error");
  return again[0].value;
}

export async function fakeSalt(email: string) {
  const key = await pepper();
  return createHmac("sha256", key).update(`salt:${email}`).digest("base64");
}

export async function ipHash(req: Request) {
  const key = await pepper();
  return createHmac("sha256", key).update(clientIp(req)).digest("hex");
}

export async function hashVerifier(verifierB64: string, saltB64: string) {
  const verifier = Buffer.from(verifierB64, "base64");
  const salt = Buffer.from(saltB64, "base64");
  if (verifier.length < 16 || verifier.length > 64 || salt.length < 16) throw new HttpError(400, "invalid_input");
  const out = await scryptAsync(verifier, salt, 32);
  return out.toString("base64");
}

export function sameHash(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function rateLimit(bucket: string, limit: number, minutes: number, failuresOnly = false) {
  await sql("delete from login_attempts where created_at < now() - interval '2 days'");
  const rows = await sql<{ n: number }>(
    `select count(*)::int as n from login_attempts
     where bucket = $1 and created_at > now() - make_interval(mins => $2)
       and ($3::boolean = false or success = false)`,
    [bucket, minutes, failuresOnly],
  );
  if (Number(rows[0]?.n ?? 0) >= limit) throw new HttpError(429, "rate_limited");
}

export async function markAttempt(bucket: string, success: boolean) {
  await sql("insert into login_attempts (bucket, success) values ($1, $2)", [bucket, success]);
}

export async function audit(userId: string, eventType: string, detail?: string | null) {
  const safe = detail ? detail.replace(/[\r\n]/g, " ").slice(0, 180) : null;
  await sql("insert into audit_events (id, user_id, event_type, detail) values ($1, $2, $3, $4)", [
    id(),
    userId,
    eventType.slice(0, 60),
    safe,
  ]);
}

export async function actorFrom(req: Request): Promise<Actor> {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token.length < 20 || token.length > 200) throw new HttpError(401, "unauthorized");
  const rows = await sql<{
    session_id: string;
    id: string;
    email: string;
    plan: string;
    is_demo: boolean;
    role: string;
    account_kind: string;
    disabled: boolean;
  }>(
    `select s.id as session_id, u.id, u.email, u.plan, u.is_demo, u.role, u.account_kind, u.disabled
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  const row = rows[0];
  if (!row) throw new HttpError(401, "unauthorized");
  if (row.disabled) throw new HttpError(403, "account_disabled");
  return { id: row.id, email: row.email, plan: row.plan, isDemo: row.is_demo, sessionId: row.session_id, role: row.role || "member", accountKind: row.account_kind || "personal" };
}

export async function issueSession(userId: string, req: Request) {
  const token = randomBytes(32).toString("base64url");
  const sid = id();
  const agent = (req.headers.get("user-agent") || "").slice(0, 180);
  await sql(
    `insert into sessions (id, user_id, token_hash, expires_at, user_agent, vault_locked)
     values ($1, $2, $3, now() + interval '14 days', $4, true)`,
    [sid, userId, sha256(token), agent],
  );
  return token;
}

export function newServerSalt() {
  return randomBytes(16).toString("base64");
}
