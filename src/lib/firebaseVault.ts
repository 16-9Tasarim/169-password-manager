import { deleteApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserLocalPersistence,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  reauthenticateWithCredential,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  verifyPasswordResetCode,
  sendEmailVerification,
  type Auth,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  addDoc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { ApiError } from "@/client/api";
import { FIRESTORE_BATCH_SIZE, chunkArray } from "@/client/bulkVault";
import { b64, sha256Hex } from "@/client/crypto";
import { cleanAccessRequest, clearPendingInvite, inviteId, looksLikeInviteCode, pendingInvite } from "@/client/inviteCode";
import type { PublicUser, RemoteItem } from "@/client/types";
import {
  VAULT_FIREBASE,
  VAULT_HOST,
  isAllowlistAdmin,
  isOfficeAdmin,
  isPreseeded,
  normalizeEmail,
} from "@/lib/vaultFirebase";
import { isPhoneApp, phoneGoogleIdToken } from "@/native/googleSignIn";
import { authFor } from "@/native/phoneAuth";
import { isProviderMismatchCode } from "@/client/unlockPlan";

type Box = { iv: string; ct: string };

type Session = { email: string; app: FirebaseApp; auth: Auth; db: Firestore; user: User };

// v1.2.6: keep the Google OAuth credential (in memory only) so a Google-authenticated session can be
// re-asserted after the password provider is linked. Never persisted.
const googleCredentials = new Map<string, ReturnType<typeof GoogleAuthProvider.credential>>();

function rememberGoogleCredential(email: string, oauth: ReturnType<typeof GoogleAuthProvider.credential> | null) {
  if (oauth && (oauth.idToken || oauth.accessToken)) googleCredentials.set(normalizeEmail(email), oauth);
}

async function tokenEmailVerified(user: User): Promise<boolean> {
  try {
    const result = await withTimeout(user.getIdTokenResult(true), 12000, "google_step_credential");
    return result.claims.email_verified === true;
  } catch {
    return user.emailVerified === true;
  }
}

/**
 * v1.2.6: Firestore rules require a verified e-mail. Linking the password provider (or an account that
 * was first created with e-mail/password) can leave a Google account with emailVerified=false, which
 * made "Kasamı Oluştur ve Başla" fail with permission-denied. Re-assert the Google identity.
 */
async function ensureGoogleVerified(session: Session) {
  await withTimeout(session.user.reload(), 12000, "google_step_credential").catch(() => undefined);
  const current = session.auth.currentUser;
  if (current) session.user = current;
  if (await tokenEmailVerified(session.user)) return;
  const oauth = googleCredentials.get(session.email);
  if (oauth) {
    await withTimeout(reauthenticateWithCredential(session.user, oauth), 12000, "google_step_credential").catch(async () => {
      await withTimeout(signInWithCredential(session.auth, oauth), 12000, "google_step_credential").catch(() => undefined);
    });
    if (session.auth.currentUser) session.user = session.auth.currentUser;
    await session.user.reload().catch(() => undefined);
    if (session.auth.currentUser) session.user = session.auth.currentUser;
  }
  if (!(await tokenEmailVerified(session.user))) throw new ApiError(403, "email_unverified");
  sessions.set(session.email, session);
}

const sessions = new Map<string, Session>();

function appName(email: string) {
  return `vault:${normalizeEmail(email)}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, code: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ApiError(504, code)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function persistAuth(auth: Auth) {
  await Promise.race([
    setPersistence(auth, browserLocalPersistence).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

function firestoreFor(app: FirebaseApp): Firestore {
  try {
    return initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    return getFirestore(app);
  }
}

function emailFromIdToken(idToken: string) {
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return "";
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((payload.length + 3) % 4);
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)))) as { email?: string };
    return normalizeEmail(String(json.email || ""));
  } catch {
    return "";
  }
}

function restValue(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const row = value as Record<string, unknown>;
  if ("stringValue" in row) return row.stringValue;
  if ("booleanValue" in row) return row.booleanValue;
  if ("integerValue" in row) return Number(row.integerValue);
  if ("doubleValue" in row) return row.doubleValue;
  if ("nullValue" in row) return null;
  if (row.mapValue && typeof row.mapValue === "object") {
    const fields = (row.mapValue as { fields?: Record<string, unknown> }).fields || {};
    return Object.fromEntries(Object.entries(fields).map(([key, item]) => [key, restValue(item)]));
  }
  return value;
}

async function restGet(path: string, idToken: string, ms: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(`https://firestore.googleapis.com/v1/projects/${VAULT_FIREBASE.projectId}/databases/(default)/documents/${path}`, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (response.status === 404) return { missing: true as const, data: null };
    if (!response.ok) throw new ApiError(response.status, response.status === 403 ? "permission-denied" : "unavailable");
    const body = (await response.json()) as { fields?: Record<string, unknown> };
    const data = Object.fromEntries(Object.entries(body.fields || {}).map(([key, item]) => [key, restValue(item)]));
    return { missing: false as const, data };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(504, "google_step_profile");
  } finally {
    clearTimeout(timer);
  }
}

async function vaultApp(email: string): Promise<Session> {
  const normalized = normalizeEmail(email);
  const existing = sessions.get(normalized);
  if (existing?.auth.currentUser) return existing;
  const name = appName(normalized);
  const app = getApps().find((row) => row.name === name) ?? initializeApp(VAULT_FIREBASE, name);
  const auth = authFor(app);
  await persistAuth(auth);
  await withTimeout(auth.authStateReady(), 12000, "google_step_credential");
  if (!auth.currentUser || normalizeEmail(auth.currentUser.email || "") !== normalized) {
    if (auth.currentUser) await signOut(auth).catch(() => undefined);
    throw new ApiError(401, "invalid_credentials");
  }
  const session = { email: normalized, app, auth, db: firestoreFor(app), user: auth.currentUser };
  sessions.set(normalized, session);
  return session;
}

async function openSession(email: string, password: string): Promise<Session> {
  const normalized = normalizeEmail(email);
  const name = appName(normalized);
  const app = getApps().find((row) => row.name === name) ?? initializeApp(VAULT_FIREBASE, name);
  const auth = authFor(app);
  await persistAuth(auth);
  try {
    await withTimeout(signInWithEmailAndPassword(auth, normalized, password), 12000, "google_step_credential");
  } catch (error) {
    throw new ApiError(401, firebaseCode(error, "invalid_credentials"));
  }
  if (!auth.currentUser || normalizeEmail(auth.currentUser.email || "") !== normalized) {
    await signOut(auth).catch(() => undefined);
    throw new ApiError(401, "invalid_credentials");
  }
  const session = { email: normalized, app, auth, db: firestoreFor(app), user: auth.currentUser };
  sessions.set(normalized, session);
  return session;
}

export async function kdfSaltFor(email: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`169-pm-kdf-v1:${normalizeEmail(email)}`));
  return b64(digest);
}

function firebaseCode(error: unknown, fallback: string) {
  if (error instanceof ApiError) return error.code;
  if (error && typeof error === "object" && "code" in error && typeof (error as { code: unknown }).code === "string") {
    return String((error as { code: string }).code);
  }
  return fallback;
}

async function emailRegistered(email: string) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${VAULT_FIREBASE.apiKey}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: email, continueUri: VAULT_HOST }),
  });
  const data = (await response.json().catch(() => ({}))) as { registered?: boolean };
  return data.registered === true;
}

async function allowed(session: Session) {
  if (isPreseeded(session.email)) return true;
  const snap = await withTimeout(getDoc(doc(session.db, "allowlist", session.email)), 12000, "google_step_allowlist");
  return snap.exists() && snap.data().disabled !== true;
}

// v1.2.17: redeem a one-time invite code — marks the code used and adds this e-mail to the allowlist in ONE batch;
// the security rules accept the allowlist entry only together with an unused, unexpired code. Returns true when added.
async function redeemPendingInvite(session: Session): Promise<boolean> {
  try {
    return await redeemInviteOnce(session);
  } catch (error) {
    clearPendingInvite(); // a wrong / used / expired code must not be retried with the next sign-in
    throw error;
  }
}

async function redeemInviteOnce(session: Session): Promise<boolean> {
  const code = pendingInvite();
  if (!code || !looksLikeInviteCode(code)) return false;
  const id = await inviteId(code);
  const ref = doc(session.db, "invites", id);
  let snap;
  try {
    snap = await withTimeout(getDoc(ref), 12000, "google_step_allowlist");
  } catch {
    throw new ApiError(403, "invite_invalid");
  }
  if (!snap.exists()) throw new ApiError(403, "invite_invalid");
  const data = snap.data() as { used?: boolean; expiresAt?: Timestamp };
  if (data.used) throw new ApiError(403, "invite_used");
  if (!data.expiresAt || data.expiresAt.toMillis() < Date.now()) throw new ApiError(403, "invite_expired");
  const batch = writeBatch(session.db);
  batch.update(ref, { used: true, usedBy: session.email, usedAt: serverTimestamp() });
  batch.set(doc(session.db, "allowlist", session.email), { email: session.email, role: "member", accountKind: "personal", disabled: false, office: false, invite: id });
  try {
    await batch.commit();
  } catch {
    throw new ApiError(403, "invite_invalid");
  }
  clearPendingInvite();
  return true;
}

/** Like allowed(), but «permission denied» (= not on the list yet) answers false instead of failing. */
async function allowedOrNot(session: Session) {
  try {
    return await allowed(session);
  } catch (error) {
    const code = (error as { code?: string })?.code || "";
    if (code === "permission-denied" || code === "firestore/permission-denied") return false;
    throw error;
  }
}

async function officeAuthorized(session: Session) {
  if (isOfficeAdmin(session.email)) return true;
  const snap = await getDoc(doc(session.db, "officeMembers", session.email));
  return snap.exists() && snap.data().authorized === true;
}

function presentUser(email: string, data: Record<string, unknown>): PublicUser {
  return {
    id: email,
    email,
    plan: data.plan === "free" ? "free" : "pro",
    isDemo: false,
    displayLabel: String(data.displayLabel || email.split("@")[0]),
    avatarColor: String(data.avatarColor || "emerald"),
    alternateEmail: String(data.alternateEmail || ""),
    publicKey: String(data.publicKey || ""),
    encPriv: (data.encPriv as Box) || { iv: "", ct: "" },
    recPriv: (data.recPriv as Box) || { iv: "", ct: "" },
    kdfSalt: String(data.kdfSalt || ""),
    role: data.role === "admin" ? "admin" : "member",
    accountKind: data.accountKind === "office" ? "office" : "personal",
    disabled: Boolean(data.disabled),
    secretKeyVersion: typeof data.secretKeyVersion === "number" ? data.secretKeyVersion : undefined,
    devUnlock: false,
  };
}

async function readUser(session: Session) {
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email)), 12000, "google_step_profile");
  if (!snap.exists()) throw new ApiError(404, "not_found");
  const user = presentUser(session.email, snap.data() as Record<string, unknown>);
  if (user.disabled) throw new ApiError(403, "account_disabled");
  // v1.2.46: a member an owner made admin (allowlist role) sees the admin screen; the profile role never changes.
  if (user.role !== "admin" && (await adminSession(session))) user.role = "admin";
  return user;
}

/** v1.2.46: the three fixed owners, or a member an owner promoted (allowlist role «admin», not disabled). */
async function adminSession(session: Session): Promise<boolean> {
  if (isAllowlistAdmin(session.email)) return true;
  try {
    const snap = await withTimeout(getDoc(doc(session.db, "allowlist", session.email)), 8000, "unavailable");
    return snap.exists() && snap.data().role === "admin" && snap.data().disabled !== true;
  } catch {
    return false;
  }
}

async function audit(session: Session, action: string, target: string) {
  const id = crypto.randomUUID();
  await setDoc(doc(session.db, "users", session.email, "audit", id), {
    action,
    target,
    at: new Date().toISOString(),
  }).catch(() => undefined);
}

function itemFrom(id: string, data: Record<string, unknown>): RemoteItem {
  return {
    id,
    teamId: data.teamId ? String(data.teamId) : null,
    iv: String(data.iv || ""),
    ct: String(data.ct || ""),
    wraps: (data.wraps as Record<string, string>) || {},
    expiresOn: data.expiresOn ? String(data.expiresOn) : null,
    createdBy: String(data.createdBy || ""),
    updatedBy: String(data.updatedBy || ""),
    createdAt: data.createdAt ? String(data.createdAt) : null,
    updatedAt: data.updatedAt ? String(data.updatedAt) : null,
    deletedAt: data.deletedAt ? String(data.deletedAt) : null,
    revision: Number(data.revision || 1),
    v: typeof data.v === "number" ? data.v : undefined,
    acl: Array.isArray(data.acl) ? (data.acl as RemoteItem["acl"]) : [],
  };
}

function itemPayload(email: string, body: Record<string, unknown>, previous?: RemoteItem) {
  const now = new Date().toISOString();
  return {
    iv: String(body.iv || previous?.iv || ""),
    ct: String(body.ct || previous?.ct || ""),
    wraps: (body.wraps as Record<string, string>) || previous?.wraps || {},
    acl: (body.acl as RemoteItem["acl"]) || previous?.acl || [{ email, permission: "edit", source: "owner" }],
    expiresOn: body.expiresOn == null ? previous?.expiresOn ?? null : String(body.expiresOn),
    createdBy: previous?.createdBy || email,
    updatedBy: email,
    revision: (previous?.revision || 0) + 1,
    deletedAt: previous?.deletedAt ?? null,
    createdAt: previous?.createdAt || now,
    updatedAt: now,
    teamId: previous?.teamId ?? null,
    ...(typeof body.v === "number" ? { v: body.v } : previous?.v ? { v: previous.v } : {}),
  };
}

// v1.2.15: live sync for the personal vault (like Ekip Merkezi): a change made on another computer shows up here
// within seconds. Cheap on purpose: one listener on the newest item (1 read per change) and one on the small
// settings/folders/categories documents. Our own writes are ignored (they are already on screen).
export async function watchVaultChanges(token: string, onChange: () => void): Promise<() => void> {
  const session = await sessionFromToken(token);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => { if (timer) clearTimeout(timer); timer = setTimeout(onChange, 800); };
  const seen = { items: false, blobs: false };
  const stopItems = onSnapshot(query(collection(session.db, "users", session.email, "items"), orderBy("updatedAt", "desc"), limit(1)), (snap) => {
    if (!seen.items) { seen.items = true; return; }
    if (!snap.metadata.hasPendingWrites) fire();
  }, () => undefined);
  const stopBlobs = onSnapshot(collection(session.db, "users", session.email, "blobs"), (snap) => {
    if (!seen.blobs) { seen.blobs = true; return; }
    if (!snap.metadata.hasPendingWrites) fire();
  }, () => undefined);
  return () => { stopItems(); stopBlobs(); if (timer) clearTimeout(timer); };
}

/** v1.2.52: e-mail resets of the master password, live and from the last two weeks (newest events first). */
export async function watchMasterResets(token: string, onEvents: (rows: { id: string; device: string; deviceId: string; at: string }[]) => void): Promise<() => void> {
  const session = await sessionFromToken(token);
  return onSnapshot(query(collection(session.db, "users", session.email, "events"), where("type", "==", "master_reset"), limit(20)), (snap) => {
    onEvents(snap.docs.map((row) => { const d = row.data(); return { id: row.id, device: String(d.device || ""), deviceId: String(d.deviceId || ""), at: String(d.at || "") }; }));
  }, () => undefined);
}

async function sessionFromToken(token?: string) {
  if (!token) throw new ApiError(401, "invalid_credentials");
  return vaultApp(token);
}

async function listItems(session: Session) {
  const user = await readUser(session);
  const items: RemoteItem[] = [];
  const own = await withTimeout(getDocs(collection(session.db, "users", session.email, "items")), 15000, "unavailable");
  for (const row of own.docs) items.push(itemFrom(row.id, row.data() as Record<string, unknown>));
  const shared = await withTimeout(getDocs(query(collection(session.db, "sharedItems"), where("readers", "array-contains", session.email))), 15000, "unavailable");
  for (const row of shared.docs) {
    if (row.data().ownerEmail === session.email) continue;
    items.push(itemFrom(row.id, row.data() as Record<string, unknown>));
  }
  if (user.accountKind === "office" || (await officeAuthorized(session))) {
    const office = await withTimeout(getDocs(collection(session.db, "officeVault")), 15000, "unavailable");
    for (const row of office.docs) items.push(itemFrom(row.id, { ...row.data(), teamId: "office-vault" }));
  }
  return { items };
}

async function writeItem(session: Session, id: string, payload: Record<string, unknown>, office: boolean) {
  if (office) await setDoc(doc(session.db, "officeVault", id), { ...payload, readers: Object.keys((payload.wraps as Record<string, string>) || {}) });
  else await setDoc(doc(session.db, "users", session.email, "items", id), payload);
}

function googleStepError(error: unknown, step: string) {
  if (error instanceof ApiError) return error;
  const code = firebaseCode(error, step);
  if (code.startsWith("google_step_") || code === "invite_required" || code === "account_disabled" || code === "invalid_credentials") {
    return new ApiError(401, code);
  }
  return new ApiError(401, step);
}

/**
 * v1.2.45: a Google user who is not on the list. A beta request for this address still waiting → «access_pending»
 * (so they know it is being looked at); otherwise «invite_required». Always signed out again: no vault access.
 */
async function notInvited(session: Session): Promise<ApiError> {
  let code = "invite_required";
  try {
    const snap = await withTimeout(getDoc(doc(session.db, "accessRequests", session.email)), 8000, "unavailable");
    if (snap.exists()) code = "access_pending";
  } catch { /* not readable → plain «not invited» */ }
  await signOut(session.auth).catch(() => undefined);
  sessions.delete(session.email);
  return new ApiError(403, code);
}
/**
 * v1.2.45 (2): «Davet kodum yok — beta için başvur» without any sign-in, so every address works (Hotmail, iCloud…).
 * The request only reaches the admins; nothing is opened by it. One request per address (create only): a second
 * one answers «access_pending». On approval the admin sends a one-time invite code to that address.
 */
const ACCESS_DAILY_MAX = 30; // keep equal to the limit in firestore.rules (accessMeta)

export async function submitAccessRequest(input: { email: string; name: string; note: string }) {
  const email = normalizeEmail(input.email);
  // the same shape the rules accept (lower case, plain ASCII), so a refused address is said up front
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || email.length > 100) throw new ApiError(400, "invalid-email");
  const clean = cleanAccessRequest(input);
  if (clean.name.length < 2) throw new ApiError(400, "invalid_input");
  const name = "vault:public";
  const app = getApps().find((row) => row.name === name) ?? initializeApp(VAULT_FIREBASE, name);
  const db = firestoreFor(app);
  // Without a sign-in a script could write without end and use up the free daily quota the vaults share. So every
  // request also raises one counter per UTC day in the same batch; the rules refuse request #31 of the day. The
  // counter is never read here: it names the last applicant, so only admins may read it.
  const batch = writeBatch(db);
  batch.set(doc(db, "accessRequests", email), { email, name: clean.name, note: clean.note, platform: accessPlatform(), createdAt: serverTimestamp() });
  batch.set(doc(db, "accessMeta", String(Math.floor(Date.now() / 86_400_000))), { count: increment(1), last: email }, { merge: true });
  try {
    await withTimeout(batch.commit(), 15000, "unavailable");
  } catch (error) {
    const code = (error as { code?: string })?.code || (error instanceof ApiError ? error.code : "");
    // Refused: a request for this address may be waiting, today's limit may be reached (or the clock is far off).
    // The two cannot be told apart without reading, so one honest message.
    if (code.includes("permission-denied")) throw new ApiError(409, "access_refused");
    throw new ApiError(503, "unavailable");
  }
  return "access_requested" as const;
}
function accessPlatform() {
  if (isPhoneApp()) return "phone";
  if (typeof window !== "undefined" && (window as { pm169Desktop?: unknown }).pm169Desktop) return "desktop";
  return "web";
}

export async function completeGoogleTokens(idToken: string, accessToken: string) {
  if (!idToken) throw new ApiError(401, "google_failed");
  const oauth = GoogleAuthProvider.credential(idToken, accessToken || null);
  let email = emailFromIdToken(idToken);
  if (!email) {
    const pendingName = "vault:google-token";
    const pendingApp = getApps().find((row) => row.name === pendingName) ?? initializeApp(VAULT_FIREBASE, pendingName);
    const pendingAuth = authFor(pendingApp);
    try {
      await withTimeout(persistAuth(pendingAuth), 12000, "google_step_persistence");
      const cred = await withTimeout(signInWithCredential(pendingAuth, oauth), 12000, "google_step_credential");
      email = normalizeEmail(cred.user.email || "");
    } catch (error) {
      throw googleStepError(error, "google_step_credential");
    } finally {
      await signOut(pendingAuth).catch(() => undefined);
    }
  }
  if (!email) throw new ApiError(401, "google_step_jwt");
  const profileLookup = restGet(`users/${encodeURIComponent(email)}`, idToken, 5000).catch(() => null);
  const app = getApps().find((row) => row.name === appName(email)) ?? initializeApp(VAULT_FIREBASE, appName(email));
  const auth = authFor(app);
  try {
    await withTimeout(persistAuth(auth), 12000, "google_step_persistence");
    await withTimeout(signInWithCredential(auth, oauth), 12000, "google_step_credential");
  } catch (error) {
    throw googleStepError(error, error instanceof ApiError ? error.code : "google_step_credential");
  }
  if (!auth.currentUser) throw new ApiError(401, "google_step_credential");
  const session = { email, app, auth, db: firestoreFor(app), user: auth.currentUser };
  sessions.set(email, session);
  rememberGoogleCredential(email, oauth);
  if (!isPreseeded(email)) {
    let invited = false;
    try {
      const allow = await restGet(`allowlist/${encodeURIComponent(email)}`, idToken, 5000);
      invited = !allow.missing && allow.data?.disabled !== true;
    } catch {
      try {
        invited = await allowedOrNot(session);
      } catch (error) {
        throw googleStepError(error, "google_step_allowlist");
      }
    }
    if (!invited) invited = await redeemPendingInvite(session).catch(async (error) => { await signOut(auth).catch(() => undefined); sessions.delete(email); throw error; });
    if (!invited) throw await notInvited(session);
  }
  const restProfile = await profileLookup;
  if (restProfile?.missing) {
    return { email, token: email, needsSetup: true, user: null };
  }
  if (restProfile?.data) {
    const user = presentUser(email, restProfile.data as Record<string, unknown>);
    if (user.disabled) throw new ApiError(403, "account_disabled");
    return { email, token: email, needsSetup: false, user };
  }
  let profile;
  try {
    profile = await withTimeout(getDoc(doc(session.db, "users", email)), 12000, "google_step_profile");
  } catch (error) {
    throw googleStepError(error, "google_step_profile");
  }
  return {
    email,
    token: email,
    needsSetup: !profile.exists(),
    user: profile.exists() ? presentUser(email, profile.data() as Record<string, unknown>) : null,
  };
}

export async function signInVaultGoogle() {
  if (isPhoneApp()) return completeGoogleTokens(await phoneGoogleIdToken(), "");
  const pendingName = "vault:google";
  const pendingApp = getApps().find((row) => row.name === pendingName) ?? initializeApp(VAULT_FIREBASE, pendingName);
  const pendingAuth = authFor(pendingApp);
  await persistAuth(pendingAuth);
  const cred = await signInWithPopup(pendingAuth, new GoogleAuthProvider());
  const email = normalizeEmail(cred.user.email || "");
  const oauth = GoogleAuthProvider.credentialFromResult(cred);
  if (!email || !oauth) {
    await signOut(pendingAuth).catch(() => undefined);
    throw new ApiError(401, "invalid_credentials");
  }
  const app = getApps().find((row) => row.name === appName(email)) ?? initializeApp(VAULT_FIREBASE, appName(email));
  const auth = authFor(app);
  await persistAuth(auth);
  await withTimeout(signInWithCredential(auth, oauth), 12000, "google_step_credential");
  await signOut(pendingAuth).catch(() => undefined);
  if (!auth.currentUser) throw new ApiError(401, "invalid_credentials");
  const session = { email, app, auth, db: firestoreFor(app), user: auth.currentUser };
  sessions.set(email, session);
  rememberGoogleCredential(email, oauth);
  if (!(await allowedOrNot(session)) && !(await redeemPendingInvite(session).catch(async (error) => { await signOut(auth).catch(() => undefined); sessions.delete(email); throw error; }))) {
    throw await notInvited(session);
  }
  const profile = await withTimeout(getDoc(doc(session.db, "users", email)), 12000, "google_step_profile");
  return {
    email,
    token: email,
    needsSetup: !profile.exists(),
    user: profile.exists() ? presentUser(email, profile.data() as Record<string, unknown>) : null,
  };
}

export async function firebaseApi<T>(path: string, opts: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const method = opts.method || (opts.body ? "POST" : "GET");
  const [rawPath, queryString] = path.split("?");
  const parts = rawPath.split("/").filter(Boolean);
  const body = (opts.body && typeof opts.body === "object" ? opts.body : {}) as Record<string, unknown>;
  const key = `${method} ${parts.join("/")}`;

  if (key === "GET health") return { ok: true, service: "169 Password Manager" } as T;

  if (key === "POST auth/prepare") {
    const email = normalizeEmail(String(body.email || ""));
    return { kdf: "pbkdf2-sha256", iterations: 600000, kdfSalt: await kdfSaltFor(email) } as T;
  }

  if (key === "POST auth/register") {
    const email = normalizeEmail(String(body.email || ""));
    const authVerifier = String(body.authVerifier || "");
    if (authVerifier.length < 16) throw new ApiError(400, "invalid_input");
    const session = await openSessionForRegister(email, authVerifier);
    // v1.2.41: any e-mail provider (iCloud, Hotmail, Yahoo…) with an invite code. Firestore needs a verified
    // address first, so an unverified sign-up stops here (the account is kept for the verification link).
    if (!isPreseeded(email)) {
      await withTimeout(session.user.reload(), 12000, "google_step_credential").catch(() => undefined);
      if (session.auth.currentUser) session.user = session.auth.currentUser;
      if (!session.user.emailVerified) throw new ApiError(403, "email_unverified");
      await session.user.getIdToken(true).catch(() => undefined);
    }
    // A wrong / used / expired code throws its own error and keeps the verified login, so the user can type the
    // right code without verifying again. No code at all → not invited → the login is removed as before.
    if (!(await allowedOrNot(session)) && !(await redeemPendingInvite(session))) {
      await deleteUser(session.user).catch(() => undefined);
      await signOut(session.auth).catch(() => undefined);
      sessions.delete(email);
      throw new ApiError(403, "invite_required");
    }
    const existing = await getDoc(doc(session.db, "users", email));
    if (existing.exists()) throw new ApiError(409, "email_in_use");
    const office = await officeAuthorized(session);
    const profile = {
      email,
      publicKey: String(body.publicKey || ""),
      encPriv: body.encPriv,
      recPriv: body.recPriv,
      kdfSalt: await kdfSaltFor(email),
      displayLabel: String(body.displayLabel || email.split("@")[0]).slice(0, 40),
      avatarColor: String(body.avatarColor || "emerald").slice(0, 24),
      alternateEmail: "",
      role: isAllowlistAdmin(email) ? "admin" : "member",
      accountKind: office ? "office" : "personal",
      disabled: false,
      plan: "pro",
      recoveryVerifierHash: await sha256Hex(String(body.recoveryVerifier || "")),
      ...(typeof body.secretKeyVersion === "number" ? { secretKeyVersion: body.secretKeyVersion } : {}),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(session.db, "users", email), profile);
    await setDoc(doc(session.db, "publicKeys", email), { email, publicKey: profile.publicKey });
    await audit(session, "register", "account");
    return { token: email, user: presentUser(email, profile) } as T;
  }

  if (key === "POST auth/login") {
    const email = normalizeEmail(String(body.email || ""));
    let session: Session;
    try {
      session = await openSession(email, String(body.authVerifier || ""));
    } catch (error) {
      const code = firebaseCode(error, "invalid_credentials");
      if (isPreseeded(email) && (code === "auth/user-not-found" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials" || code === "invalid_credentials")) {
        const registered = await emailRegistered(email).catch(() => true);
        if (!registered) throw new ApiError(404, "account_missing");
      }
      throw error instanceof ApiError ? error : new ApiError(401, code);
    }
    // v1.2.41: an invite sign-up whose link was not clicked yet → say so (instead of «not on the list»).
    if (!isPreseeded(email) && !session.user.emailVerified) {
      await withTimeout(session.user.reload(), 12000, "google_step_credential").catch(() => undefined);
      if (session.auth.currentUser) session.user = session.auth.currentUser;
      if (!session.user.emailVerified) throw new ApiError(403, "email_unverified");
      await session.user.getIdToken(true).catch(() => undefined);
    }
    // v1.2.41: a verified invite sign-up that closed the page while waiting redeems its code here.
    if (!(await allowedOrNot(session)) && !(await redeemPendingInvite(session).catch(async (error) => { await signOut(session.auth).catch(() => undefined); sessions.delete(email); throw error; }))) {
      await signOut(session.auth).catch(() => undefined);
      sessions.delete(email);
      throw new ApiError(403, "invite_required");
    }
    // v1.2.41: signed in and invited but no vault yet (sign-up interrupted) → «create your vault» screen.
    const user = await readUser(session).catch((error) => {
      if (error instanceof ApiError && error.code === "not_found") throw new ApiError(404, "account_missing");
      throw error;
    });
    await audit(session, "login_success", nullSafe());
    return { token: email, user } as T;
  }

  if (key === "POST auth/recover") {
    const email = normalizeEmail(String(body.email || ""));
    let session: Session;
    try {
      session = await vaultApp(email);
    } catch {
      throw new ApiError(401, "recover_signin");
    }
    const user = await readUser(session);
    const hash = await sha256Hex(String(body.recoveryVerifier || ""));
    const snap = await withTimeout(getDoc(doc(session.db, "users", email)), 12000, "google_step_profile");
    if (String(snap.data()?.recoveryVerifierHash || "") !== hash) throw new ApiError(401, "invalid_credentials");
    return { token: email, user } as T;
  }

  if (key === "POST auth/google") {
    return (await signInVaultGoogle()) as T;
  }

  const session = await sessionFromToken(opts.token);

  if (key === "POST auth/logout") {
    await signOut(session.auth).catch(() => undefined);
    sessions.delete(session.email);
    return { ok: true } as T;
  }

  if (key === "GET me") return { user: await readUser(session), devUnlock: false } as T;

  if (key === "PATCH me") {
    const user = await readUser(session);
    const next = {
      ...(await getDoc(doc(session.db, "users", session.email))).data(),
      displayLabel: body.displayLabel == null ? user.displayLabel : String(body.displayLabel).slice(0, 40),
      avatarColor: body.avatarColor == null ? user.avatarColor : String(body.avatarColor).slice(0, 24),
      alternateEmail: body.alternateEmail == null ? user.alternateEmail : String(body.alternateEmail).slice(0, 120),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(session.db, "users", session.email), next);
    return { user: presentUser(session.email, next as Record<string, unknown>) } as T;
  }

  if (key === "POST auth/change-password") {
    const user = await readUser(session);
    const recoveryVerifier = String(body.recoveryVerifier || "");
    const authVerifier = String(body.authVerifier || "");
    if (!recoveryVerifier && !authVerifier) throw new ApiError(401, "invalid_credentials");
    if (recoveryVerifier) {
      const hash = await sha256Hex(recoveryVerifier);
      const snap = await getDoc(doc(session.db, "users", session.email));
      if (String(snap.data()?.recoveryVerifierHash || "") !== hash) throw new ApiError(401, "invalid_credentials");
    } else if (session.user.providerData.some((provider) => provider.providerId === "password")) {
      const signedIn = await signInWithEmailAndPassword(session.auth, session.email, authVerifier).catch(() => null);
      if (!signedIn) throw new ApiError(401, "invalid_credentials");
    }
    // v1.2.55: a Google-only login has no password to check here; the caller has already proved the master password
    // by opening the vault key with it (changeMasterPassword).
    const nextAuth = String(body.newAuthVerifier || "");
    if (nextAuth.length < 16) throw new ApiError(400, "invalid_input");
    const hasPassword = session.user.providerData.some((provider) => provider.providerId === "password");
    if (hasPassword) await updatePassword(session.user, nextAuth);
    else await linkWithCredential(session.user, EmailAuthProvider.credential(session.email, nextAuth));
    const snap = await getDoc(doc(session.db, "users", session.email));
    const next = {
      ...snap.data(),
      kdfSalt: await kdfSaltFor(session.email),
      encPriv: body.newEncPriv || user.encPriv,
      recPriv: body.keepRecovery ? snap.data()?.recPriv : body.newRecPriv || snap.data()?.recPriv,
      recoveryVerifierHash: body.newRecoveryVerifier ? await sha256Hex(String(body.newRecoveryVerifier)) : snap.data()?.recoveryVerifierHash,
      updatedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(session.db, "users", session.email), next);
    } catch (error) {
      // v1.2.67: the vault still has the old key, so the sign-in goes back to the old password too (never two different ones).
      if (hasPassword && authVerifier) await updatePassword(session.user, authVerifier).catch(() => undefined);
      throw error;
    }
    await audit(session, "password_change", "account");
    return { ok: true } as T;
  }

  if (key === "DELETE account" || key === "DELETE account/") {
    const authVerifier = String(body.authVerifier || "");
    if (authVerifier.length < 16) throw new ApiError(401, "invalid_credentials");
    // Google accounts have no password sign-in: a Google confirmation from the last few minutes counts instead.
    // (The caller has already checked the master password against the vault key.)
    const hasPassword = session.user.providerData.some((provider) => provider.providerId === "password");
    const signedIn = hasPassword ? await signInWithEmailAndPassword(session.auth, session.email, authVerifier).catch(() => null) : null;
    const lastSignIn = Date.parse(session.user.metadata.lastSignInTime || "");
    if (!signedIn && !(Date.now() - lastSignIn < 4 * 60_000)) {
      const google = session.user.providerData.some((provider) => provider.providerId === "google.com");
      throw new ApiError(401, google ? "reauth_google" : "invalid_credentials");
    }
    const userSnap = await getDoc(doc(session.db, "users", session.email));
    if (!userSnap.exists()) throw new ApiError(404, "not_found");
    for (const kind of ["items", "blobs", "devices", "events"]) {
      const rows = await getDocs(collection(session.db, "users", session.email, kind));
      for (const row of rows.docs) await deleteDoc(row.ref);
    }
    await deleteDoc(doc(session.db, "users", session.email, "private", "recovery")).catch(() => undefined);
    await deleteDoc(doc(session.db, "publicKeys", session.email)).catch(() => undefined);
    const lent = await getDocs(query(collection(session.db, "sharedItems"), where("ownerEmail", "==", session.email)));
    for (const row of lent.docs) await deleteDoc(row.ref);
    await deleteDoc(doc(session.db, "users", session.email));
    // The rules release these two only once the profile is gone AND within 10 minutes of a real sign-in (recentLogin), so a stolen session cannot erase them.
    for (const kind of ["audit", "snapshots"]) {
      const rows = await getDocs(collection(session.db, "users", session.email, kind)).catch(() => null);
      for (const row of rows?.docs || []) await deleteDoc(row.ref).catch(() => undefined);
    }
    await deleteDoc(doc(session.db, "vaultUsers", session.user.uid)).catch(() => undefined);
    await deleteUser(session.auth.currentUser || session.user).catch(() => undefined);
    sessions.delete(session.email);
    return { ok: true } as T;
  }

  if (key === "GET vault/items") return (await listItems(session)) as T;

  if (key === "POST vault/items" || key === "POST vault/items/batch") {
    if (key.endsWith("batch")) {
      const rows = (body.items as BulkUpsertItemInput[]) || [];
      return (await bulkUpsertItems(session.email, rows)) as T;
    }
    const user = await readUser(session);
    const office = user.accountKind === "office" || (await officeAuthorized(session));
    const id = crypto.randomUUID();
    await writeItem(session, id, itemPayload(session.email, body), office);
    await audit(session, "item_create", "vault");
    return { id } as T;
  }

  if (parts[0] === "vault" && parts[1] === "items" && parts[2]) {
    const id = parts[2];
    const user = await readUser(session);
    const office = user.accountKind === "office" || (await officeAuthorized(session));
    const personalRef = doc(session.db, "users", session.email, "items", id);
    const officeRef = doc(session.db, "officeVault", id);
    const personal = await getDoc(personalRef);
    const officeSnap = office ? await getDoc(officeRef) : null;
    const current = personal.exists() ? personal : officeSnap?.exists() ? officeSnap : null;
    const inOffice = Boolean(!personal.exists() && officeSnap?.exists());

    if (method === "PATCH" && !parts[3]) {
      if (!current) throw new ApiError(404, "not_found");
      const previous = itemFrom(id, current.data() as Record<string, unknown>);
      if (body.baseRevision != null && Number(body.baseRevision) !== previous.revision && body.force !== true) {
        throw new ApiError(409, "conflict");
      }
      await writeItem(session, id, itemPayload(session.email, body, previous), inOffice);
      return { ok: true, revision: previous.revision + 1 } as T;
    }
    if (method === "DELETE" && !parts[3]) {
      if (!current) throw new ApiError(404, "not_found");
      const previous = itemFrom(id, current.data() as Record<string, unknown>);
      await writeItem(session, id, { ...itemPayload(session.email, {}, previous), deletedAt: new Date().toISOString() }, inOffice);
      return { ok: true } as T;
    }
    if (method === "DELETE" && parts[3] === "purge") {
      if (!current) throw new ApiError(404, "not_found");
      if (inOffice) await deleteDoc(officeRef);
      else await deleteDoc(personalRef);
      return { ok: true } as T;
    }
    if (method === "POST" && parts[3] === "restore") {
      if (!current) throw new ApiError(404, "not_found");
      const previous = itemFrom(id, current.data() as Record<string, unknown>);
      await writeItem(session, id, { ...itemPayload(session.email, {}, previous), deletedAt: null }, inOffice);
      return { ok: true } as T;
    }
    if (method === "POST" && parts[3] === "acl") {
      if (!current) throw new ApiError(404, "not_found");
      const previous = itemFrom(id, current.data() as Record<string, unknown>);
      const wraps = (body.wraps as Record<string, string>) || previous.wraps;
      const acl = (body.acl as RemoteItem["acl"]) || previous.acl;
      const payload = { ...itemPayload(session.email, { wraps, acl }, previous), wraps, acl };
      await writeItem(session, id, payload, inOffice);
      const readers = [...new Set([session.email, ...acl.map((row) => row.email)])];
      if (readers.length > 1) {
        await setDoc(doc(session.db, "sharedItems", id), { ...payload, ownerEmail: session.email, readers });
      } else {
        await deleteDoc(doc(session.db, "sharedItems", id)).catch(() => undefined);
      }
      return { ok: true } as T;
    }
  }

  if (parts[0] === "blobs" && parts[1]) {
    const ref = doc(session.db, "users", session.email, "blobs", parts[1]);
    if (method === "GET") {
      const snap = await getDoc(ref);
      return { blob: snap.exists() ? { iv: String(snap.data().iv), ct: String(snap.data().ct) } : null } as T;
    }
    if (method === "PUT") {
      await setDoc(ref, { iv: String(body.iv || ""), ct: String(body.ct || "") });
      return { ok: true } as T;
    }
    if (method === "DELETE") {
      await deleteDoc(ref);
      return { ok: true } as T;
    }
  }

  if (key === "GET keys") {
    const email = normalizeEmail(new URLSearchParams(queryString || "").get("email") || "");
    const snap = await getDoc(doc(session.db, "publicKeys", email));
    if (!snap.exists()) throw new ApiError(404, "not_found");
    return { publicKey: String(snap.data().publicKey || "") } as T;
  }

  if (key === "GET office/peers") {
    const peers = [];
    for (const email of ["office1@example.com", "office2@example.com"]) {
      const snap = await getDoc(doc(session.db, "publicKeys", email));
      if (snap.exists()) peers.push({ email, publicKey: String(snap.data().publicKey || ""), displayLabel: "", avatarColor: "emerald" });
    }
    const members = await getDocs(collection(session.db, "officeMembers")).catch(() => null);
    if (members) {
      for (const row of members.docs) {
        if (row.data().authorized !== true) continue;
        const snap = await getDoc(doc(session.db, "publicKeys", row.id));
        if (snap.exists() && !peers.some((peer) => peer.email === row.id)) {
          peers.push({ email: row.id, publicKey: String(snap.data().publicKey || ""), displayLabel: "", avatarColor: "emerald" });
        }
      }
    }
    return { peers } as T;
  }

  if (key === "GET office/members") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const snap = await getDocs(collection(session.db, "allowlist"));
    const members = snap.docs.map((row) => ({
      email: row.id,
      role: row.data().role === "admin" || isAllowlistAdmin(row.id) ? "admin" : "member",
      owner: isAllowlistAdmin(row.id),
      accountKind: row.data().accountKind === "office" ? "office" : "personal",
      disabled: Boolean(row.data().disabled),
    }));
    for (const email of ["owner@example.com", "office1@example.com", "office2@example.com", "member@example.com"]) {
      if (!members.some((row) => row.email === email)) {
        members.push({
          email,
          role: isAllowlistAdmin(email) ? "admin" : "member",
          owner: isAllowlistAdmin(email),
          accountKind: isOfficeAdmin(email) ? "office" : "personal",
          disabled: false,
        });
      }
    }
    return { members, restrictSignup: true, canSetRoles: isAllowlistAdmin(session.email) } as T;
  }

  if (key === "POST office/members") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const email = normalizeEmail(String(body.email || ""));
    const office = body.accountKind === "office";
    if (office && !isOfficeAdmin(session.email)) throw new ApiError(403, "forbidden");
    // only the three owners make admins, and an existing admin entry is not overwritten by anyone else
    if (body.role === "admin" && !isAllowlistAdmin(session.email)) throw new ApiError(403, "forbidden");
    if (!isAllowlistAdmin(session.email)) {
      const prev = await getDoc(doc(session.db, "allowlist", email)).catch(() => null);
      if (prev?.exists() && prev.data().role === "admin") throw new ApiError(403, "forbidden");
    }
    await setDoc(doc(session.db, "allowlist", email), {
      email,
      role: body.role === "admin" ? "admin" : "member",
      accountKind: office ? "office" : "personal",
      disabled: false,
      office,
    });
    if (office && isOfficeAdmin(session.email)) {
      await setDoc(doc(session.db, "officeMembers", email), { email, authorized: true });
    }
    return { ok: true } as T;
  }

  if (key === "PATCH office/members") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const email = normalizeEmail(String(body.email || ""));
    const ref = doc(session.db, "allowlist", email);
    const snap = await getDoc(ref);
    const current = snap.exists() ? snap.data() : { email, role: "member", accountKind: "personal", disabled: false, office: false };
    const owner = isAllowlistAdmin(session.email);
    // v1.2.46: role changes («Yönetici yap» / «Üyeliğe al») only by the three owners; the owners themselves stay admins.
    const role = body.role === "admin" || body.role === "member" ? body.role : current.role === "admin" ? "admin" : "member";
    if (role !== (current.role === "admin" ? "admin" : "member") && !owner) throw new ApiError(403, "forbidden");
    if (isAllowlistAdmin(email) && (role !== "admin" || body.disabled === true)) throw new ApiError(403, "forbidden");
    if (!owner && current.role === "admin") throw new ApiError(403, "forbidden");
    await setDoc(ref, { ...current, email, role, disabled: typeof body.disabled === "boolean" ? body.disabled : Boolean(current.disabled) });
    return { ok: true } as T;
  }

  // v1.2.17: invite codes (admins only). The plain code is shown once to the admin and never stored.
  if (key === "GET invites") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const snap = await getDocs(collection(session.db, "invites"));
    const invites = snap.docs.map((row) => {
      const d = row.data() as { note?: string; createdBy?: string; createdAt?: Timestamp; expiresAt?: Timestamp; used?: boolean; usedBy?: string; usedAt?: Timestamp };
      return { id: row.id, note: String(d.note || ""), createdBy: String(d.createdBy || ""), createdAt: d.createdAt?.toDate().toISOString() || "", expiresAt: d.expiresAt?.toDate().toISOString() || "", used: Boolean(d.used), usedBy: String(d.usedBy || ""), usedAt: d.usedAt?.toDate?.().toISOString() || "" };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { invites } as T;
  }

  if (key === "POST invites") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const code = String(body.code || "");
    if (!looksLikeInviteCode(code)) throw new ApiError(400, "invalid_input");
    const id = await inviteId(code);
    await setDoc(doc(session.db, "invites", id), {
      note: String(body.note || "").slice(0, 60),
      createdBy: session.email,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 7 * 86_400_000),
      used: false,
    });
    return { ok: true, id } as T;
  }

  // v1.2.45: beta access requests (admins only). Approve = a one-time invite code for that address + request removed.
  if (key === "GET access-requests") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const snap = await getDocs(collection(session.db, "accessRequests"));
    const requests = snap.docs.map((row) => {
      const d = row.data() as { name?: string; note?: string; platform?: string; createdAt?: Timestamp };
      return { email: row.id, name: String(d.name || ""), note: String(d.note || ""), platform: String(d.platform || ""), createdAt: d.createdAt?.toDate?.().toISOString() || "" };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { requests } as T;
  }

  if (key === "POST access-requests") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const email = normalizeEmail(String(body.email || ""));
    if (!email || isPreseeded(email)) throw new ApiError(400, "invalid_input");
    // Approve or reject: the request leaves the list. Approving also creates a one-time invite code (POST invites,
    // made by the admin screen) that the admin sends to this address: the person signs up with the code as usual.
    await deleteDoc(doc(session.db, "accessRequests", email));
    return { ok: true } as T;
  }

  if (key === "DELETE invites") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    await deleteDoc(doc(session.db, "invites", String(body.id || "")));
    return { ok: true } as T;
  }

  if (key === "DELETE office/members") {
    if (!(await adminSession(session))) throw new ApiError(403, "forbidden");
    const email = normalizeEmail(String(body.email || ""));
    if (isPreseeded(email)) throw new ApiError(403, "forbidden");
    if (!isAllowlistAdmin(session.email)) {
      const prev = await getDoc(doc(session.db, "allowlist", email)).catch(() => null);
      if (prev?.exists() && prev.data().role === "admin") throw new ApiError(403, "forbidden");
    }
    await deleteDoc(doc(session.db, "allowlist", email));
    await deleteDoc(doc(session.db, "officeMembers", email)).catch(() => undefined);
    return { ok: true } as T;
  }

  // v1.2.18: devices + 14-day security log.
  if (key === "GET devices") {
    const snap = await getDocs(collection(session.db, "users", session.email, "devices"));
    return { devices: snap.docs.map((row) => ({ id: row.id, ...row.data() })) } as T;
  }
  if (key === "POST devices") {
    const id = String(body.id || "").slice(0, 64);
    if (!/^[a-z0-9-]{8,64}$/.test(id)) throw new ApiError(400, "invalid_request");
    const d = (body.device || {}) as Record<string, unknown>;
    const s = (v: unknown, max: number) => String(v ?? "").slice(0, max);
    const ref = doc(session.db, "users", session.email, "devices", id);
    const prev = await getDoc(ref).catch(() => null);
    const old = prev?.exists() ? (prev.data() as Record<string, unknown>) : null;
    const now = new Date().toISOString();
    const row: Record<string, unknown> = {
      kind: ["desktop", "web", "pwa", "extension", "mobile"].includes(String(d.kind)) ? String(d.kind) : "web",
      name: s(d.name, 80) || "Cihaz",
      browser: s(d.browser, 40),
      os: s(d.os, 40),
      conn: s(d.conn, 20),
      firstSeen: old ? s(old.firstSeen, 40) || now : now,
      lastSeen: now,
      public: Boolean(d.public),
      revoked: old ? Boolean(old.revoked) : false,
    };
    if (old?.revokedAt) row.revokedAt = s(old.revokedAt, 40);
    await setDoc(ref, row);
    return { ok: true, isNew: !old, revoked: row.revoked } as T;
  }
  if (key === "POST devices/revoke") {
    const id = String(body.id || "").slice(0, 64);
    const ref = doc(session.db, "users", session.email, "devices", id);
    const prev = await getDoc(ref);
    if (!prev.exists()) throw new ApiError(404, "not_found");
    await setDoc(ref, { ...prev.data(), revoked: true, revokedAt: new Date().toISOString() });
    return { ok: true } as T;
  }
  if (key === "DELETE devices") {
    await deleteDoc(doc(session.db, "users", session.email, "devices", String(body.id || "").slice(0, 64)));
    return { ok: true } as T;
  }
  if (key === "GET events") {
    const snap = await getDocs(collection(session.db, "users", session.email, "events"));
    const cutoff = Date.now() - 14 * 86_400_000;
    const rows = snap.docs.map((row) => ({ id: row.id, ...(row.data() as Record<string, unknown>) }));
    // Keep at most two weeks: older events are removed here (only the owner can).
    const old = rows.filter((r) => Date.parse(String((r as { at?: string }).at || "")) < cutoff);
    await Promise.all(old.map((r) => deleteDoc(doc(session.db, "users", session.email, "events", r.id)).catch(() => undefined)));
    return { events: rows.filter((r) => !old.includes(r)) } as T;
  }
  if (key === "POST events") {
    const s = (v: unknown, max: number) => String(v ?? "").slice(0, max);
    const now = new Date();
    await addDoc(collection(session.db, "users", session.email, "events"), {
      type: s(body.type, 40) || "event",
      device: s(body.device, 80),
      deviceId: s(body.deviceId, 64),
      detail: s(body.detail, 120),
      at: now.toISOString(),
      atTs: Timestamp.fromDate(now),
    });
    return { ok: true } as T;
  }

  if (key === "GET audit") {
    const snap = await getDocs(collection(session.db, "users", session.email, "audit"));
    return { events: snap.docs.map((row) => ({ id: row.id, ...row.data() })) } as T;
  }

  if (key === "POST session/lock" || key === "GET session/lock") return { ok: true, locked: Boolean(body.locked) } as T;
  if (key === "GET sessions") return { sessions: [] } as T;
  if (key === "GET teams") return { teams: [] } as T;
  if (key === "GET emergency") return [] as T;
  if (key === "GET snapshots") return { snapshots: [] } as T;
  if (key === "GET reset-requests") return { requests: [] } as T;
  if (key === "POST snapshots") return { ok: true } as T;
  if (key === "POST emergency" || key === "POST handoff" || key === "POST teams") throw new ApiError(501, "request_failed");

  throw new ApiError(404, "not_found");
}

function nullSafe() {
  return "account";
}

async function openSessionForRegister(email: string, password: string) {
  const normalized = normalizeEmail(email);
  const name = appName(normalized);
  const app = getApps().find((row) => row.name === name) ?? initializeApp(VAULT_FIREBASE, name);
  const auth = authFor(app);
  await persistAuth(auth);
  try {
    await withTimeout(createUserWithEmailAndPassword(auth, normalized, password), 12000, "google_step_credential");
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String((error as { code: string }).code) : "";
    if (code === "auth/email-already-in-use") {
      await signInWithEmailAndPassword(auth, normalized, password).catch(() => {
        throw new ApiError(409, "email_in_use");
      });
    } else {
      throw new ApiError(400, firebaseCode(error, "invalid_input"));
    }
  }
  if (!auth.currentUser) throw new ApiError(401, "invalid_credentials");
  const session = { email: normalized, app, auth, db: firestoreFor(app), user: auth.currentUser };
  sessions.set(normalized, session);
  return session;
}

function isFirestoreDenied(error: unknown) {
  const code = firebaseCode(error, "");
  return code === "permission-denied" || code === "firestore/permission-denied";
}

function wrapFirestoreError(error: unknown, fallback: string) {
  if (error instanceof ApiError) return error;
  const code = firebaseCode(error, fallback);
  return new ApiError(code === "permission-denied" ? 403 : 500, code);
}

// v1.2.41 — invite sign-up with any e-mail provider. The Firebase password is the vault's authVerifier (derived
// on this device from the master password), exactly like the existing e-mail sign-in, so later sign-ins just work.
// Firestore is touched only after the address is verified (rules: verifiedEmail()).
export async function startEmailSignup(email: string, authVerifier: string, lang: "tr" | "en"): Promise<{ verified: boolean }> {
  if (authVerifier.length < 16) throw new ApiError(400, "invalid_input");
  let session: Session;
  try {
    session = await openSessionForRegister(email, authVerifier);
  } catch (error) {
    // the address already has an account with another password → it is not a fresh sign-up
    if (error instanceof ApiError && error.code === "email_in_use") throw new ApiError(409, "email_in_use");
    throw error;
  }
  await withTimeout(session.user.reload(), 12000, "google_step_credential").catch(() => undefined);
  if (session.auth.currentUser) session.user = session.auth.currentUser;
  if (session.user.emailVerified) return { verified: true };
  session.auth.languageCode = lang;
  await withTimeout(sendEmailVerification(session.user, { url: `${VAULT_HOST}/` }), 12000, "verify_send").catch((error) => {
    const code = firebaseCode(error, "verify_send");
    // «too many requests» = a link was sent moments ago; the user can still click that one
    if (code !== "auth/too-many-requests") throw new ApiError(429, code);
  });
  return { verified: false };
}

export async function resendEmailVerification(email: string, lang: "tr" | "en") {
  const session = sessions.get(normalizeEmail(email));
  if (!session?.auth.currentUser) throw new ApiError(401, "invalid_credentials");
  session.auth.languageCode = lang;
  await withTimeout(sendEmailVerification(session.auth.currentUser, { url: `${VAULT_HOST}/` }), 12000, "verify_send")
    .catch((error) => { throw new ApiError(429, firebaseCode(error, "verify_send")); });
}

/** True once the user clicked the link in the verification e-mail (checked without any Firestore access). */
export async function emailVerifiedNow(email: string): Promise<boolean> {
  const session = sessions.get(normalizeEmail(email));
  const user = session?.auth.currentUser;
  if (!session || !user) return false;
  await withTimeout(user.reload(), 12000, "google_step_credential").catch(() => undefined);
  const fresh = session.auth.currentUser || user;
  session.user = fresh;
  if (!fresh.emailVerified) return false;
  await fresh.getIdToken(true).catch(() => undefined);
  return true;
}

/** Give up a sign-up that was never verified (the user changed the address): removes the unverified login only. */
export async function cancelEmailSignup(email: string) {
  const normalized = normalizeEmail(email);
  const session = sessions.get(normalized);
  const user = session?.auth.currentUser;
  if (session && user && !user.emailVerified) await deleteUser(user).catch(() => undefined);
  if (session) await signOut(session.auth).catch(() => undefined);
  sessions.delete(normalized);
}

async function linkPasswordProviderBestEffort(session: Session, authVerifier: string) {
  // v1.2.6: the password provider only enables later e-mail/password sign-in. The user is already
  // authenticated with Google, so a link failure must never block creating the vault.
  try {
    await withTimeout(linkWithCredential(session.user, EmailAuthProvider.credential(session.email, authVerifier)), 12000, "google_step_credential");
  } catch (error) {
    const code = firebaseCode(error, "google_failed");
    if (code !== "auth/provider-already-linked") {
      // Already has a password (e.g. retry after a failed attempt): update it to this master password.
      if (code === "auth/email-already-in-use" || code === "auth/credential-already-in-use" || code === "auth/provider-already-linked") {
        await withTimeout(updatePassword(session.user, authVerifier), 12000, "google_step_credential").catch(() => undefined);
      } else {
        console.warn("[169] password provider link skipped:", code);
      }
    }
  }
  if (session.auth.currentUser) session.user = session.auth.currentUser;
}

export async function finishGoogleVault(email: string, profile: Record<string, unknown>) {
  const session = await vaultApp(email);
  // Make sure the Google identity is verified before touching Firestore (rules require it).
  await ensureGoogleVerified(session).catch((error) => {
    if (error instanceof ApiError && error.code === "email_unverified") return;
    throw error;
  });
  if (!(await allowed(session).catch((error) => { throw wrapFirestoreError(error, "google_step_allowlist"); }))) throw new ApiError(403, "invite_required");
  const existing = await withTimeout(getDoc(doc(session.db, "users", session.email)), 12000, "google_step_profile").catch((error) => { throw wrapFirestoreError(error, "google_step_profile"); });
  if (existing.exists()) throw new ApiError(409, "email_in_use");
  const authVerifier = String(profile.authVerifier || "");
  if (authVerifier.length < 16) throw new ApiError(400, "invalid_input");
  const office = await officeAuthorized(session).catch(() => isOfficeAdmin(session.email));
  const next = {
    email: session.email,
    publicKey: String(profile.publicKey || ""),
    encPriv: profile.encPriv,
    recPriv: profile.recPriv,
    kdfSalt: await kdfSaltFor(session.email),
    displayLabel: String(profile.displayLabel || session.email.split("@")[0]).slice(0, 40),
    avatarColor: String(profile.avatarColor || "emerald").slice(0, 24),
    alternateEmail: "",
    role: isAllowlistAdmin(session.email) ? "admin" : "member",
    accountKind: office ? "office" : "personal",
    disabled: false,
    plan: "pro",
    recoveryVerifierHash: String(profile.recoveryVerifierHash || ""),
    ...(typeof profile.secretKeyVersion === "number" ? { secretKeyVersion: profile.secretKeyVersion } : {}),
    updatedAt: new Date().toISOString(),
  };
  // v1.2.6: write the vault profile BEFORE linking the password provider, while the Google sign-in is
  // still the fresh, verified identity.
  try {
    await withTimeout(setDoc(doc(session.db, "users", session.email), next), 12000, "google_step_profile");
  } catch (error) {
    if (!isFirestoreDenied(error)) throw wrapFirestoreError(error, "google_step_profile");
    await ensureGoogleVerified(session);
    try {
      await withTimeout(setDoc(doc(session.db, "users", session.email), next), 12000, "google_step_profile");
    } catch (retryError) {
      throw wrapFirestoreError(retryError, "google_step_profile");
    }
  }
  try {
    await withTimeout(setDoc(doc(session.db, "publicKeys", session.email), { email: session.email, publicKey: next.publicKey }), 12000, "google_step_profile");
  } catch (error) {
    if (isFirestoreDenied(error)) {
      await ensureGoogleVerified(session).catch(() => undefined);
      await withTimeout(setDoc(doc(session.db, "publicKeys", session.email), { email: session.email, publicKey: next.publicKey }), 12000, "google_step_profile").catch((retryError) => { throw wrapFirestoreError(retryError, "google_step_profile"); });
    } else {
      throw wrapFirestoreError(error, "google_step_profile");
    }
  }
  await linkPasswordProviderBestEffort(session, authVerifier);
  // Linking the password provider can clear emailVerified; restore the Google identity so the
  // following reads (items, office vault, blobs) are not denied.
  await ensureGoogleVerified(session).catch((error) => {
    console.warn("[169] google verification refresh after link:", firebaseCode(error, "unknown"));
  });
  return { token: session.email, user: presentUser(session.email, next) };
}

async function resetAuth() {
  const name = "vault:reset";
  const app = getApps().find((row) => row.name === name) ?? initializeApp(VAULT_FIREBASE, name);
  const auth = authFor(app);
  await persistAuth(auth);
  return auth;
}

function randomAuthSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return b64(bytes);
}

async function requireVerified(session: Session) {
  await withTimeout(session.user.reload(), 12000, "google_step_credential").catch(() => undefined);
  const current = session.auth.currentUser;
  // v1.2.6: a linked Google identity counts as a verified e-mail (see firestore.rules verifiedEmail()).
  const googleLinked = Boolean(current?.providerData?.some((row) => row.providerId === "google.com"));
  if (!current?.emailVerified && !googleLinked) throw new ApiError(403, "email_unverified");
}

export async function readEmailRecovery(email: string) {
  const session = await vaultApp(email);
  await requireVerified(session);
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email, "private", "recovery")), 12000, "google_step_profile");
  if (!snap.exists()) return null;
  const data = snap.data() as Record<string, unknown>;
  const box = data.encPrivForEmailRecovery as Box | undefined;
  const recoveryKeyB64 = String(data.recoveryKeyB64 || "");
  if (!box?.iv || !box?.ct || recoveryKeyB64.length < 40) return null;
  return { encPrivForEmailRecovery: box, recoveryKeyB64 };
}

export async function writeEmailRecovery(email: string, payload: { encPrivForEmailRecovery: Box; recoveryKeyB64: string }) {
  const session = await vaultApp(email);
  await requireVerified(session);
  if (payload.recoveryKeyB64.length < 40 || payload.recoveryKeyB64.length > 64) throw new ApiError(400, "invalid_input");
  const at = new Date().toISOString();
  const batch = writeBatch(session.db);
  batch.set(doc(session.db, "users", session.email, "private", "recovery"), {
    encPrivForEmailRecovery: payload.encPrivForEmailRecovery,
    recoveryKeyB64: payload.recoveryKeyB64,
    updatedAt: at,
  });
  batch.set(doc(session.db, "users", session.email, "private", "recoveryMeta"), { on: true, updatedAt: at });
  await withTimeout(batch.commit(), 12000, "google_step_profile");
}

export async function deleteEmailRecovery(email: string) {
  const session = await vaultApp(email);
  await requireVerified(session);
  const batch = writeBatch(session.db);
  batch.delete(doc(session.db, "users", session.email, "private", "recovery"));
  batch.set(doc(session.db, "users", session.email, "private", "recoveryMeta"), { on: false, updatedAt: new Date().toISOString() });
  await withTimeout(batch.commit(), 12000, "google_step_profile").catch(() => undefined);
}

/** v1.2.55: whether e-mail reset is on, without reading the key (the key itself is readable only in a reset window).
 *  null = not known yet (accounts from before 1.2.55 until their next unlock writes the flag). */
export async function readEmailRecoveryOn(email: string): Promise<boolean | null> {
  const session = await vaultApp(email);
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email, "private", "recoveryMeta")), 12000, "google_step_profile");
  if (!snap.exists()) return null;
  return (snap.data() as { on?: unknown }).on === true;
}

/** v1.2.55: an e-mail reset waits 1 hour (enforced by the rules) and must be finished within 24 hours after that. */
export const RESET_WAIT_MS = 60 * 60 * 1000;
export const RESET_OPEN_MS = 25 * 60 * 60 * 1000;
export type ResetRequest = { atMs: number; device: string; deviceId: string };

function resetRequestFrom(data: Record<string, unknown> | undefined): ResetRequest | null {
  const ts = data?.atTs as Timestamp | undefined;
  if (!ts || typeof ts.toMillis !== "function") return null;
  return { atMs: ts.toMillis(), device: String(data?.device || ""), deviceId: String(data?.deviceId || "") };
}

export async function readResetRequest(email: string): Promise<ResetRequest | null> {
  const session = await vaultApp(email);
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email, "private", "resetRequest")), 12000, "google_step_profile");
  return snap.exists() ? resetRequestFrom(snap.data() as Record<string, unknown>) : null;
}

export async function createResetRequest(email: string, device: string, deviceIdValue: string): Promise<ResetRequest> {
  const session = await vaultApp(email);
  await requireVerified(session);
  const ref = doc(session.db, "users", session.email, "private", "resetRequest");
  await withTimeout(setDoc(ref, { atTs: serverTimestamp(), device: device.slice(0, 80), deviceId: deviceIdValue.slice(0, 64) }), 12000, "google_step_profile");
  const snap = await withTimeout(getDoc(ref), 12000, "google_step_profile");
  return resetRequestFrom(snap.data() as Record<string, unknown>) || { atMs: Date.now(), device, deviceId: deviceIdValue };
}

export async function cancelResetRequest(email: string) {
  const session = await vaultApp(email);
  await withTimeout(deleteDoc(doc(session.db, "users", session.email, "private", "resetRequest")), 12000, "google_step_profile");
}

/** Live: a pending reset request of the account (every device shows «İptal et»). */
export async function watchResetRequest(token: string, onChange: (row: ResetRequest | null) => void): Promise<() => void> {
  const session = await sessionFromToken(token);
  return onSnapshot(doc(session.db, "users", session.email, "private", "resetRequest"), (snap) => {
    onChange(snap.exists() ? resetRequestFrom(snap.data() as Record<string, unknown>) : null);
  }, () => undefined);
}

/** v1.2.55: a new recovery code — the old one stops working at once. */
export async function saveRecoveryCode(email: string, recPriv: Box, recoveryVerifier: string) {
  const session = await vaultApp(email);
  if (recoveryVerifier.length < 16) throw new ApiError(400, "invalid_input");
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email)), 12000, "google_step_profile");
  if (!snap.exists()) throw new ApiError(404, "not_found");
  const next = { ...snap.data(), recPriv, recoveryVerifierHash: await sha256Hex(recoveryVerifier), updatedAt: new Date().toISOString() };
  await withTimeout(setDoc(doc(session.db, "users", session.email), next), 12000, "google_step_profile");
  await audit(session, "recovery_renewed", "account");
}

/** «Geri al»: the profile's key wrapping from before the last e-mail reset (kept 24 h). */
export async function readPrevMaster(email: string): Promise<{ encPriv: Box; kdfSalt: string; atMs: number } | null> {
  const session = await vaultApp(email);
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email, "private", "prevMaster")), 12000, "google_step_profile");
  if (!snap.exists()) return null;
  const data = snap.data() as Record<string, unknown>;
  const ts = data.atTs as Timestamp | undefined;
  const box = data.encPriv as Box | undefined;
  if (!ts?.toMillis || !box?.iv || !box?.ct || typeof data.kdfSalt !== "string") return null;
  if (Date.now() - ts.toMillis() > 24 * 60 * 60 * 1000) return null;
  return { encPriv: box, kdfSalt: data.kdfSalt, atMs: ts.toMillis() };
}

/** Puts the old master password back (after the client proved it unwraps prevMaster). */
export async function undoEmailMasterReset(email: string, oldAuth: string, prev: { encPriv: Box; kdfSalt: string }) {
  const session = await vaultApp(email);
  await requireVerified(session);
  if (oldAuth.length < 16) throw new ApiError(400, "invalid_input");
  const hasPassword = session.user.providerData.some((provider) => provider.providerId === "password");
  if (hasPassword) await withTimeout(updatePassword(session.user, oldAuth), 12000, "google_step_credential");
  else await withTimeout(linkWithCredential(session.user, EmailAuthProvider.credential(session.email, oldAuth)), 12000, "google_step_credential");
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email)), 12000, "google_step_profile");
  if (!snap.exists()) throw new ApiError(404, "not_found");
  const next = { ...snap.data(), kdfSalt: prev.kdfSalt, encPriv: prev.encPriv, updatedAt: new Date().toISOString() };
  await withTimeout(setDoc(doc(session.db, "users", session.email), next), 12000, "google_step_profile");
  await deleteDoc(doc(session.db, "users", session.email, "private", "resetRequest")).catch(() => undefined);
  await audit(session, "password_change", "account");
  return { token: session.email, user: presentUser(session.email, next as Record<string, unknown>) };
}

export async function upgradeUserSecretKey(email: string, nextAuth: string, nextEncPriv: Box, secretKeyVersion = 2) {
  const session = await vaultApp(email);
  if (nextAuth.length < 16) throw new ApiError(400, "invalid_input");
  const hasPassword = session.user.providerData.some((provider) => provider.providerId === "password");
  if (hasPassword) await withTimeout(updatePassword(session.user, nextAuth), 12000, "google_step_credential").catch(() => undefined);
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email)), 12000, "google_step_profile");
  if (!snap.exists()) throw new ApiError(404, "not_found");
  const next = {
    ...snap.data(),
    encPriv: nextEncPriv,
    secretKeyVersion,
    updatedAt: new Date().toISOString(),
  };
  await withTimeout(setDoc(doc(session.db, "users", session.email), next), 12000, "google_step_profile");
  await audit(session, "secret_key_upgrade", "account");
  return { token: session.email, user: presentUser(session.email, next as Record<string, unknown>) };
}

export async function sendVaultPasswordReset(email: string, lang: "tr" | "en" = "tr") {
  const normalized = normalizeEmail(email);
  if (!normalized.includes("@")) throw new ApiError(400, "invalid_input");
  const auth = await resetAuth();
  auth.languageCode = lang; // v1.2.52: the reset e-mail used to arrive in English
  try {
    await withTimeout(
      sendPasswordResetEmail(auth, normalized, {
        url: `${VAULT_HOST}/?emailReset=1&email=${encodeURIComponent(normalized)}`,
        handleCodeInApp: true,
      }),
      12000,
      "reset_send_failed",
    );
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError(400, firebaseCode(error, "reset_send_failed"));
  }
}

// v1.2.30: Firebase (Spark) does not let us point the reset e-mail at the app, so its link ends on Firebase's own page,
// which only sets a new sign-in password. Signing in with that password proves the e-mail is the user's; the vault
// reset then goes on exactly like the Google-verified path (applyEmailMasterReset replaces it with the new master key).
export async function openVaultResetWithLinkPassword(email: string, linkPassword: string) {
  const normalized = normalizeEmail(email);
  if (!normalized.includes("@") || linkPassword.length < 6) throw new ApiError(400, "invalid_input");
  await openSession(normalized, linkPassword);
  return normalized;
}

export async function acceptVaultResetCode(oobCode: string) {
  const auth = await resetAuth();
  let email = "";
  try {
    email = normalizeEmail(await withTimeout(verifyPasswordResetCode(auth, oobCode), 12000, "reset_code_invalid"));
    const temporary = randomAuthSecret();
    await withTimeout(confirmPasswordReset(auth, oobCode, temporary), 12000, "reset_code_invalid");
    await openSession(email, temporary);
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError(401, firebaseCode(error, "reset_code_invalid"));
  } finally {
    await signOut(auth).catch(() => undefined);
  }
  if (!email) throw new ApiError(401, "reset_code_invalid");
  return email;
}

/** v1.2.67: does the sign-in accept this (derived) password? The typed master password itself never leaves the device. */
export async function vaultLoginAccepts(email: string, authVerifier: string): Promise<boolean> {
  if (authVerifier.length < 16) return false;
  try {
    await openSession(email, authVerifier);
    return true;
  } catch (error) {
    if (isProviderMismatchCode(firebaseCode(error, ""))) return false;
    throw error;
  }
}

/**
 * v1.2.67: the vault has two locks: the sign-in password and the key wrapping in the profile. The page behind the reset
 * mail changes only the first one. The new master password now takes the place of that temporary password at once, while
 * the e-mail check is fresh: Firebase refuses the change a few minutes later, so doing it after the 1-hour wait always failed.
 */
export async function setResetLoginPassword(email: string, nextAuth: string) {
  if (nextAuth.length < 16) throw new ApiError(400, "invalid_input");
  if (await vaultLoginAccepts(email, nextAuth)) return;
  const session = await vaultApp(email);
  await requireVerified(session);
  const hasPassword = session.user.providerData.some((provider) => provider.providerId === "password");
  try {
    if (hasPassword) await withTimeout(updatePassword(session.user, nextAuth), 12000, "google_step_credential");
    else await withTimeout(linkWithCredential(session.user, EmailAuthProvider.credential(session.email, nextAuth)), 12000, "google_step_credential");
  } catch (error) {
    const code = firebaseCode(error, "generic");
    throw new ApiError(401, code === "auth/requires-recent-login" ? "reset_verify_again" : code);
  }
}

/**
 * v1.2.67: the master password has just opened the vault, but the sign-in may still have another password (a reset mail
 * was opened and the reset never finished). Put them back together, or this password is refused on the next device.
 * Only right after a sign-in (Firebase allows it only then) and never while a reset with a new password is waiting.
 */
export async function syncVaultLogin(email: string, authVerifier: string) {
  const session = await vaultApp(email);
  if (!(Date.now() - Date.parse(session.user.metadata.lastSignInTime || "") < 4 * 60_000)) return;
  if (!session.user.providerData.some((provider) => provider.providerId === "password")) return;
  const pending = await readResetRequest(email);
  if (pending && Date.now() < pending.atMs + RESET_OPEN_MS) return;
  if (await vaultLoginAccepts(email, authVerifier)) return;
  await withTimeout(updatePassword((await vaultApp(email)).user, authVerifier), 12000, "google_step_credential");
}

export async function applyEmailMasterReset(email: string, nextAuth: string, nextEncPriv: Box) {
  await setResetLoginPassword(email, nextAuth);
  const session = await vaultApp(email);
  await requireVerified(session);
  const snap = await withTimeout(getDoc(doc(session.db, "users", session.email)), 12000, "google_step_profile");
  if (!snap.exists()) throw new ApiError(404, "not_found");
  // v1.2.55: keep the wrapping from before the reset for 24 h, so the owner can put the old master password back.
  const before = snap.data() as Record<string, unknown>;
  if (before.encPriv && typeof before.kdfSalt === "string") {
    await withTimeout(setDoc(doc(session.db, "users", session.email, "private", "prevMaster"), { encPriv: before.encPriv, kdfSalt: before.kdfSalt, atTs: serverTimestamp() }), 12000, "google_step_profile").catch(() => undefined);
  }
  const next = {
    ...snap.data(),
    kdfSalt: await kdfSaltFor(session.email),
    encPriv: nextEncPriv,
    updatedAt: new Date().toISOString(),
  };
  await withTimeout(setDoc(doc(session.db, "users", session.email), next), 12000, "google_step_profile");
  await audit(session, "password_change", "account");
  return { token: session.email, user: presentUser(session.email, next as Record<string, unknown>) };
}

export async function savePinnedSnapshot(
  email: string,
  record: { id: string; label: string; itemCount: number; createdAt: string; iv: string; ct: string },
) {
  const session = await vaultApp(email);
  await withTimeout(
    setDoc(doc(session.db, "users", session.email, "snapshots", record.id), {
      iv: record.iv,
      ct: record.ct,
      label: record.label,
      itemCount: record.itemCount,
      createdAt: record.createdAt,
    }),
    12000,
    "snapshot_save_failed",
  );
}

export async function listPinnedSnapshots(email: string): Promise<
  { id: string; email: string; label: string; itemCount: number; createdAt: string; iv: string; ct: string }[]
> {
  const session = await vaultApp(email);
  const snap = await withTimeout(
    getDocs(collection(session.db, "users", session.email, "snapshots")),
    12000,
    "snapshot_list_failed",
  );
  return snap.docs
    .map((row) => {
      const data = row.data() as Record<string, unknown>;
      return {
        id: row.id,
        email: session.email,
        label: String(data.label || ""),
        itemCount: Number(data.itemCount || 0),
        createdAt: String(data.createdAt || ""),
        iv: String(data.iv || ""),
        ct: String(data.ct || ""),
      };
    })
    .filter((row) => row.iv && row.ct)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createShareDocument(
  email: string,
  shareId: string,
  payload: { ciphertext: string; iv: string; expiresAt: string; maxViews: number; createdAt: string },
) {
  const session = await vaultApp(email);
  await withTimeout(
    setDoc(doc(session.db, "shares", shareId), {
      ciphertext: payload.ciphertext,
      iv: payload.iv,
      expiresAt: payload.expiresAt,
      expiresAtTs: Timestamp.fromMillis(Date.parse(payload.expiresAt)),
      maxViews: payload.maxViews,
      views: 0,
      createdBy: session.email,
      createdAt: payload.createdAt,
    }),
    12000,
    "share_create_failed",
  );
}

function publicShareDb(): Firestore {
  const name = "vault:public-share";
  const app = getApps().find((row) => row.name === name) ?? initializeApp(VAULT_FIREBASE, name);
  return firestoreFor(app);
}

export async function fetchAndConsumeShareDocument(shareId: string): Promise<
  | { ok: true; iv: string; ciphertext: string; expiresAt: string; remainingViews: number; oneTime: boolean }
  | { ok: false; reason: "not_found" | "expired" | "consumed" | "error" }
> {
  try {
    const db = publicShareDb();
    const ref = doc(db, "shares", shareId);
    const snap = await withTimeout(getDoc(ref), 12000, "share_read_failed");
    if (!snap.exists()) return { ok: false, reason: "not_found" };
    const data = snap.data() as Record<string, unknown>;
    const expiresAt = String(data.expiresAt || "");
    const views = Number(data.views || 0);
    const maxViews = Number(data.maxViews || 1);
    const iv = String(data.iv || "");
    const ciphertext = String(data.ciphertext || "");
    const expMs = Date.parse(expiresAt);
    if (!Number.isFinite(expMs) || expMs <= Date.now()) {
      return { ok: false, reason: "expired" };
    }
    if (views >= maxViews) {
      return { ok: false, reason: "consumed" };
    }
    const nextViews = views + 1;
    if (nextViews >= maxViews) {
      await deleteDoc(ref).catch(() => undefined);
    } else {
      await updateDoc(ref, { views: nextViews }).catch(() => undefined);
    }
    return {
      ok: true,
      iv,
      ciphertext,
      expiresAt,
      remainingViews: Math.max(0, maxViews - nextViews),
      oneTime: maxViews === 1,
    };
  } catch {
    return { ok: false, reason: "error" };
  }
}




export async function getCurrentFirebaseUid(email: string): Promise<string | null> {
  try {
    const session = await vaultApp(email);
    await requireVerified(session);
    return session.user.uid || null;
  } catch {
    return null;
  }
}

export async function writeVaultUserV2(
  uid: string,
  docData: import("@/client/cryptoV2").VaultUserV2Doc
): Promise<void> {
  const session = await vaultApp(docData.email);
  await requireVerified(session);
  const raw = docData as unknown as Record<string, unknown>;
  if ("secretKey" in raw || "vaultKey" in raw || "vaultKeyRaw" in raw) {
    throw new Error("forbidden_secret_field_in_firestore_doc");
  }
  await setDoc(doc(session.db, "vaultUsers", uid), docData);
}

export async function readVaultUserV2(
  uid: string,
  email: string
): Promise<import("@/client/cryptoV2").VaultUserV2Doc | null> {
  const session = await vaultApp(email);
  await requireVerified(session);
  const snap = await getDoc(doc(session.db, "vaultUsers", uid));
  if (!snap.exists()) return null;
  return snap.data() as import("@/client/cryptoV2").VaultUserV2Doc;
}

export async function setEmailRecoveryPreferenceV2(
  uid: string,
  email: string,
  enabled: boolean,
  privateKey?: CryptoKey
): Promise<void> {
  const normalized = normalizeEmail(email);
  const session = await vaultApp(normalized);
  await requireVerified(session);
  if (!enabled) {
    await deleteEmailRecovery(normalized);
  } else if (privateKey) {
    const { randomB64, wrapPrivate } = await import("@/client/crypto");
    const recoveryKeyB64 = randomB64(32);
    const encPrivForEmailRecovery = await wrapPrivate(privateKey, recoveryKeyB64);
    await writeEmailRecovery(normalized, { encPrivForEmailRecovery, recoveryKeyB64 });
  }
  const existing = await readVaultUserV2(uid, normalized);
  if (existing) {
    await setDoc(doc(session.db, "vaultUsers", uid), {
      ...existing,
      emailRecoveryEnabled: enabled,
      updatedAt: new Date().toISOString(),
    });
  }
}

export type BulkDeleteTarget = string | { id: string; teamId?: string | null };

export type BulkUpsertItemInput = {
  id?: string;
  iv: string;
  ct: string;
  wraps: Record<string, string>;
  expiresOn?: string | null;
  acl?: Array<{ email: string; permission: "view" | "edit"; source?: string }>;
  v?: number;
};

export async function bulkDeleteItems(
  email: string,
  ids: readonly BulkDeleteTarget[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const total = ids.length;
  if (!total) {
    onProgress?.(0, 0);
    return 0;
  }
  const session = await vaultApp(email);
  const user = await readUser(session);
  const chunks = chunkArray(ids, FIRESTORE_BATCH_SIZE);
  let done = 0;
  for (const chunk of chunks) {
    const batch = writeBatch(session.db);
    for (const entry of chunk) {
      const id = typeof entry === "string" ? entry : entry.id;
      if (!id) continue;
      const inOffice = typeof entry === "string" ? user.accountKind === "office" : entry.teamId === "office-vault";
      const ref = inOffice ? doc(session.db, "officeVault", id) : doc(session.db, "users", session.email, "items", id);
      batch.delete(ref);
    }
    await withTimeout(batch.commit(), 30000, "unavailable");
    done += chunk.length;
    onProgress?.(done, total);
  }
  return done;
}

export async function bulkUpsertItems(
  email: string,
  encryptedItems: readonly BulkUpsertItemInput[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ ids: string[] }> {
  const total = encryptedItems.length;
  if (!total) {
    onProgress?.(0, 0);
    return { ids: [] };
  }
  const session = await vaultApp(email);
  const user = await readUser(session);
  const office = user.accountKind === "office" || (await officeAuthorized(session));
  const chunks = chunkArray(encryptedItems, FIRESTORE_BATCH_SIZE);
  const ids: string[] = [];
  let done = 0;
  for (const chunk of chunks) {
    const batch = writeBatch(session.db);
    for (const item of chunk) {
      const id = item.id || crypto.randomUUID();
      const payload = itemPayload(session.email, item as Record<string, unknown>);
      if (office) {
        batch.set(doc(session.db, "officeVault", id), {
          ...payload,
          readers: Object.keys((payload.wraps as Record<string, string>) || {}),
        });
      } else {
        batch.set(doc(session.db, "users", session.email, "items", id), payload);
      }
      ids.push(id);
    }
    await withTimeout(batch.commit(), 30000, "unavailable");
    done += chunk.length;
    onProgress?.(done, total);
  }
  await audit(session, "item_create", "vault");
  return { ids };
}

export type BulkPatchInput = { id: string; iv: string; ct: string; wraps: Record<string, string>; baseRevision: number };
const PATCH_CHUNK = 200;
const PATCH_BYTES = 4_000_000; // a Firestore commit may hold 10 MB; notes can carry pictures

/** Splits by count and by size, order kept. */
export function patchChunks<T extends { ct: string }>(rows: readonly T[], maxRows = PATCH_CHUNK, maxBytes = PATCH_BYTES): T[][] {
  const out: T[][] = [];
  let bytes = 0;
  for (const row of rows) {
    const size = row.ct.length + 2000;
    if (!out.length || out[out.length - 1].length >= maxRows || bytes + size > maxBytes) { out.push([]); bytes = 0; }
    out[out.length - 1].push(row);
    bytes += size;
  }
  return out;
}

/**
 * v1.2.58: new contents for many PERSONAL records at once (auto-categorize, renames). One at a time took several server
 * round trips per record (736 records: more than 10 minutes on a phone). Each group is read again right before it is
 * written: a record that changed or disappeared meanwhile is skipped, exactly like the single save.
 */
export async function bulkPatchItems(email: string, rows: readonly BulkPatchInput[], onProgress?: (done: number, total: number) => void): Promise<number> {
  if (!rows.length) return 0;
  const session = await vaultApp(email);
  await readUser(session);
  const items = collection(session.db, "users", session.email, "items");
  let seen = 0;
  let saved = 0;
  for (const chunk of patchChunks(rows)) {
    const current = new Map<string, RemoteItem>();
    const snaps = await withTimeout(Promise.all(chunkArray(chunk, 30).map((part) => getDocs(query(items, where(documentId(), "in", part.map((row) => row.id)))))), 30000, "unavailable");
    for (const snap of snaps) for (const row of snap.docs) current.set(row.id, itemFrom(row.id, row.data() as Record<string, unknown>));
    const writes = chunk.flatMap((row) => {
      const previous = current.get(row.id);
      return previous && previous.revision === row.baseRevision ? [{ id: row.id, payload: itemPayload(session.email, { iv: row.iv, ct: row.ct, wraps: row.wraps }, previous) }] : [];
    });
    if (writes.length) {
      const batch = writeBatch(session.db);
      for (const row of writes) batch.set(doc(items, row.id), row.payload);
      try {
        await withTimeout(batch.commit(), 30000, "unavailable");
        saved += writes.length;
      } catch (error) {
        // One refused record must not hold back the others; no connection stops here (the rest stays as it was).
        if (!["permission-denied", "invalid-argument"].includes(String((error as { code?: string })?.code || ""))) throw error;
        for (const part of chunkArray(writes, 10)) {
          const done = await Promise.all(part.map((row) => setDoc(doc(items, row.id), row.payload).then(() => 1, () => 0)));
          saved += done.reduce((a: number, b) => a + b, 0);
        }
      }
    }
    seen += chunk.length;
    onProgress?.(seen, rows.length);
  }
  return saved;
}
