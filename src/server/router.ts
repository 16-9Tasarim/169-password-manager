import { sql, withTransaction, type Query } from "@/lib/db";
import {
  actorFrom,
  audit,
  fakeSalt,
  hashVerifier,
  id,
  ipHash,
  issueSession,
  markAttempt,
  newServerSalt,
  rateLimit,
  sameHash,
  sha256,
  type Actor,
} from "@/server/auth";
import {
  applyCors,
  assertOrigin,
  b64Of,
  boxOf,
  colorOf,
  emailOf,
  HttpError,
  iso,
  json,
  readJson,
  textOf,
} from "@/server/http";
import {
  addInvite,
  assertCanRegister,
  ensureOfficeTeam,
  listOfficeDirectory,
  markInviteUsed,
  officePeers,
  officeSettings,
  patchInvite,
  patchOfficeSettings,
  removeInvite,
  reopenInvite,
  requireOfficeAdmin,
} from "@/server/office";

type Row = Record<string, unknown>;

function boxJson(value: unknown) {
  const box = boxOf(value);
  return JSON.stringify(box);
}

function parseBox(value: unknown) {
  if (typeof value !== "string") return { iv: "", ct: "" };
  try {
    return boxOf(JSON.parse(value));
  } catch {
    return { iv: "", ct: "" };
  }
}

function wrapsOf(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "invalid_input");
  const wraps: Record<string, string> = {};
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length < 1 || entries.length > 40) throw new HttpError(400, "invalid_input");
  for (const [email, wrapped] of entries) wraps[emailOf(email)] = b64Of(wrapped, 800);
  return wraps;
}

function dateOrNull(value: unknown) {
  if (value == null || value === "") return null;
  const text = textOf(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new HttpError(400, "invalid_input");
  return text;
}

function presentUser(row: Row) {
  return {
    id: String(row.id),
    email: String(row.email),
    plan: String(row.plan),
    isDemo: Boolean(row.is_demo),
    displayLabel: row.display_label ? String(row.display_label) : "",
    avatarColor: String(row.avatar_color || "emerald"),
    alternateEmail: row.alternate_email ? String(row.alternate_email) : "",
    publicKey: String(row.public_key),
    encPriv: parseBox(row.enc_priv),
    recPriv: parseBox(row.rec_priv),
    kdfSalt: String(row.kdf_salt),
    role: String(row.role || "member"),
    accountKind: String(row.account_kind || "personal"),
    disabled: Boolean(row.disabled),
    devUnlock: false,
  };
}

async function userByEmail(email: string) {
  const rows = await sql<Row>("select * from users where email = $1", [email]);
  return rows[0] ?? null;
}

async function loginBucket(req: Request, email: string) {
  return `login:${sha256(email)}:${await ipHash(req)}`;
}

export async function dispatch(req: Request, path: string[]) {
  try {
    if (req.method === "OPTIONS") return applyCors(req, new Response(null, { status: 204 }));
    assertOrigin(req);
    return applyCors(req, await route(req, path));
  } catch (error) {
    if (error instanceof HttpError) {
      const body: Record<string, unknown> = { error: error.code };
      if (error.code === "rate_limited") body.retryAfterSec = 900;
      return applyCors(req, json(body, error.status));
    }
    console.error("request_failed", path.join("/"), error instanceof Error ? error.name : "error");
    return applyCors(req, json({ error: "server_error" }, 500));
  }
}

async function route(req: Request, path: string[]) {
  const method = req.method;
  const key = `${method} ${path.join("/")}`;
  if (key === "GET health") return json({ ok: true, service: "169 Password Manager" });
  if (key === "POST auth/prepare") return prepare(req);
  if (key === "POST auth/register") return register(req);
  if (key === "POST auth/login") return login(req);
  if (key === "POST auth/recover") return recover(req);
  const actor = await actorFrom(req);
  if (key === "POST auth/reset-request") return createReset(req, actor);
  if (key === "POST auth/logout") return logout(actor);
  if (key === "POST auth/verify") return verify(req, actor);
  if (key === "POST auth/change-password") return changePassword(req, actor);
  if (key === "GET me") {
    await ensureOfficeTeam(actor.id, actor.email);
    return json({ user: presentUser((await sql<Row>("select * from users where id = $1", [actor.id]))[0]), devUnlock: false });
  }
  if (key === "PATCH me") return patchMe(req, actor);
  if (key === "DELETE account") return deleteAccount(req, actor);
  if (key === "GET sessions") return listSessions(actor);
  if (method === "DELETE" && path[0] === "sessions" && path[1]) return revokeSession(actor, path[1]);
  if (key === "POST session/lock") return setLock(req, actor);
  if (key === "GET session/lock") return getLock(actor);
  if (key === "GET vault/summary") return summary(actor);
  if (key === "GET vault/items") return listItems(actor);
  if (key === "POST vault/items") return createItem(req, actor);
  if (key === "POST vault/items/batch") return createBatch(req, actor);
  if (key === "POST vault/items/import-sealed") return importSealed(req, actor);
  if (method === "PATCH" && path[0] === "vault" && path[1] === "items" && path[2] && !path[3]) return updateItem(req, actor, path[2]);
  if (method === "DELETE" && path[0] === "vault" && path[1] === "items" && path[2] && !path[3]) return deleteItem(actor, path[2]);
  if (method === "POST" && path[0] === "vault" && path[1] === "items" && path[3] === "restore") return restoreItem(actor, path[2]);
  if (method === "GET" && path[0] === "vault" && path[1] === "items" && path[3] === "revisions") return listRevisions(actor, path[2]);
  if (method === "POST" && path[0] === "vault" && path[1] === "items" && path[3] === "revisions" && path[5] === "restore") {
    return restoreRevision(actor, path[2], path[4]);
  }
  if (method === "POST" && path[0] === "vault" && path[1] === "items" && path[3] === "acl") return updateAcl(req, actor, path[2]);
  if (method === "GET" && path[0] === "blobs" && path[1]) return getBlob(actor, path[1]);
  if (method === "PUT" && path[0] === "blobs" && path[1]) return putBlob(req, actor, path[1]);
  if (key === "GET keys") return lookupKey(req, actor);
  if (key === "GET teams") return listTeams(actor);
  if (key === "POST teams") return createTeam(req, actor);
  if (method === "POST" && path[0] === "teams" && path[2] === "members" && !path[3]) return addMember(req, actor, path[1]);
  if (method === "PATCH" && path[0] === "teams" && path[2] === "members") return setRole(req, actor, path[1]);
  if (method === "DELETE" && path[0] === "teams" && path[2] === "members") return removeMember(req, actor, path[1]);
  if (key === "GET reset-requests") return listResets(actor);
  if (method === "POST" && path[0] === "reset-requests" && path[2] === "rewrapped") return rewrap(req, actor, path[1]);
  if (method === "POST" && path[0] === "reset-requests" && path[2] === "approve") return approveReset(req, actor, path[1]);
  if (method === "POST" && path[0] === "reset-requests" && path[2] === "reject") return rejectReset(actor, path[1]);
  if (key === "GET emergency") return listEmergency(actor);
  if (key === "POST emergency") return createEmergency(req, actor);
  if (method === "POST" && path[0] === "emergency" && path[2] === "seals") return setSeals(req, actor, path[1]);
  if (method === "POST" && path[0] === "emergency" && path[2] === "request") return requestEmergency(actor, path[1]);
  if (method === "POST" && path[0] === "emergency" && path[2] === "approve") return approveEmergency(actor, path[1]);
  if (method === "POST" && path[0] === "emergency" && path[2] === "release") return releaseEmergency(actor, path[1]);
  if (method === "POST" && path[0] === "emergency" && path[2] === "revoke") return revokeEmergency(actor, path[1]);
  if (key === "GET snapshots") return listSnapshots(actor);
  if (key === "POST snapshots") return createSnapshot(req, actor);
  if (method === "POST" && path[0] === "snapshots" && path[2] === "restore") return restoreSnapshot(req, actor, path[1]);
  if (method === "DELETE" && path[0] === "snapshots" && path[1]) return deleteSnapshot(actor, path[1]);
  if (key === "GET audit") return listAudit(actor);
  if (key === "POST handoff") return createHandoff(req, actor);
  if (key === "POST handoff/claim") return claimHandoff(req, actor);
  if (key === "POST pairing") return createHandoff(req, actor, 8);
  if (key === "POST pairing/claim") return claimHandoff(req, actor);
  if (key === "GET office/settings") {
    requireOfficeAdmin(actor);
    return json(await officeSettings());
  }
  if (key === "PATCH office/settings") return json(await patchOfficeSettings(actor, await readJson(req)));
  if (key === "GET office/members") {
    requireOfficeAdmin(actor);
    return json({ members: await listOfficeDirectory(), ...(await officeSettings()) });
  }
  if (key === "POST office/members") return json(await addInvite(actor, await readJson(req)));
  if (key === "PATCH office/members") return json(await patchInvite(actor, await readJson(req)));
  if (key === "DELETE office/members") {
    const body = await readJson(req);
    return json(await removeInvite(actor, body.email));
  }
  if (key === "GET office/peers") {
    if (actor.accountKind !== "office" && actor.role !== "admin") throw new HttpError(403, "forbidden");
    const peers = await officePeers();
    return json({
      peers: peers.map((peer) => ({
        email: peer.email,
        publicKey: peer.public_key,
        displayLabel: peer.display_label || "",
        avatarColor: peer.avatar_color,
      })),
    });
  }
  throw new HttpError(404, "not_found");
}

async function prepare(req: Request) {
  const body = await readJson(req);
  const email = emailOf(body.email);
  await rateLimit(`prepare:${await ipHash(req)}`, 40, 15);
  const user = await userByEmail(email);
  const kdfSalt = user ? String(user.kdf_salt) : await fakeSalt(email);
  return json({ kdf: "pbkdf2-sha256", iterations: 600000, kdfSalt });
}

async function register(req: Request) {
  const body = await readJson(req, 200_000);
  const email = emailOf(body.email);
  const demo = Boolean(body.demo) || email.endsWith("@demo.169.local");
  const bucket = `register:${await ipHash(req)}`;
  await rateLimit(bucket, 8, 60);
  await markAttempt(bucket, false);
  if (demo) throw new HttpError(403, "invite_required");
  if (await userByEmail(email)) throw new HttpError(409, "email_in_use");
  const access = await assertCanRegister(email, false);
  const kdfSalt = b64Of(body.kdfSalt, 128);
  const authVerifier = b64Of(body.authVerifier, 128);
  const recoveryVerifier = b64Of(body.recoveryVerifier, 128);
  const serverSalt = newServerSalt();
  const recoverySalt = newServerSalt();
  const userId = id();
  await sql(
    `insert into users (id, email, kdf_salt, server_salt, auth_hash, recovery_hash, public_key, enc_priv, rec_priv, plan, is_demo, display_label, avatar_color, role, account_kind)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      userId,
      email,
      kdfSalt,
      serverSalt,
      await hashVerifier(authVerifier, serverSalt),
      `${recoverySalt}.${await hashVerifier(recoveryVerifier, recoverySalt)}`,
      b64Of(body.publicKey, 4000),
      boxJson(body.encPriv),
      boxJson(body.recPriv),
      "pro",
      false,
      body.displayLabel ? textOf(body.displayLabel, 40) : email.split("@")[0].slice(0, 40),
      colorOf(body.avatarColor),
      access.role,
      access.accountKind,
    ],
  );
  await markInviteUsed(email);
  await ensureOfficeTeam(userId, email);
  await audit(userId, "register", "account");
  const token = await issueSession(userId, req);
  const user = await userByEmail(email);
  return json({ token, user: presentUser(user!) });
}

async function checkVerifier(email: string, verifier: string) {
  const user = await userByEmail(email);
  const salt = user ? String(user.server_salt) : await fakeSalt(`auth:${email}`);
  const hash = await hashVerifier(verifier, salt);
  const ok = Boolean(user && sameHash(hash, String(user.auth_hash)));
  return { user, ok };
}

async function login(req: Request) {
  const body = await readJson(req);
  const email = emailOf(body.email);
  const bucket = await loginBucket(req, email);
  const ipBucket = `login-ip:${await ipHash(req)}`;
  await rateLimit(bucket, 10, 15, true);
  await rateLimit(ipBucket, 30, 15, true);
  const { user, ok } = await checkVerifier(email, b64Of(body.authVerifier, 128));
  await markAttempt(bucket, ok);
  await markAttempt(ipBucket, ok);
  if (!ok || !user) {
    if (user) await audit(String(user.id), "login_failed", null);
    throw new HttpError(401, "invalid_credentials");
  }
  if (user.disabled) throw new HttpError(403, "account_disabled");
  await ensureOfficeTeam(String(user.id), email);
  const token = await issueSession(String(user.id), req);
  await audit(String(user.id), "login_success", null);
  return json({ token, user: presentUser(user) });
}

async function recover(req: Request) {
  const body = await readJson(req);
  const email = emailOf(body.email);
  const bucket = `recover:${sha256(email)}:${await ipHash(req)}`;
  await rateLimit(bucket, 8, 15, true);
  const user = await userByEmail(email);
  const salt = user ? String(user.server_salt) : await fakeSalt(`rec:${email}`);
  // Recovery hash uses its own salt stored beside the hash. We stored recovery_hash
  // from a dedicated salt that is not returned. Re-derive by storing salt inside recovery_hash record.
  // The register path hashed recovery with recoverySalt but did not persist that salt.
  // Persist scheme: recovery_hash column is "salt.scrypt" so verification does not need the auth salt.
  const packed = user ? String(user.recovery_hash) : "";
  const [recSalt, recHash] = packed.includes(".") ? packed.split(".") : ["", packed];
  let ok = false;
  if (recSalt && recHash) {
    const hash = await hashVerifier(b64Of(body.recoveryVerifier, 128), recSalt);
    ok = Boolean(user && sameHash(hash, recHash));
  } else if (user) {
    const hash = await hashVerifier(b64Of(body.recoveryVerifier, 200), salt);
    ok = sameHash(hash, packed);
  } else {
    await hashVerifier(b64Of(body.recoveryVerifier, 128), salt);
  }
  await markAttempt(bucket, ok);
  if (!ok || !user) throw new HttpError(401, "invalid_credentials");
  if (user.disabled) throw new HttpError(403, "account_disabled");
  const token = await issueSession(String(user.id), req);
  await audit(String(user.id), "recover", null);
  return json({ token, user: presentUser(user) });
}

async function verify(req: Request, actor: Actor) {
  const body = await readJson(req);
  const bucket = await loginBucket(req, actor.email);
  await rateLimit(bucket, 10, 15, true);
  const { ok } = await checkVerifier(actor.email, b64Of(body.authVerifier, 128));
  await markAttempt(bucket, ok);
  if (!ok) throw new HttpError(401, "invalid_credentials");
  return json({ ok: true });
}

async function changePassword(req: Request, actor: Actor) {
  const body = await readJson(req, 200_000);
  await rateLimit(`pw:${actor.id}`, 6, 60, true);
  let ok = false;
  if (typeof body.recoveryVerifier === "string") {
    const user = await userByEmail(actor.email);
    const packed = user ? String(user.recovery_hash) : "";
    const [recSalt, recHash] = packed.includes(".") ? packed.split(".") : ["", packed];
    if (recSalt && recHash) {
      const hash = await hashVerifier(b64Of(body.recoveryVerifier, 128), recSalt);
      ok = sameHash(hash, recHash);
    }
  } else {
    ok = (await checkVerifier(actor.email, b64Of(body.authVerifier, 128))).ok;
  }
  if (!ok) {
    await markAttempt(`pw:${actor.id}`, false);
    throw new HttpError(401, "invalid_credentials");
  }
  const serverSalt = newServerSalt();
  const keep = Boolean(body.keepRecovery);
  if (keep) {
    await sql(
      `update users set kdf_salt = $1, server_salt = $2, auth_hash = $3, enc_priv = $4 where id = $5`,
      [b64Of(body.newKdfSalt, 128), serverSalt, await hashVerifier(b64Of(body.newAuthVerifier, 128), serverSalt), boxJson(body.newEncPriv), actor.id],
    );
  } else {
    const recoverySalt = newServerSalt();
    const recoveryHash = `${recoverySalt}.${await hashVerifier(b64Of(body.newRecoveryVerifier, 128), recoverySalt)}`;
    await sql(
      `update users set kdf_salt = $1, server_salt = $2, auth_hash = $3, enc_priv = $4, rec_priv = $5, recovery_hash = $6 where id = $7`,
      [
        b64Of(body.newKdfSalt, 128),
        serverSalt,
        await hashVerifier(b64Of(body.newAuthVerifier, 128), serverSalt),
        boxJson(body.newEncPriv),
        boxJson(body.newRecPriv),
        recoveryHash,
        actor.id,
      ],
    );
  }
  await audit(actor.id, "password_change", null);
  return json({ ok: true });
}

async function logout(actor: Actor) {
  await sql("delete from sessions where id = $1", [actor.sessionId]);
  await audit(actor.id, "logout", null);
  return json({ ok: true });
}

async function patchMe(req: Request, actor: Actor) {
  const body = await readJson(req);
  const label = body.displayLabel == null ? null : textOf(body.displayLabel, 40, { allowEmpty: true });
  const color = body.avatarColor == null ? null : colorOf(body.avatarColor);
  const alt = body.alternateEmail == null || body.alternateEmail === "" ? null : emailOf(body.alternateEmail);
  await sql(
    `update users set
      display_label = coalesce($1, display_label),
      avatar_color = coalesce($2, avatar_color),
      alternate_email = case when $3::boolean then $4 else alternate_email end
     where id = $5`,
    [label, color, body.alternateEmail !== undefined, alt, actor.id],
  );
  await audit(actor.id, "profile_change", null);
  const user = (await sql<Row>("select * from users where id = $1", [actor.id]))[0];
  return json({ user: presentUser(user) });
}

async function deleteAccount(req: Request, actor: Actor) {
  const body = await readJson(req);
  const { ok } = await checkVerifier(actor.email, b64Of(body.authVerifier, 128));
  if (!ok) throw new HttpError(401, "invalid_credentials");
  const blocked = await sql<{ id: string }>(
    `select t.id from teams t
     join team_members me on me.team_id = t.id and me.user_id = $1 and me.role = 'admin'
     where exists (select 1 from team_members o where o.team_id = t.id and o.user_id <> $1)
       and not exists (select 1 from team_members o where o.team_id = t.id and o.role = 'admin' and o.user_id <> $1)`,
    [actor.id],
  );
  if (blocked.length) throw new HttpError(409, "transfer_admin");
  await withTransaction(async (q) => {
    await q(
      `delete from teams where id in (
        select team_id from team_members where user_id = $1
        and team_id not in (select team_id from team_members where user_id <> $1)
      )`,
      [actor.id],
    );
    await q(
      `update teams set created_by = (
         select user_id from team_members m where m.team_id = teams.id and m.role = 'admin' and m.user_id <> $1 limit 1
       ) where created_by = $1 and exists (
         select 1 from team_members m where m.team_id = teams.id and m.role = 'admin' and m.user_id <> $1
       )`,
      [actor.id],
    );
    const shared = await q<{ item_id: string; wraps: string }>(
      `select i.id as item_id, i.wraps from vault_items i
       join item_acl a on a.item_id = i.id and a.email = $1
       where i.owner_id <> $2`,
      [actor.email, actor.id],
    );
    for (const row of shared) {
      const wraps = JSON.parse(String(row.wraps)) as Record<string, string>;
      delete wraps[actor.email];
      await q("update vault_items set wraps = $1 where id = $2", [JSON.stringify(wraps), row.item_id]);
    }
    await q("delete from item_acl where email = $1", [actor.email]);
    await q("delete from emergency_contacts where contact_email = $1", [actor.email]);
    await q("delete from reset_requests where email = $1", [actor.email]);
    await q("delete from users where id = $1", [actor.id]);
  });
  await reopenInvite(actor.email);
  return json({ ok: true });
}

async function listSessions(actor: Actor) {
  const rows = await sql<Row>(
    `select id, created_at, expires_at, user_agent, vault_locked from sessions where user_id = $1 order by created_at desc limit 30`,
    [actor.id],
  );
  return json({
    sessions: rows.map((row) => ({
      id: String(row.id),
      createdAt: iso(row.created_at),
      expiresAt: iso(row.expires_at),
      userAgent: String(row.user_agent || ""),
      locked: Boolean(row.vault_locked),
      current: String(row.id) === actor.sessionId,
    })),
  });
}

async function revokeSession(actor: Actor, sessionId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new HttpError(400, "invalid_input");
  await sql("delete from sessions where id = $1 and user_id = $2", [sessionId, actor.id]);
  await audit(actor.id, "device_revoke", null);
  return json({ ok: true });
}

async function setLock(req: Request, actor: Actor) {
  const body = await readJson(req);
  if (typeof body.locked !== "boolean") throw new HttpError(400, "invalid_input");
  await sql("update sessions set vault_locked = $1 where id = $2", [body.locked, actor.sessionId]);
  return json({ locked: body.locked });
}

async function getLock(actor: Actor) {
  const rows = await sql<{ vault_locked: boolean }>("select vault_locked from sessions where id = $1", [actor.sessionId]);
  return json({ locked: Boolean(rows[0]?.vault_locked) });
}

async function summary(actor: Actor) {
  const rows = await sql<{ n: number }>(
    `select count(*)::int as n from vault_items i
     join item_acl a on a.item_id = i.id and a.email = $1
     where i.deleted_at is null`,
    [actor.email],
  );
  return json({ count: Number(rows[0]?.n ?? 0) });
}

function presentItem(row: Row, acl: Row[]) {
  return {
    id: String(row.id),
    teamId: row.team_id ? String(row.team_id) : null,
    iv: String(row.iv),
    ct: String(row.ct),
    wraps: JSON.parse(String(row.wraps)) as Record<string, string>,
    expiresOn: row.expires_on ? String(row.expires_on) : null,
    createdBy: String(row.created_by),
    updatedBy: String(row.updated_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    deletedAt: row.deleted_at ? iso(row.deleted_at) : null,
    revision: Number(row.revision),
    acl: acl.map((a) => ({ email: String(a.email), permission: String(a.permission), source: String(a.source) })),
  };
}

async function visibleItems(actor: Actor) {
  const items = await sql<Row>(
    `select i.* from vault_items i
     join item_acl a on a.item_id = i.id and a.email = $1
     order by i.updated_at desc limit 20000`,
    [actor.email],
  );
  if (!items.length) return [];
  const acls = await sql<Row>(
    `select item_id, email, permission, source from item_acl
     where item_id in (select item_id from item_acl where email = $1)`,
    [actor.email],
  );
  const byItem = new Map<string, Row[]>();
  for (const acl of acls) {
    const key = String(acl.item_id);
    const list = byItem.get(key) ?? [];
    list.push(acl);
    byItem.set(key, list);
  }
  return items.map((item) => presentItem(item, byItem.get(String(item.id)) ?? []));
}

async function listItems(actor: Actor) {
  return json({ items: await visibleItems(actor) });
}

async function teamRole(actor: Actor, teamId: string | null) {
  if (!teamId) return null;
  const rows = await sql<{ role: string }>("select role from team_members where team_id = $1 and user_id = $2", [teamId, actor.id]);
  if (!rows[0]) throw new HttpError(403, "forbidden");
  return rows[0].role;
}

async function adminEmails(teamId: string) {
  const rows = await sql<{ email: string }>(
    "select email from team_members where team_id = $1 and role = 'admin'",
    [teamId],
  );
  return rows.map((row) => row.email);
}

type AclIn = { email: string; permission: "view" | "edit"; source: "owner" | "share" | "emergency" };

async function normalizeAcl(actor: Actor, raw: unknown, teamId: string | null, wraps: Record<string, string>): Promise<AclIn[]> {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 40) throw new HttpError(400, "invalid_input");
  const acl: AclIn[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") throw new HttpError(400, "invalid_input");
    const record = entry as Record<string, unknown>;
    const email = emailOf(record.email);
    const permission = record.permission === "view" ? "view" : record.permission === "edit" ? "edit" : null;
    if (!permission) throw new HttpError(400, "invalid_input");
    if (!wraps[email]) throw new HttpError(400, "invalid_input");
    const known = await userByEmail(email);
    if (!known) throw new HttpError(400, "unknown_recipient");
    acl.push({ email, permission, source: email === actor.email && !teamId ? "owner" : "share" });
  }
  if (!acl.some((entry) => entry.email === actor.email)) throw new HttpError(400, "invalid_input");
  if (teamId) {
    for (const admin of await adminEmails(teamId)) {
      if (!acl.some((entry) => entry.email === admin)) throw new HttpError(400, "invalid_input");
    }
  }
  const others = acl.filter((entry) => entry.email !== actor.email);
  return acl;
}

async function insertItem(q: Query, actor: Actor, spec: {
  teamId: string | null;
  iv: string;
  ct: string;
  wraps: Record<string, string>;
  expiresOn: string | null;
  acl: AclIn[];
}) {
  const count = await q<{ n: number }>("select count(*)::int as n from vault_items where owner_id = $1", [actor.id]);
  if (Number(count[0]?.n ?? 0) >= 20000) throw new HttpError(409, "quota");
  const itemId = id();
  await q(
    `insert into vault_items (id, owner_id, team_id, iv, ct, wraps, expires_on, created_by, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
    [itemId, actor.id, spec.teamId, spec.iv, spec.ct, JSON.stringify(spec.wraps), spec.expiresOn, actor.email],
  );
  for (const entry of spec.acl) {
    await q("insert into item_acl (item_id, email, permission, source) values ($1,$2,$3,$4)", [
      itemId,
      entry.email,
      entry.permission,
      entry.source,
    ]);
  }
  return itemId;
}

function itemSpec(actor: Actor, body: Record<string, unknown>, acl: AclIn[]) {
  const wraps = wrapsOf(body.wraps);
  return {
    teamId: body.teamId ? textOf(body.teamId, 40) : null,
    iv: b64Of(body.iv, 64),
    ct: b64Of(body.ct, 400_000),
    wraps,
    expiresOn: dateOrNull(body.expiresOn),
    acl,
    baseRevision: body.baseRevision == null ? null : Number(body.baseRevision),
    force: Boolean(body.force),
  };
}

async function createItem(req: Request, actor: Actor) {
  const body = await readJson(req, 600_000);
  const teamId = body.teamId ? textOf(body.teamId, 40) : null;
  if (teamId) await teamRole(actor, teamId);
  const wraps = wrapsOf(body.wraps);
  const acl = await normalizeAcl(actor, body.acl, teamId, wraps);
  const itemId = await withTransaction((q) =>
    insertItem(q, actor, { teamId, iv: b64Of(body.iv, 64), ct: b64Of(body.ct, 400_000), wraps, expiresOn: dateOrNull(body.expiresOn), acl }),
  );
  return json({ id: itemId });
}

async function createBatch(req: Request, actor: Actor) {
  const body = await readJson(req, 8_000_000);
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 200) throw new HttpError(400, "invalid_input");
  const ids: string[] = [];
  await withTransaction(async (q) => {
    for (const raw of body.items as unknown[]) {
      if (!raw || typeof raw !== "object") throw new HttpError(400, "invalid_input");
      const item = raw as Record<string, unknown>;
      const teamId = item.teamId ? textOf(item.teamId, 40) : null;
      if (teamId) await teamRole(actor, teamId);
      const wraps = wrapsOf(item.wraps);
      const acl = await normalizeAcl(actor, item.acl, teamId, wraps);
      ids.push(await insertItem(q, actor, {
        teamId,
        iv: b64Of(item.iv, 64),
        ct: b64Of(item.ct, 400_000),
        wraps,
        expiresOn: dateOrNull(item.expiresOn),
        acl,
      }));
    }
  });
  await audit(actor.id, "import", `count=${ids.length}`);
  return json({ ids });
}

async function importSealed(req: Request, actor: Actor) {
  const body = await readJson(req, 8_000_000);
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 200) throw new HttpError(400, "invalid_input");
  const ids: string[] = [];
  await withTransaction(async (q) => {
    for (const raw of body.items as unknown[]) {
      if (!raw || typeof raw !== "object") throw new HttpError(400, "invalid_input");
      const item = raw as Record<string, unknown>;
      const wraps = wrapsOf(item.wraps);
      if (!wraps[actor.email]) throw new HttpError(400, "invalid_input");
      ids.push(await insertItem(q, actor, {
        teamId: null,
        iv: b64Of(item.iv, 64),
        ct: b64Of(item.ct, 400_000),
        wraps: { [actor.email]: wraps[actor.email] },
        expiresOn: dateOrNull(item.expiresOn),
        acl: [{ email: actor.email, permission: "edit", source: "owner" }],
      }));
    }
  });
  await audit(actor.id, "import", "sealed");
  return json({ ids });
}

async function loadOwned(actor: Actor, itemId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) throw new HttpError(400, "invalid_input");
  const rows = await sql<Row>("select * from vault_items where id = $1", [itemId]);
  const item = rows[0];
  if (!item) throw new HttpError(404, "not_found");
  const acl = await sql<Row>("select email, permission, source from item_acl where item_id = $1", [itemId]);
  const mine = acl.find((entry) => String(entry.email) === actor.email);
  if (!mine) throw new HttpError(403, "forbidden");
  const role = await teamRole(actor, item.team_id ? String(item.team_id) : null);
  return { item, acl, mine, role };
}

function canEdit(actor: Actor, ctx: { item: Row; mine: Row; role: string | null }) {
  if (ctx.role === "admin") return true;
  return String(ctx.mine.permission) === "edit";
}

function canDelete(actor: Actor, ctx: { item: Row; role: string | null }) {
  if (ctx.item.team_id) return ctx.role === "admin";
  return String(ctx.item.owner_id) === actor.id;
}

function canAcl(actor: Actor, ctx: { item: Row; role: string | null }) {
  if (ctx.item.team_id) return ctx.role === "admin";
  return String(ctx.item.owner_id) === actor.id;
}

async function pushRevision(q: Query, item: Row) {
  await q(
    `insert into item_revisions (id, item_id, iv, ct, wraps, revision, updated_at, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id(), item.id, item.iv, item.ct, item.wraps, item.revision, item.updated_at, item.updated_by],
  );
  await q(
    `delete from item_revisions where item_id = $1 and id not in (
      select id from item_revisions where item_id = $1 order by revision desc limit 20
    )`,
    [item.id],
  );
}

async function updateItem(req: Request, actor: Actor, itemId: string) {
  const body = await readJson(req, 600_000);
  const ctx = await loadOwned(actor, itemId);
  if (!canEdit(actor, ctx)) throw new HttpError(403, "forbidden");
  const base = body.baseRevision == null ? null : Number(body.baseRevision);
  if (base != null && !body.force && Number(ctx.item.revision) !== base) throw new HttpError(409, "conflict");
  const iv = b64Of(body.iv, 64);
  const ct = b64Of(body.ct, 400_000);
  const wraps = body.wraps ? wrapsOf(body.wraps) : (JSON.parse(String(ctx.item.wraps)) as Record<string, string>);
  const expiresOn = body.expiresOn === undefined ? (ctx.item.expires_on ? String(ctx.item.expires_on) : null) : dateOrNull(body.expiresOn);
  await withTransaction(async (q) => {
    await pushRevision(q, ctx.item);
    await q(
      `update vault_items set iv = $1, ct = $2, wraps = $3, expires_on = $4, updated_by = $5, updated_at = now(), revision = revision + 1
       where id = $6`,
      [iv, ct, JSON.stringify(wraps), expiresOn, actor.email, itemId],
    );
  });
  return json({ ok: true, revision: Number(ctx.item.revision) + 1 });
}

async function deleteItem(actor: Actor, itemId: string) {
  const ctx = await loadOwned(actor, itemId);
  if (!canDelete(actor, ctx)) throw new HttpError(403, "forbidden");
  if (ctx.item.deleted_at) {
    await sql("delete from vault_items where id = $1", [itemId]);
    await audit(actor.id, "item_delete", "permanent");
    return json({ ok: true, permanent: true });
  }
  await withTransaction(async (q) => {
    await pushRevision(q, ctx.item);
    await q("update vault_items set deleted_at = now(), updated_by = $1, updated_at = now(), revision = revision + 1 where id = $2", [
      actor.email,
      itemId,
    ]);
  });
  await audit(actor.id, "item_delete", "trash");
  return json({ ok: true, permanent: false });
}

async function restoreItem(actor: Actor, itemId: string) {
  const ctx = await loadOwned(actor, itemId);
  if (!canDelete(actor, ctx)) throw new HttpError(403, "forbidden");
  await sql("update vault_items set deleted_at = null, updated_at = now(), updated_by = $1 where id = $2", [actor.email, itemId]);
  return json({ ok: true });
}

async function listRevisions(actor: Actor, itemId: string) {
  await loadOwned(actor, itemId);
  const rows = await sql<Row>(
    "select id, iv, ct, wraps, revision, updated_at, updated_by from item_revisions where item_id = $1 order by revision desc limit 20",
    [itemId],
  );
  return json({
    revisions: rows.map((row) => ({
      id: String(row.id),
      iv: String(row.iv),
      ct: String(row.ct),
      wraps: JSON.parse(String(row.wraps)),
      revision: Number(row.revision),
      updatedAt: iso(row.updated_at),
      updatedBy: String(row.updated_by),
    })),
  });
}

async function restoreRevision(actor: Actor, itemId: string, revisionId: string) {
  const ctx = await loadOwned(actor, itemId);
  if (!canEdit(actor, ctx)) throw new HttpError(403, "forbidden");
  if (!/^[0-9a-f-]{36}$/i.test(revisionId)) throw new HttpError(400, "invalid_input");
  const rows = await sql<Row>("select * from item_revisions where id = $1 and item_id = $2", [revisionId, itemId]);
  const rev = rows[0];
  if (!rev) throw new HttpError(404, "not_found");
  await withTransaction(async (q) => {
    await pushRevision(q, ctx.item);
    await q(
      `update vault_items set iv = $1, ct = $2, wraps = $3, updated_by = $4, updated_at = now(), revision = revision + 1 where id = $5`,
      [rev.iv, rev.ct, rev.wraps, actor.email, itemId],
    );
  });
  await audit(actor.id, "revision_restore", null);
  return json({ ok: true });
}

async function updateAcl(req: Request, actor: Actor, itemId: string) {
  const ctx = await loadOwned(actor, itemId);
  if (!canAcl(actor, ctx)) throw new HttpError(403, "forbidden");
  const body = await readJson(req, 200_000);
  const wraps = wrapsOf(body.wraps);
  const acl = await normalizeAcl(actor, body.acl, ctx.item.team_id ? String(ctx.item.team_id) : null, wraps);
  await withTransaction(async (q) => {
    await q("delete from item_acl where item_id = $1 and source <> 'emergency'", [itemId]);
    for (const entry of acl) {
      await q(
        `insert into item_acl (item_id, email, permission, source) values ($1,$2,$3,$4)
         on conflict (item_id, email) do update set permission = excluded.permission, source = excluded.source`,
        [itemId, entry.email, entry.permission, entry.source],
      );
    }
    await q("update vault_items set wraps = $1, updated_by = $2, updated_at = now() where id = $3", [
      JSON.stringify(wraps),
      actor.email,
      itemId,
    ]);
  });
  await audit(actor.id, "share", `recipients=${acl.length}`);
  return json({ ok: true });
}

const BLOB_KINDS = new Set(["cats", "folders", "settings", "generator"]);

async function getBlob(actor: Actor, kind: string) {
  if (!BLOB_KINDS.has(kind)) throw new HttpError(404, "not_found");
  const rows = await sql<Row>("select iv, ct, updated_at from user_blobs where user_id = $1 and kind = $2", [actor.id, kind]);
  if (!rows[0]) return json({ blob: null });
  return json({ blob: { iv: String(rows[0].iv), ct: String(rows[0].ct), updatedAt: iso(rows[0].updated_at) } });
}

async function putBlob(req: Request, actor: Actor, kind: string) {
  if (!BLOB_KINDS.has(kind)) throw new HttpError(404, "not_found");
  const body = await readJson(req, 800_000);
  const iv = b64Of(body.iv, 64);
  const ct = b64Of(body.ct, 700_000);
  await sql(
    `insert into user_blobs (user_id, kind, iv, ct) values ($1,$2,$3,$4)
     on conflict (user_id, kind) do update set iv = excluded.iv, ct = excluded.ct, updated_at = now()`,
    [actor.id, kind, iv, ct],
  );
  return json({ ok: true });
}

async function lookupKey(req: Request, actor: Actor) {
  const email = emailOf(new URL(req.url).searchParams.get("email") || "");
  if (email !== actor.email) {
    const shared = await sql("select 1 from team_members a join team_members b on a.team_id = b.team_id where a.user_id = $1 and b.email = $2 limit 1", [
      actor.id,
      email,
    ]);
    const invited = await sql("select 1 from account_invites where email = $1 and disabled = false limit 1", [email]);
    if (!shared.length && !invited.length) throw new HttpError(404, "not_found");
  }
  const user = await userByEmail(email);
  if (!user) throw new HttpError(404, "not_found");
  return json({ email, publicKey: String(user.public_key), displayLabel: String(user.display_label || ""), avatarColor: String(user.avatar_color) });
}

async function listTeams(actor: Actor) {
  const teams = await sql<Row>(
    `select t.id, t.name, t.created_at from teams t
     join team_members m on m.team_id = t.id and m.user_id = $1 order by t.created_at`,
    [actor.id],
  );
  const result = [];
  for (const team of teams) {
    const members = await sql<Row>(
      `select m.email, m.role, u.public_key, u.display_label, u.avatar_color
       from team_members m join users u on u.id = m.user_id where m.team_id = $1`,
      [team.id],
    );
    result.push({
      id: String(team.id),
      name: String(team.name),
      createdAt: iso(team.created_at),
      members: members.map((member) => ({
        email: String(member.email),
        role: String(member.role),
        publicKey: String(member.public_key),
        displayLabel: String(member.display_label || ""),
        avatarColor: String(member.avatar_color),
      })),
    });
  }
  return json({ teams: result });
}

async function createTeam(req: Request, actor: Actor) {
  const body = await readJson(req);
  const name = textOf(body.name, 80);
  const teamId = id();
  await withTransaction(async (q) => {
    await q("insert into teams (id, name, created_by) values ($1,$2,$3)", [teamId, name, actor.id]);
    await q("insert into team_members (team_id, user_id, email, role) values ($1,$2,$3,'admin')", [teamId, actor.id, actor.email]);
  });
  await audit(actor.id, "team_create", null);
  return json({ id: teamId });
}

async function assertAdmin(actor: Actor, teamId: string) {
  const role = await teamRole(actor, teamId);
  if (role !== "admin") throw new HttpError(403, "forbidden");
}

async function addMember(req: Request, actor: Actor, teamId: string) {
  await assertAdmin(actor, teamId);
  const body = await readJson(req);
  const email = emailOf(body.email);
  const role = body.role === "admin" ? "admin" : "member";
  const user = await userByEmail(email);
  if (!user) throw new HttpError(404, "not_found");
  await sql(
    `insert into team_members (team_id, user_id, email, role) values ($1,$2,$3,$4)
     on conflict (team_id, user_id) do update set role = excluded.role`,
    [teamId, user.id, email, role],
  );
  await audit(actor.id, "team_role_change", role);
  return json({ ok: true });
}

async function setRole(req: Request, actor: Actor, teamId: string) {
  await assertAdmin(actor, teamId);
  const body = await readJson(req);
  const email = emailOf(body.email);
  const role = body.role === "admin" ? "admin" : "member";
  if (role !== "admin") {
    const admins = await adminEmails(teamId);
    if (admins.length === 1 && admins[0] === email) throw new HttpError(409, "transfer_admin");
  }
  await sql("update team_members set role = $1 where team_id = $2 and email = $3", [role, teamId, email]);
  await audit(actor.id, "team_role_change", role);
  return json({ ok: true });
}

async function removeMember(req: Request, actor: Actor, teamId: string) {
  await assertAdmin(actor, teamId);
  const email = emailOf(new URL(req.url).searchParams.get("email") || "");
  const admins = await adminEmails(teamId);
  if (admins.length === 1 && admins[0] === email) throw new HttpError(409, "transfer_admin");
  await sql("delete from team_members where team_id = $1 and email = $2", [teamId, email]);
  return json({ ok: true });
}

async function createReset(req: Request, actor: Actor) {
  const body = await readJson(req, 200_000);
  const email = emailOf(body.email);
  const teamId = textOf(body.teamId, 40);
  const resetBucket = `reset:${sha256(email)}:${actor.id}`;
  const resetIp = `reset-ip:${await ipHash(req)}`;
  await rateLimit(resetBucket, 3, 1440);
  await rateLimit(resetIp, 6, 60);
  await markAttempt(resetBucket, false);
  await markAttempt(resetIp, false);
  const actorRole = await sql<{ role: string }>("select role from team_members where team_id = $1 and user_id = $2", [teamId, actor.id]);
  if (!actorRole[0]) throw new HttpError(403, "forbidden");
  if (actor.email !== email && actorRole[0].role !== "admin") throw new HttpError(403, "forbidden");
  const member = await sql("select 1 from team_members where team_id = $1 and email = $2", [teamId, email]);
  if (!member.length) throw new HttpError(400, "cannot_request");
  const user = await userByEmail(email);
  if (!user || user.disabled) throw new HttpError(400, "cannot_request");
  await sql("update reset_requests set status = 'rejected', resolved_at = now() where email = $1 and status = 'pending' and (expires_at is null or expires_at <= now())", [email]);
  const pending = await sql("select 1 from reset_requests where email = $1 and status = 'pending'", [email]);
  if (pending.length) throw new HttpError(409, "pending_exists");
  const serverSalt = newServerSalt();
  const recoverySalt = newServerSalt();
  const confirmCode = handoffCode(12);
  await sql(
    `insert into reset_requests (id, team_id, email, new_public_key, new_kdf_salt, new_auth_hash, new_server_salt, new_recovery_hash, new_enc_priv, new_rec_priv, confirm_hash, expires_at, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() + interval '24 hours','pending')`,
    [
      id(),
      teamId,
      email,
      b64Of(body.newPublicKey, 4000),
      b64Of(body.newKdfSalt, 128),
      await hashVerifier(b64Of(body.newAuthVerifier, 128), serverSalt),
      serverSalt,
      `${recoverySalt}.${await hashVerifier(b64Of(body.newRecoveryVerifier, 128), recoverySalt)}`,
      boxJson(body.newEncPriv),
      boxJson(body.newRecPriv),
      sha256(confirmCode),
    ],
  );
  return json({ ok: true, confirmCode });
}

async function listResets(actor: Actor) {
  const rows = await sql<Row>(
    `select r.* from reset_requests r
     join team_members m on m.team_id = r.team_id and m.user_id = $1 and m.role = 'admin'
     where r.status = 'pending' and r.expires_at > now() and r.confirm_hash is not null order by r.created_at desc`,
    [actor.id],
  );
  return json({
    requests: rows.map((row) => ({
      id: String(row.id),
      teamId: String(row.team_id),
      email: String(row.email),
      newPublicKey: String(row.new_public_key),
      createdAt: iso(row.created_at),
      status: String(row.status),
    })),
  });
}

async function rewrap(req: Request, actor: Actor, requestId: string) {
  const body = await readJson(req, 1_000_000);
  const request = await loadReset(actor, requestId);
  if (!body.wrapsByItem || typeof body.wrapsByItem !== "object") throw new HttpError(400, "invalid_input");
  const entries = Object.entries(body.wrapsByItem as Record<string, unknown>).slice(0, 500);
  for (const [itemId, wrapped] of entries) {
    if (!/^[0-9a-f-]{36}$/i.test(itemId)) throw new HttpError(400, "invalid_input");
    const ctx = await loadOwned(actor, itemId);
    if (String(ctx.item.team_id || "") !== String(request.team_id)) throw new HttpError(403, "forbidden");
    if (ctx.role !== "admin") throw new HttpError(403, "forbidden");
    const wraps = JSON.parse(String(ctx.item.wraps)) as Record<string, string>;
    wraps[String(request.email)] = b64Of(wrapped, 800);
    await sql("update vault_items set wraps = $1 where id = $2", [JSON.stringify(wraps), itemId]);
  }
  return json({ ok: true });
}

async function loadReset(actor: Actor, requestId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new HttpError(400, "invalid_input");
  const rows = await sql<Row>("select * from reset_requests where id = $1 and status = 'pending' and expires_at > now()", [requestId]);
  const request = rows[0];
  if (!request) throw new HttpError(404, "not_found");
  await assertAdmin(actor, String(request.team_id));
  return request;
}

async function approveReset(req: Request, actor: Actor, requestId: string) {
  const request = await loadReset(actor, requestId);
  const body = await readJson(req);
  const confirmCode = textOf(body.confirmCode, 32).toUpperCase();
  const expected = request.confirm_hash ? String(request.confirm_hash) : "";
  if (!expected || !sameHash(sha256(confirmCode), expected)) throw new HttpError(401, "invalid_credentials");
  await sql(
    `update users set public_key = $1, kdf_salt = $2, server_salt = $3, auth_hash = $4, recovery_hash = $5, enc_priv = $6, rec_priv = $7
     where email = $8`,
    [
      request.new_public_key,
      request.new_kdf_salt,
      request.new_server_salt,
      request.new_auth_hash,
      request.new_recovery_hash,
      request.new_enc_priv,
      request.new_rec_priv,
      request.email,
    ],
  );
  await sql("delete from sessions where user_id = (select id from users where email = $1)", [request.email]);
  await sql(
    "update reset_requests set status = 'approved', resolved_at = now(), resolved_by = $1 where id = $2",
    [actor.email, requestId],
  );
  await audit(actor.id, "reset_approved", null);
  return json({ ok: true });
}

async function rejectReset(actor: Actor, requestId: string) {
  const request = await loadReset(actor, requestId);
  await sql("update reset_requests set status = 'rejected', resolved_at = now(), resolved_by = $1 where id = $2", [
    actor.email,
    request.id,
  ]);
  await audit(actor.id, "reset_request", "rejected");
  return json({ ok: true });
}

async function listEmergency(actor: Actor) {
  const owned = await sql<Row>("select * from emergency_contacts where owner_id = $1 order by created_at desc", [actor.id]);
  const incoming = await sql<Row>(
    `select e.*, u.email as owner_email from emergency_contacts e join users u on u.id = e.owner_id
     where e.contact_email = $1 order by e.created_at desc`,
    [actor.email],
  );
  const mapRow = (row: Row) => ({
    id: String(row.id),
    contactEmail: String(row.contact_email),
    ownerEmail: row.owner_email ? String(row.owner_email) : actor.email,
    waitHours: Number(row.wait_hours),
    status: String(row.status),
    requestedAt: iso(row.requested_at),
    approveAfter: iso(row.approve_after),
    createdAt: iso(row.created_at),
  });
  return json({ owned: owned.map(mapRow), incoming: incoming.map(mapRow) });
}

async function createEmergency(req: Request, actor: Actor) {
  const body = await readJson(req);
  const contact = emailOf(body.contactEmail);
  const wait = Number(body.waitHours);
  if (![24, 168, 720].includes(wait)) throw new HttpError(400, "invalid_input");
  if (!(await userByEmail(contact))) throw new HttpError(404, "not_found");
  const rowId = id();
  await sql(
    `insert into emergency_contacts (id, owner_id, contact_email, wait_hours, status) values ($1,$2,$3,$4,'active')`,
    [rowId, actor.id, contact, wait],
  );
  await audit(actor.id, "emergency_invite", null);
  return json({ id: rowId });
}

async function ownEmergency(actor: Actor, rowId: string) {
  const rows = await sql<Row>("select * from emergency_contacts where id = $1 and owner_id = $2", [rowId, actor.id]);
  if (!rows[0]) throw new HttpError(404, "not_found");
  return rows[0];
}

async function setSeals(req: Request, actor: Actor, rowId: string) {
  await ownEmergency(actor, rowId);
  const body = await readJson(req, 1_000_000);
  if (!Array.isArray(body.seals) || body.seals.length > 2000) throw new HttpError(400, "invalid_input");
  await withTransaction(async (q) => {
    await q("delete from emergency_seals where contact_row_id = $1", [rowId]);
    for (const raw of body.seals as unknown[]) {
      if (!raw || typeof raw !== "object") throw new HttpError(400, "invalid_input");
      const seal = raw as Record<string, unknown>;
      const itemId = textOf(seal.itemId, 40);
      await loadOwned(actor, itemId);
      await q("insert into emergency_seals (contact_row_id, item_id, wrapped_key) values ($1,$2,$3)", [
        rowId,
        itemId,
        b64Of(seal.wrappedKey, 800),
      ]);
    }
  });
  return json({ ok: true });
}

async function requestEmergency(actor: Actor, rowId: string) {
  const rows = await sql<Row>("select * from emergency_contacts where id = $1 and contact_email = $2", [rowId, actor.email]);
  const row = rows[0];
  if (!row || !["active", "requested"].includes(String(row.status))) throw new HttpError(404, "not_found");
  await sql(
    `update emergency_contacts set status = 'requested', requested_at = now(), approve_after = now() + make_interval(hours => $1) where id = $2`,
    [Number(row.wait_hours), rowId],
  );
  await audit(actor.id, "emergency_request", null);
  return json({ ok: true });
}

async function releaseEmergency(actor: Actor, rowId: string) {
  const rows = await sql<Row>("select * from emergency_contacts where id = $1", [rowId]);
  const row = rows[0];
  if (!row) throw new HttpError(404, "not_found");
  const owner = String(row.owner_id) === actor.id;
  const contact = String(row.contact_email) === actor.email;
  if (!owner && !contact) throw new HttpError(403, "forbidden");
  if (!owner) {
    if (String(row.status) !== "requested" || !row.approve_after || new Date(String(row.approve_after)).getTime() > Date.now()) {
      throw new HttpError(403, "forbidden");
    }
  }
  const seals = await sql<Row>("select item_id, wrapped_key from emergency_seals where contact_row_id = $1", [rowId]);
  await withTransaction(async (q) => {
    for (const seal of seals) {
      const items = await q<Row>("select wraps from vault_items where id = $1", [seal.item_id]);
      if (!items[0]) continue;
      const wraps = JSON.parse(String(items[0].wraps)) as Record<string, string>;
      wraps[String(row.contact_email)] = String(seal.wrapped_key);
      await q("update vault_items set wraps = $1 where id = $2", [JSON.stringify(wraps), seal.item_id]);
      await q(
        `insert into item_acl (item_id, email, permission, source) values ($1,$2,'view','emergency')
         on conflict (item_id, email) do update set permission = 'view', source = 'emergency'`,
        [seal.item_id, row.contact_email],
      );
    }
    await q("update emergency_contacts set status = 'released' where id = $1", [rowId]);
  });
  await audit(actor.id, "emergency_request", "released");
  return json({ ok: true });
}

async function approveEmergency(actor: Actor, rowId: string) {
  await ownEmergency(actor, rowId);
  return releaseEmergency(actor, rowId);
}

async function revokeEmergency(actor: Actor, rowId: string) {
  const row = await ownEmergency(actor, rowId);
  await withTransaction(async (q) => {
    const seals = await q<{ item_id: string }>("select item_id from emergency_seals where contact_row_id = $1", [rowId]);
    for (const seal of seals) {
      const items = await q<Row>("select wraps from vault_items where id = $1", [seal.item_id]);
      if (items[0]) {
        const wraps = JSON.parse(String(items[0].wraps)) as Record<string, string>;
        delete wraps[String(row.contact_email)];
        await q("update vault_items set wraps = $1 where id = $2", [JSON.stringify(wraps), seal.item_id]);
      }
      await q("delete from item_acl where item_id = $1 and email = $2 and source = 'emergency'", [seal.item_id, row.contact_email]);
    }
    await q("delete from emergency_seals where contact_row_id = $1", [rowId]);
    await q("update emergency_contacts set status = 'revoked' where id = $1", [rowId]);
  });
  await audit(actor.id, "emergency_revoke", null);
  return json({ ok: true });
}

async function listSnapshots(actor: Actor) {
  const rows = await sql<Row>(
    "select id, label, created_at, bytes, changes from snapshots where user_id = $1 order by created_at desc limit 30",
    [actor.id],
  );
  return json({
    snapshots: rows.map((row) => ({
      id: String(row.id),
      label: String(row.label || ""),
      createdAt: iso(row.created_at),
      bytes: Number(row.bytes),
      changes: Number(row.changes),
    })),
  });
}

async function createSnapshot(req: Request, actor: Actor) {
  const body = await readJson(req, 7_000_000);
  const payload = textOf(body.payload, 6_000_000);
  JSON.parse(payload);
  const label = body.label ? textOf(body.label, 80) : "";
  const changes = Math.max(0, Math.min(100000, Number(body.changes) || 0));
  const count = await sql<{ n: number }>("select count(*)::int as n from snapshots where user_id = $1", [actor.id]);
  if (Number(count[0]?.n ?? 0) >= 20) {
    await sql(
      `delete from snapshots where id in (
        select id from snapshots where user_id = $1 order by created_at asc limit 1
      )`,
      [actor.id],
    );
  }
  const snapId = id();
  await sql("insert into snapshots (id, user_id, label, payload, bytes, changes) values ($1,$2,$3,$4,$5,$6)", [
    snapId,
    actor.id,
    label,
    payload,
    payload.length,
    changes,
  ]);
  await audit(actor.id, "backup_create", null);
  return json({ id: snapId });
}

async function restoreSnapshot(req: Request, actor: Actor, snapId: string) {
  const body = await readJson(req, 200_000);
  const { ok } = await checkVerifier(actor.email, b64Of(body.authVerifier, 128));
  if (!ok) throw new HttpError(401, "invalid_credentials");
  if (!/^[0-9a-f-]{36}$/i.test(snapId)) throw new HttpError(400, "invalid_input");
  const rows = await sql<Row>("select payload from snapshots where id = $1 and user_id = $2", [snapId, actor.id]);
  if (!rows[0]) throw new HttpError(404, "not_found");
  const payload = JSON.parse(String(rows[0].payload)) as unknown;
  if (!Array.isArray(payload)) throw new HttpError(400, "invalid_input");
  const current = await visibleItems(actor);
  await sql("insert into snapshots (id, user_id, label, payload, bytes, changes) values ($1,$2,$3,$4,$5,$6)", [
    id(),
    actor.id,
    "pre-restore",
    JSON.stringify(current),
    JSON.stringify(current).length,
    current.length,
  ]);
  await withTransaction(async (q) => {
    await q("delete from vault_items where owner_id = $1", [actor.id]);
    for (const raw of payload.slice(0, 2000)) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const wraps = wrapsOf(item.wraps);
      if (!wraps[actor.email]) continue;
      await insertItem(q, actor, {
        teamId: null,
        iv: b64Of(item.iv, 64),
        ct: b64Of(item.ct, 400_000),
        wraps,
        expiresOn: item.expiresOn ? dateOrNull(item.expiresOn) : null,
        acl: [{ email: actor.email, permission: "edit", source: "owner" }],
      });
    }
  });
  await audit(actor.id, "backup_restore", null);
  return json({ ok: true });
}

async function deleteSnapshot(actor: Actor, snapId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(snapId)) throw new HttpError(400, "invalid_input");
  await sql("delete from snapshots where id = $1 and user_id = $2", [snapId, actor.id]);
  return json({ ok: true });
}

async function listAudit(actor: Actor) {
  const rows = await sql<Row>(
    "select id, event_type, detail, created_at from audit_events where user_id = $1 order by created_at desc limit 200",
    [actor.id],
  );
  return json({
    events: rows.map((row) => ({
      id: String(row.id),
      type: String(row.event_type),
      detail: row.detail ? String(row.detail) : "",
      createdAt: iso(row.created_at),
    })),
  });
}

function handoffCode(digits: number) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(digits));
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}

async function createHandoff(req: Request, actor: Actor, digits = 12) {
  await rateLimit(`handoff:${actor.id}`, 8, 15);
  const body = await readJson(req, 600_000);
  const code = handoffCode(Math.max(digits, 12));
  await sql(
    `insert into handoffs (id, user_id, code_hash, iv, ct, expires_at) values ($1,$2,$3,$4,$5, now() + interval '10 minutes')`,
    [id(), actor.id, sha256(`${actor.id}:${code}`), b64Of(body.iv, 64), b64Of(body.ct, 400_000)],
  );
  await audit(actor.id, "handoff_create", null);
  return json({ code, expiresInSec: 600 });
}

async function claimHandoff(req: Request, actor: Actor) {
  const body = await readJson(req);
  const code = textOf(body.code, 20);
  await rateLimit(`claim:${await ipHash(req)}`, 8, 15);
  const rows = await sql<Row>(
    "select id, iv, ct from handoffs where code_hash = $1 and user_id = $2 and used_at is null and expires_at > now()",
    [sha256(`${actor.id}:${code}`), actor.id],
  );
  const row = rows[0];
  if (!row) throw new HttpError(404, "not_found");
  await sql("update handoffs set used_at = now() where id = $1", [row.id]);
  return json({ iv: String(row.iv), ct: String(row.ct) });
}

