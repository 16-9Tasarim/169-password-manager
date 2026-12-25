import { isPhoneApp } from "@/native/googleSignIn";
import { phoneEkipGoogleIdToken } from "@/native/ekipGoogle";
import { authFor } from "@/native/phoneAuth";
import { deleteApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
} from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { emptyEntry, normalizeEntry, type Category, type EntryData, type OpenItem } from "@/client/types";
import { EKIP_ADMIN_EMAIL, EKIP_FIREBASE, isEkipOfficeEmail } from "@/ekip/config";
import { addCat, catsOf, catsPayload, deleteCat, normalizeCats, renameCat, setRecordCats, type CatState } from "@/ekip/vaultCats";
import { decryptEntry, encryptEntry, pwOk, sealEntry, setupKeys, unlockWithPkcs8, unwrapEntryKey, wrapFor, type EntryData as EkipEntry, type Sealed } from "@/ekip/vaultCrypto";
import { accessDiff, canChangeAccess, missingWraps, vaultDeleteAllowed, type VaultDoc } from "@/ekip/vaultLogic";
import { isStaleEdit, tsIso } from "@/ekip/conflict";
export { isStaleEdit, tsIso } from "@/ekip/conflict";
import { decodeSharePick, defaultOfficeAllowed, OFFICE_SHARE_PICKS, officeAllowed, sameSet } from "@/ekip/officeShare";

export type EkipSession = {
  email: string;
  isAdmin: boolean;
  privateKey: CryptoKey;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  cats: CatState;
  pubs: Record<string, string>;
  stop: Unsubscribe[];
};

const sessions = new Map<string, EkipSession>();

function appName(email: string) {
  return `ekip:${email.toLowerCase()}`;
}

export function ekipApp(email: string) {
  const name = appName(email);
  const existing = getApps().find((app) => app.name === name);
  return existing ?? initializeApp(EKIP_FIREBASE, name);
}

export type EkipGoogleTokens = { idToken: string; accessToken?: string };

function desktopEkipBridge() {
  if (typeof window === "undefined") return null;
  return (window as unknown as { desktopBridge?: { startEkipGoogleSignIn?: () => Promise<EkipGoogleTokens> } }).desktopBridge ?? null;
}

export function isDesktopShell() {
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as { desktopBridge?: unknown }).desktopBridge);
}

/** Sign the named Ekip app in with Google OAuth tokens obtained for the Ekip project. */
export async function signInEkipWithGoogleTokens(tokens: EkipGoogleTokens) {
  const credential = GoogleAuthProvider.credential(tokens.idToken || null, tokens.accessToken || null);
  const temp = initializeApp(EKIP_FIREBASE, `ekip-google-${crypto.randomUUID()}`);
  const tempAuth = authFor(temp);
  try {
    const cred = await signInWithCredential(tempAuth, credential);
    const email = (cred.user.email || "").toLowerCase();
    if (!email) throw new Error("ekip_email");
    const named = ekipApp(email);
    const namedAuth = authFor(named);
    await signInWithCredential(namedAuth, credential);
    return { email, auth: namedAuth, db: firestoreFor(named), app: named };
  } finally {
    await signOut(tempAuth).catch(() => undefined);
    await deleteApp(temp).catch(() => undefined);
  }
}

export async function signInEkip(opts: { email?: string; password?: string; google?: boolean }) {
  if (opts.google) {
    // Phone apps: the phone's browser on http://localhost (authorized on the Ekip project), like the desktop app.
    if (isPhoneApp()) return signInEkipWithGoogleTokens({ idToken: await phoneEkipGoogleIdToken(opts.email) });
    const bridge = desktopEkipBridge();
    if (bridge?.startEkipGoogleSignIn) {
      // Desktop: system-browser flow on http://localhost (authorized on the Ekip project).
      const tokens = await bridge.startEkipGoogleSignIn();
      if (!tokens || (!tokens.idToken && !tokens.accessToken)) throw new Error("google_failed");
      return signInEkipWithGoogleTokens(tokens);
    }
    if (isDesktopShell()) throw new Error("ekip_google_update");
    if (typeof window !== "undefined" && /(^|\.)your-firebase-project\.(web\.app|firebaseapp\.com)$/.test(window.location.hostname)) {
      // your-firebase-project domains are not authorized on the Ekip Merkezi Firebase project.
      throw new Error("ekip_google_web");
    }
    const temp = initializeApp(EKIP_FIREBASE, `ekip-google-${crypto.randomUUID()}`);
    const tempAuth = authFor(temp);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const cred = await signInWithPopup(tempAuth, provider, browserPopupRedirectResolver);
    const email = (cred.user.email || "").toLowerCase();
    if (!email) throw new Error("ekip_email");
    const named = ekipApp(email);
    const namedAuth = authFor(named);
    const googleCred = GoogleAuthProvider.credentialFromResult(cred);
    if (!googleCred) throw new Error("ekip_auth");
    await signInWithCredential(namedAuth, googleCred);
    await signOut(tempAuth).catch(() => undefined);
    await deleteApp(temp).catch(() => undefined);
    return { email, auth: namedAuth, db: firestoreFor(named), app: named };
  }
  const email = String(opts.email || "").trim().toLowerCase();
  const app = ekipApp(email);
  const auth = authFor(app);
  const cred = await signInWithEmailAndPassword(auth, email, String(opts.password || ""));
  const signed = (cred.user.email || email).toLowerCase();
  return { email: signed, auth, db: firestoreFor(app), app };
}

function firestoreFor(app: FirebaseApp) {
  try {
    return initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    return getFirestore(app);
  }
}

export async function loadEkipPrivate(db: Firestore, email: string) {
  const snap = await getDoc(doc(db, "userKeys", email, "private", "key"));
  if (!snap.exists()) return null;
  const data = snap.data() as { encPriv?: Sealed; recPriv?: Sealed };
  if (!data.encPriv) return null;
  return data.encPriv;
}

/** v1.2.9: does this Ekip account already have a vault key (set up in Ekip Merkezi or 169 PM)? */
export async function ekipVaultExists(db: Firestore, email: string) {
  return !!(await loadEkipPrivate(db, email));
}

/**
 * v1.2.9: set up an Ekip Merkezi vault from 169 PM (same scheme as Ekip `Vault.tsx` Setup):
 * RSA-OAEP 3072 key pair; private key sealed with the vault password (encPriv) and a one-time recovery code (recPriv).
 * Only the sealed private key + public key are written; the server never sees the password or the plain key.
 */
export async function setupEkipVault(email: string, vaultPassword: string, db: Firestore, app: FirebaseApp, auth: Auth) {
  if (!pwOk(vaultPassword)) throw new Error("ekip_pw_weak");
  if (await loadEkipPrivate(db, email)) throw new Error("ekip_exists");
  const keys = await setupKeys(vaultPassword);
  await setDoc(doc(db, "userKeys", email, "private", "key"), { encPriv: keys.encPriv, recPriv: keys.recPriv, updatedAt: serverTimestamp() });
  await setDoc(doc(db, "userKeys", email), { publicKey: keys.publicKey, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  const session = await unlockEkipVault(email, vaultPassword, db, app, auth);
  return { session, recoveryCode: keys.code };
}

/**
 * v1.2.9: admin only — give the two office accounts access to every existing office record.
 * Adds them to `allowed` and wraps the record key for each office account that already has a public key
 * (the rest are completed automatically by `missingWraps` once they set up their vault). Employees are untouched.
 */
export async function addOfficeToAllRecords(email: string): Promise<{ updated: number; total: number }> {
  const session = sessions.get(email.toLowerCase());
  if (!session) throw new Error("locked");
  if (!session.isAdmin) throw new Error("ekip_admin_only");
  const pubsSnap = await getDocs(collection(session.db, "userKeys"));
  session.pubs = Object.fromEntries(pubsSnap.docs.map((row) => [row.id, String((row.data() as { publicKey?: string }).publicKey || "")]));
  const snap = await getDocs(collection(session.db, "vault"));
  let updated = 0;
  for (const row of snap.docs) {
    const data = row.data() as VaultDoc;
    const allowed = (data.allowed || []).map((x) => x.toLowerCase());
    const add = OFFICE_SHARE_PICKS.filter((em) => !allowed.includes(em));
    if (!add.length) continue;
    const mine = data.wraps?.[session.email];
    if (!mine) continue;
    try {
      const key = await unwrapEntryKey(mine, session.privateKey);
      const wraps = { ...(data.wraps || {}) };
      for (const em of add) if (session.pubs[em]) wraps[em] = await wrapFor(key, session.pubs[em]);
      await updateDoc(doc(session.db, "vault", row.id), { allowed: [...allowed, ...add], wraps, updatedBy: session.email, updatedAt: serverTimestamp() });
      updated += 1;
    } catch {
      /* skip a record this key cannot open */
    }
  }
  return { updated, total: snap.size };
}

export async function unlockEkipVault(email: string, vaultPassword: string, db: Firestore, app: FirebaseApp, auth: Auth) {
  const encPriv = await loadEkipPrivate(db, email);
  if (!encPriv) throw new Error("ekip_setup");
  const opened = await unlockWithPkcs8(encPriv, vaultPassword);
  const session: EkipSession & { pkcs8?: Uint8Array } = {
    email,
    isAdmin: email === EKIP_ADMIN_EMAIL,
    privateKey: opened.key,
    app,
    auth,
    db,
    cats: { cats: [], map: {} },
    pubs: {},
    stop: [],
  };
  sessions.set(email, session);
  // v1.2.5: hand the PKCS#8 copy to the caller (device remember); caller zeroes it.
  session.pkcs8 = opened.pkcs8;
  return session;
}

// v1.2.14: Ekip Merkezi only knows web-style records (name/url/user/pass/note/totp). Other record types
// (Wi-Fi, card, bank, identity, note…) used to be squeezed into that shape and came back as «Web Hesapları»,
// losing e.g. the Wi-Fi password. Now the full 169 PM record rides along in an extra `pm169` key (Ekip Merkezi
// ignores unknown keys), and user/pass still carry the main values so the record is readable in Ekip Merkezi too.
type Pm169Extra = { kind: EntryData["kind"]; template?: string; fields: Record<string, string>; body?: string };
type EkipEntryX = EkipEntry & { pm169?: Pm169Extra };
const EKIP_SKIP_FIELDS = new Set(["ekipCats", "ekipShare"]);

export function ekipToEntry(data: EkipEntryX, cats: string[]): EntryData {
  const x = data.pm169 && typeof data.pm169 === "object" && data.pm169.kind ? data.pm169 : null;
  const entry = emptyEntry(x ? x.kind : "web");
  entry.name = data.name || "";
  entry.url = data.url || "";
  entry.note = data.note || "";
  if (x) {
    if (x.template) entry.template = x.template;
    entry.fields = { ...entry.fields, ...(x.fields || {}) };
    if (x.body) entry.body = x.body;
  }
  if (entry.logins[0]) {
    entry.logins[0].user = data.user || "";
    entry.logins[0].pass = data.pass || "";
    entry.logins[0].totp = data.totp || "";
  }
  entry.fields.ekipCats = cats.join(", ");
  return normalizeEntry(entry);
}
const toEntry = ekipToEntry;

export function ekipFromEntry(data: EntryData): EkipEntryX {
  const login = data.logins[0];
  const wifi = data.template === "wifi" || Boolean(data.fields.ssid);
  const out: EkipEntryX = {
    name: data.name || "",
    url: data.url || "",
    user: login?.user || data.fields.user || (wifi ? data.fields.ssid || "" : "") || data.fields.cardNumber || data.fields.iban || "",
    pass: login?.pass || data.fields.pass || data.fields.password || data.fields.pin || "",
    note: data.note || data.body || "",
    totp: login?.totp || data.fields.totp || "",
  };
  const fields: Record<string, string> = {};
  for (const [k, val] of Object.entries(data.fields || {})) if (!EKIP_SKIP_FIELDS.has(k) && val) fields[k] = String(val);
  // Web records travel without the extra key unless they carry something Ekip Merkezi has no place for
  // (e.g. subscription fee / renewal).
  if (data.kind !== "web" || Object.keys(fields).length) {
    out.pm169 = { kind: data.kind, ...(data.template ? { template: data.template } : {}), fields, ...(data.body ? { body: data.body } : {}) };
  }
  return out;
}
const fromEntry = ekipFromEntry;

export async function readEkipItems(session: EkipSession): Promise<{ items: OpenItem[]; cats: Category[] }> {
  const catSnap = await getDoc(doc(session.db, "vaultCats", session.email));
  session.cats = catSnap.exists() ? normalizeCats(catSnap.data()) : { cats: [], map: {} };
  const pubsSnap = await getDocs(collection(session.db, "userKeys"));
  session.pubs = Object.fromEntries(pubsSnap.docs.map((row) => [row.id, String((row.data() as { publicKey?: string }).publicKey || "")]));
  const vaultQuery = session.isAdmin
    ? collection(session.db, "vault")
    : query(collection(session.db, "vault"), where("allowed", "array-contains", session.email));
  const snap = await getDocs(vaultQuery);
  const items: OpenItem[] = [];
  for (const row of snap.docs) {
    const data = row.data() as VaultDoc;
    const wrapped = data.wraps?.[session.email] || Object.entries(data.wraps || {}).find(([email]) => email.toLowerCase() === session.email)?.[1];
    if (!wrapped) continue;
    try {
      const key = await unwrapEntryKey(wrapped, session.privateKey);
      const plain = await decryptEntry({ iv: data.iv, ct: data.ct }, key);
      const cats = catsOf(session.cats, row.id);
      items.push({
        id: row.id,
        teamId: null,
        iv: data.iv,
        ct: data.ct,
        wraps: data.wraps || {},
        expiresOn: data.expiresOn || null,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy || data.createdBy,
        createdAt: tsIso(data.createdAt),
        updatedAt: tsIso(data.updatedAt),
        deletedAt: null,
        revision: 1,
        acl: (data.allowed || []).map((email) => ({ email, permission: "edit" as const, source: "share" })),
        data: toEntry(plain, cats),
        aesKey: key,
        ownerEmail: data.createdBy,
        via: [session.email],
      });
      const missing = missingWraps({ allowed: data.allowed || [], wraps: data.wraps || {} }, session.pubs);
      if (missing.length) {
        const wraps = { ...(data.wraps || {}) };
        for (const email of missing) wraps[email] = await wrapFor(key, session.pubs[email]);
        await updateDoc(doc(session.db, "vault", row.id), { wraps, updatedBy: session.email, updatedAt: serverTimestamp() }).catch(() => undefined);
      }
    } catch {
      /* wrap is not for this key */
    }
  }
  const cats: Category[] = session.cats.cats.map((name, index) => ({ id: `ekip-cat-${index}`, name, color: "teal" }));
  return { items, cats };
}

export function watchEkip(session: EkipSession, onChange: () => void) {
  session.stop.forEach((stop) => stop());
  session.stop = [];
  const vaultQuery = session.isAdmin
    ? collection(session.db, "vault")
    : query(collection(session.db, "vault"), where("allowed", "array-contains", session.email));
  session.stop.push(onSnapshot(vaultQuery, () => onChange(), () => undefined));
  session.stop.push(onSnapshot(doc(session.db, "vaultCats", session.email), () => onChange(), () => undefined));
  // v1.2.9: a colleague / office account that just set up its vault → re-read so missing wraps are filled automatically.
  session.stop.push(onSnapshot(collection(session.db, "userKeys"), () => onChange(), () => undefined));
}

/** v1.2.32: Ekip Merkezi employee list (readable by the Ekip admin) — used to let employees into 169. */
export async function listEkipEmployees(email: string): Promise<{ email?: string; archived?: boolean; leftDate?: string; workType?: string; vaultAccess?: boolean }[]> {
  const session = sessions.get(email.toLowerCase());
  if (!session) return [];
  const snap = await getDocs(collection(session.db, "employees"));
  return snap.docs.map((row) => {
    const data = row.data() as { email?: string; archived?: boolean; leftDate?: string; workType?: string; vaultAccess?: boolean };
    return { ...data, email: String(data.email || row.id || "").trim().toLowerCase() };
  });
}

export function ekipSession(email: string) {
  return sessions.get(email.toLowerCase()) ?? null;
}

export async function saveEkipItem(email: string, draft: EntryData, existing?: OpenItem | null) {
  const session = sessions.get(email.toLowerCase());
  if (!session) throw new Error("locked");
  const payload = fromEntry(draft);
  const me = session.email;
  const pick = decodeSharePick(draft.fields.ekipShare);
  const pubsFor = (list: string[]) => Object.fromEntries(list.map((item) => [item, session.pubs[item]]));
  if (!existing) {
    // v1.2.7: new office records → admin + writer + the two office mails (or the picker's choice).
    const allowed = pick ? officeAllowed(me, pick) : defaultOfficeAllowed(me);
    const sealed = await sealEntry(payload, pubsFor(allowed));
    const created = await addDoc(collection(session.db, "vault"), {
      allowed,
      wraps: sealed.wraps,
      iv: sealed.iv,
      ct: sealed.ct,
      expiresOn: draft.fields.membership || "",
      createdBy: me,
      createdAt: serverTimestamp(),
      updatedBy: me,
      updatedAt: serverTimestamp(),
    });
    await writeCats(session, created.id, draft.fields.ekipCats);
    return;
  }
  // v1.2.8: optimistic concurrency — never silently overwrite a colleague's newer save.
  const live = await getDoc(doc(session.db, "vault", existing.id));
  if (!live.exists()) throw new Error("ekip_gone");
  if (isStaleEdit(existing.updatedAt, tsIso(live.data().updatedAt))) throw new Error("ekip_conflict");
  const prevAllowed = existing.acl.map((row) => row.email.toLowerCase());
  const canShare = canChangeAccess(session.isAdmin, existing.createdBy, me);
  if (!canShare && !prevAllowed.includes(me)) throw new Error("forbidden");
  const expiresOn = draft.fields.membership || existing.expiresOn || "";
  // Ekip v4.10.x flow: only the admin or the record's creator may change «Görenler».
  const nextAllowed = canShare && pick ? officeAllowed(me, [...pick, ...prevAllowed.filter((em) => !OFFICE_SHARE_PICKS.includes(em) && em !== me)]) : prevAllowed;
  const changed = !sameSet(prevAllowed, nextAllowed);
  const diff = accessDiff(prevAllowed, nextAllowed);
  if (changed && diff.rekey) {
    // Someone was removed → fresh record key so the removed person can no longer open it.
    const sealed = await sealEntry(payload, pubsFor(nextAllowed));
    await updateDoc(doc(session.db, "vault", existing.id), {
      allowed: nextAllowed, wraps: sealed.wraps, iv: sealed.iv, ct: sealed.ct, expiresOn, updatedBy: me, updatedAt: serverTimestamp(),
    });
    await writeCats(session, existing.id, draft.fields.ekipCats);
    return;
  }
  const encrypted = await encryptEntry(payload, existing.aesKey);
  // v4.10.3 parity: write wraps only for the record's allowed list (drop stale / differently-cased keys).
  const prevWraps = existing.wraps || {};
  const byLower = Object.fromEntries(Object.entries(prevWraps).map(([em, w]) => [em.toLowerCase(), w]));
  const wraps: Record<string, string> = {};
  for (const em of nextAllowed) {
    const w = prevWraps[em] || byLower[em];
    if (w) wraps[em] = w;
    else if (session.pubs[em]) wraps[em] = await wrapFor(existing.aesKey, session.pubs[em]);
  }
  await updateDoc(doc(session.db, "vault", existing.id), {
    ...(changed ? { allowed: nextAllowed } : {}),
    wraps,
    iv: encrypted.iv,
    ct: encrypted.ct,
    expiresOn,
    updatedBy: me,
    updatedAt: serverTimestamp(),
  });
  await writeCats(session, existing.id, draft.fields.ekipCats);
}

/** v1.2.7: what the editor's «Kimler görebilir?» box should show for an office record. */
export function ekipShareInfo(email: string, existing?: OpenItem | null) {
  const session = sessions.get(email.toLowerCase());
  if (!session) return null;
  const allowed = existing ? existing.acl.map((row) => row.email.toLowerCase()) : defaultOfficeAllowed(session.email);
  return {
    me: session.email,
    canShare: existing ? canChangeAccess(session.isAdmin, existing.createdBy, session.email) : true,
    picks: OFFICE_SHARE_PICKS.filter((em) => em !== session.email),
    selected: allowed,
    missingKey: OFFICE_SHARE_PICKS.filter((em) => !session.pubs[em]),
  };
}

/** v1.2.8: set an office record's personal categories without touching the encrypted record. */
export async function setEkipItemCats(email: string, itemId: string, names: string[]) {
  const session = sessions.get(email.toLowerCase());
  if (!session) throw new Error("locked");
  await writeCats(session, itemId, names.join(","));
}

/** v1.2.11: apply category edits made in 169 PM (rename / add / delete) to Ekip Merkezi vaultCats. */
export async function syncEkipCats(email: string, ops: { renames: [string, string][]; adds: string[]; deletes: string[] }) {
  const session = sessions.get(email.toLowerCase());
  if (!session) throw new Error("locked");
  let state = session.cats;
  for (const [from, to] of ops.renames) { const r = renameCat(state, from, to); if (r.ok) state = r.state; else throw new Error(r.error || "ekip_cat"); }
  for (const name of ops.adds) { const r = addCat(state, name); if (r.ok) state = r.state; }
  for (const name of ops.deletes) state = deleteCat(state, name);
  session.cats = state;
  await setDoc(doc(session.db, "vaultCats", session.email), { ...catsPayload(state), updatedAt: serverTimestamp() });
}

/** v1.2.11 / v1.2.58: add categories to many office records in ONE vaultCats write (every write makes each open device re-read). */
export async function addEkipCatsToMany(email: string, plan: { name: string; ids: string[] }[]) {
  const session = sessions.get(email.toLowerCase());
  if (!session) throw new Error("locked");
  let state = session.cats;
  for (const { name, ids } of plan) for (const id of ids) {
    const next = setRecordCats(state, id, [...catsOf(state, id), name]);
    if (next.ok) state = next.state;
  }
  session.cats = state;
  await setDoc(doc(session.db, "vaultCats", session.email), { ...catsPayload(state), updatedAt: serverTimestamp() });
}

async function writeCats(session: EkipSession, id: string, raw?: string) {
  if (raw == null) return;
  const names = raw.split(",").map((item) => item.trim()).filter(Boolean);
  const next = setRecordCats(session.cats, id, names);
  if (!next.ok) return;
  session.cats = next.state;
  await setDoc(doc(session.db, "vaultCats", session.email), { ...catsPayload(next.state), updatedAt: serverTimestamp() });
}

export async function deleteEkipItem(email: string, itemId: string) {
  const session = sessions.get(email.toLowerCase());
  if (!session) throw new Error("locked");
  if (!vaultDeleteAllowed(session.isAdmin)) throw new Error("forbidden");
  await deleteDoc(doc(session.db, "vault", itemId));
}

export async function lockEkip(email: string) {
  const session = sessions.get(email.toLowerCase());
  if (!session) return;
  session.stop.forEach((stop) => stop());
  sessions.delete(email.toLowerCase());
  // v1.2.5: locking keeps the Ekip Firebase sign-in on this device so the remembered Ekip key can
  // reopen the vault silently after the next app unlock. Signing out happens only on explicit logout.
}

/** v1.2.5: explicit logout / removal of an Ekip account from this device. */
export async function signOutEkip(email: string) {
  await lockEkip(email);
  const name = appName(email);
  const app = getApps().find((row) => row.name === name);
  if (app) await signOut(authFor(app)).catch(() => undefined);
}

/** v1.2.5: reopen an Ekip vault from the device-remembered PKCS#8 key (no vault password prompt). */
export async function restoreEkipVault(emailRaw: string, pkcs8: Uint8Array) {
  const email = emailRaw.toLowerCase();
  const app = ekipApp(email);
  const auth = authFor(app);
  await auth.authStateReady().catch(() => undefined);
  const user = auth.currentUser;
  if (!user || (user.email || "").toLowerCase() !== email) throw new Error("ekip_auth");
  // Force a token refresh so revoked / expired sessions fail fast instead of half-loading.
  await user.getIdToken();
  const key = await crypto.subtle.importKey("pkcs8", pkcs8 as BufferSource, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["unwrapKey"]);
  const session: EkipSession = {
    email,
    isAdmin: email === EKIP_ADMIN_EMAIL,
    privateKey: key,
    app,
    auth,
    db: firestoreFor(app),
    cats: { cats: [], map: {} },
    pubs: {},
    stop: [],
  };
  sessions.set(email, session);
  return session;
}
