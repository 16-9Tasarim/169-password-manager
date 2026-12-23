import { sql, withTransaction, type Query } from "@/lib/db";
import { HttpError, emailOf, textOf } from "@/server/http";
import { id, type Actor } from "@/server/auth";

export const OFFICE_TEAM_ID = "office-vault";
export const OFFICE_TEAM_NAME = "Office";
export const OFFICE_ADMIN_EMAILS = ["office1@example.com", "office2@example.com"] as const;

export function isOfficeEmail(email: string) {
  return (OFFICE_ADMIN_EMAILS as readonly string[]).includes(email.toLowerCase());
}

export function requireOfficeAdmin(actor: Actor) {
  if (actor.role !== "admin" || actor.isDemo) throw new HttpError(403, "forbidden");
}

export async function signupRestricted() {
  return true;
}

export async function inviteFor(email: string) {
  const rows = await sql<{
    email: string;
    role: string;
    account_kind: string;
    disabled: boolean;
    used_at: string | null;
  }>("select email, role, account_kind, disabled, used_at from account_invites where email = $1", [email]);
  return rows[0] ?? null;
}

export async function assertCanRegister(email: string, demo: boolean) {
  if (demo) throw new HttpError(403, "invite_required");
  const invite = await inviteFor(email);
  if (invite?.disabled) throw new HttpError(403, "account_disabled");
  if (!invite) throw new HttpError(403, "invite_required");
  return { role: invite.role === "admin" ? "admin" : "member", accountKind: invite.account_kind === "office" ? "office" : "personal" };
}

export async function markInviteUsed(email: string) {
  await sql("update account_invites set used_at = now() where email = $1", [email]);
}

export async function reopenInvite(email: string) {
  await sql("update account_invites set used_at = null where email = $1 and disabled = false", [email]);
}

export async function ensureOfficeTeam(userId: string, email: string) {
  if (!isOfficeEmail(email)) return;
  const owner = await sql<{ id: string }>("select id from users where id = $1", [userId]);
  if (!owner[0]) return;
  await withTransaction(async (q) => {
    const existing = await q<{ id: string }>("select id from teams where id = $1", [OFFICE_TEAM_ID]);
    if (!existing[0]) {
      await q("insert into teams (id, name, created_by) values ($1,$2,$3)", [OFFICE_TEAM_ID, OFFICE_TEAM_NAME, userId]);
    }
    await q(
      `insert into team_members (team_id, user_id, email, role) values ($1,$2,$3,'admin')
       on conflict (team_id, user_id) do update set role = 'admin', email = excluded.email`,
      [OFFICE_TEAM_ID, userId, email],
    );
    const peers = await q<{ id: string; email: string }>(
      "select id, email from users where email in ($1, $2) and disabled = false",
      [OFFICE_ADMIN_EMAILS[0], OFFICE_ADMIN_EMAILS[1]],
    );
    for (const peer of peers) {
      await q(
        `insert into team_members (team_id, user_id, email, role) values ($1,$2,$3,'admin')
         on conflict (team_id, user_id) do update set role = 'admin', email = excluded.email`,
        [OFFICE_TEAM_ID, peer.id, peer.email],
      );
    }
  });
}

export async function officePeers() {
  return sql<{ email: string; public_key: string; display_label: string | null; avatar_color: string }>(
    `select email, public_key, display_label, avatar_color from users
     where email in ($1, $2) and disabled = false
     order by email`,
    [OFFICE_ADMIN_EMAILS[0], OFFICE_ADMIN_EMAILS[1]],
  );
}

export async function listOfficeDirectory() {
  const invites = await sql<{
    email: string;
    role: string;
    account_kind: string;
    disabled: boolean;
    used_at: string | null;
    created_at: string;
  }>("select email, role, account_kind, disabled, used_at, created_at from account_invites order by email");
  const users = await sql<{
    email: string;
    role: string;
    account_kind: string;
    disabled: boolean;
    is_demo: boolean;
  }>("select email, role, account_kind, disabled, is_demo from users where is_demo = false order by email");
  const byEmail = new Map(users.map((row) => [row.email, row]));
  return invites.map((invite) => {
    const user = byEmail.get(invite.email);
    return {
      email: invite.email,
      role: user?.role || invite.role,
      accountKind: user?.account_kind || invite.account_kind,
      disabled: Boolean(invite.disabled || user?.disabled),
      registered: Boolean(user),
      usedAt: invite.used_at,
      createdAt: invite.created_at,
    };
  });
}

function roleOf(value: unknown) {
  return value === "admin" ? "admin" : "member";
}

function kindOf(value: unknown) {
  return value === "office" ? "office" : "personal";
}

export async function addInvite(actor: Actor, body: Record<string, unknown>) {
  requireOfficeAdmin(actor);
  const email = emailOf(body.email);
  const role = roleOf(body.role);
  const accountKind = kindOf(body.accountKind ?? body.account_kind);
  await sql(
    `insert into account_invites (id, email, role, account_kind, created_by)
     values ($1,$2,$3,$4,$5)
     on conflict (email) do update set role = excluded.role, account_kind = excluded.account_kind, disabled = false`,
    [id(), email, role, accountKind, actor.email],
  );
  await sql("update users set role = $1, account_kind = $2, disabled = false where email = $3", [role, accountKind, email]);
  return { email, role, accountKind };
}

export async function patchInvite(actor: Actor, body: Record<string, unknown>) {
  requireOfficeAdmin(actor);
  const email = emailOf(body.email);
  const invite = await inviteFor(email);
  if (!invite) throw new HttpError(404, "not_found");
  if (email === actor.email && body.disabled === true) throw new HttpError(409, "cannot_disable_self");
  const role = body.role == null ? invite.role : roleOf(body.role);
  const accountKind = body.accountKind == null && body.account_kind == null ? invite.account_kind : kindOf(body.accountKind ?? body.account_kind);
  const disabled = body.disabled == null ? invite.disabled : Boolean(body.disabled);
  if (invite.role === "admin" && (role !== "admin" || disabled)) {
    const admins = await sql<{ n: number }>(
      "select count(*)::int as n from account_invites where role = 'admin' and disabled = false and email <> $1",
      [email],
    );
    if (Number(admins[0]?.n ?? 0) < 1) throw new HttpError(409, "last_admin");
  }
  await sql("update account_invites set role = $1, account_kind = $2, disabled = $3 where email = $4", [role, accountKind, disabled, email]);
  await sql("update users set role = $1, account_kind = $2, disabled = $3 where email = $4", [role, accountKind, disabled, email]);
  if (disabled) {
    await sql("delete from sessions where user_id in (select id from users where email = $1)", [email]);
  }
  return { email, role, accountKind, disabled };
}

export async function removeInvite(actor: Actor, emailRaw: unknown) {
  requireOfficeAdmin(actor);
  const email = emailOf(emailRaw);
  if (email === actor.email) throw new HttpError(409, "cannot_disable_self");
  const invite = await inviteFor(email);
  if (!invite) throw new HttpError(404, "not_found");
  if (invite.role === "admin") {
    const admins = await sql<{ n: number }>(
      "select count(*)::int as n from account_invites where role = 'admin' and disabled = false and email <> $1",
      [email],
    );
    if (Number(admins[0]?.n ?? 0) < 1) throw new HttpError(409, "last_admin");
  }
  await sql("delete from account_invites where email = $1", [email]);
  await sql("update users set disabled = true where email = $1", [email]);
  await sql("delete from sessions where user_id in (select id from users where email = $1)", [email]);
  await sql("delete from team_members where email = $1 and team_id = $2", [email, OFFICE_TEAM_ID]);
  return { email };
}

export async function patchOfficeSettings(actor: Actor, _body: Record<string, unknown>) {
  requireOfficeAdmin(actor);
  await sql("update office_settings set restrict_signup = true, updated_at = now() where id = 1");
  return { restrictSignup: true };
}

export async function officeSettings() {
  return { restrictSignup: true };
}

export function inviteEmailParam(value: string) {
  return emailOf(decodeURIComponent(value));
}

export function optionalText(value: unknown, max: number) {
  if (value == null || value === "") return "";
  return textOf(value, max, { allowEmpty: true });
}

export async function withOfficeQuery<T>(fn: (query: Query) => Promise<T>) {
  return withTransaction(fn);
}
