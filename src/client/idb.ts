import { phoneBioRemove } from "@/native/phoneBio";
import { isPlainWebTab } from "@/client/settings";

const DB = "pm169";

type Remember = {
  deviceKey?: CryptoKey;
  /** v1.2.52: the key is in the OS key store of the desktop app, not in this row. */
  sealed?: boolean;
  vaultIv?: string;
  vaultCt?: string;
  tokenIv?: string;
  tokenCt?: string;
  pinSalt?: string;
  pinIv?: string;
  pinCt?: string;
  credentialId?: string;
  bioIv?: string;
  bioCt?: string;
  bioKey?: string;
  /** v1.2.57: plain browser tab: the copy is locked with a key that lives only until the browser closes. */
  webSession?: boolean;
  bioKeyIv?: string;
  bioKeyCt?: string;
};

// v1.2.57: in a plain browser tab (not the desktop app, not the phone app, not a home-screen web app) the remembered vault
// copy and the browser Hello key are locked with a random key kept in a session cookie. The browser drops that cookie when
// it closes, so what stays on disk can no longer be opened: the next visit asks for the master password once.
const WS_COOKIE = "pm169ws";
function readWsCookie() {
  try {
    const hit = document.cookie.split("; ").find((c) => c.startsWith(`${WS_COOKIE}=`));
    return hit ? decodeURIComponent(hit.slice(WS_COOKIE.length + 1)) : "";
  } catch {
    return "";
  }
}
export async function webSessionKey(create: boolean): Promise<CryptoKey | null> {
  if (typeof document === "undefined" || !isPlainWebTab()) return null;
  let raw = readWsCookie();
  if (!raw && create) {
    const made = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
    const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${WS_COOKIE}=${encodeURIComponent(made)}; path=/; SameSite=Strict${secure}`; // no expiry = until the browser closes
    raw = readWsCookie();
    if (raw !== made) return null;
  }
  if (!raw) return null;
  try {
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    if (bytes.length !== 32) return null;
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ["remember", "cache", "meta"]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("idb_blocked"));
  });
}

function reqAs<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(store: string, key: string) {
  const db = await openDb();
  return reqAs<T | undefined>(db.transaction(store).objectStore(store).get(key));
}

export async function idbSet(store: string, key: string, value: unknown) {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDel(store: string, key: string) {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).delete(key);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbKeys(store: string) {
  const db = await openDb();
  return reqAs<IDBValidKey[]>(db.transaction(store).objectStore(store).getAllKeys());
}

export async function wipeAccount(email: string) {
  await Promise.all([idbDel("remember", email), idbDel("cache", email), idbDel("meta", email)]);
  if (typeof window !== "undefined") await window.desktopBridge?.deviceKeyClear?.(email).catch(() => false);
  // v1.2.54: the Windows Hello secret goes too, so signing in again later does not turn Hello back on by itself.
  if (typeof window !== "undefined") await window.desktopBridge?.bioClear?.(email).catch(() => false);
  await phoneBioRemove(email);
  const { clearPhoneAutofill } = await import("@/native/phoneAutofill");
  await clearPhoneAutofill();
}

/** Desktop app: the key kept by the OS (made on first use). null = browser, phone or no OS key store. */
async function osDeviceKey(id: string, create: boolean): Promise<CryptoKey | null> {
  const bridge = typeof window === "undefined" ? undefined : window.desktopBridge;
  if (!bridge?.deviceKeySave || !bridge.deviceKeyRead) return null;
  try {
    let raw = await bridge.deviceKeyRead(id);
    if (!raw) {
      if (!create) return null;
      const made = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
      if (!(await bridge.deviceKeySave(id, made))) return null;
      raw = await bridge.deviceKeyRead(id);
      if (raw !== made) return null;
    }
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

export async function saveDeviceWrap(email: string, vaultRaw: string, token: string) {
  const osKey = await osDeviceKey(email, true);
  const wsKey = osKey ? null : await webSessionKey(true);
  const deviceKey = osKey ?? wsKey ?? (await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
  const vault = await encryptWith(deviceKey, vaultRaw);
  const session = await encryptWith(deviceKey, token);
  const prev = (await idbGet<Remember>("remember", email)) || {};
  await idbSet("remember", email, {
    ...prev,
    deviceKey: osKey || wsKey ? undefined : deviceKey,
    sealed: Boolean(osKey),
    webSession: Boolean(wsKey),
    vaultIv: vault.iv,
    vaultCt: vault.ct,
    tokenIv: session.iv,
    tokenCt: session.ct,
  });
}

export async function unlockDevice(email: string) {
  const row = await idbGet<Remember>("remember", email);
  if (!row?.vaultIv || !row.vaultCt || !row.tokenIv || !row.tokenCt) return null;
  const key = row.sealed ? await osDeviceKey(email, false) : row.webSession ? await webSessionKey(false) : row.deviceKey;
  if (!key) return null;
  const vaultRaw = await decryptWith(key, row.vaultIv, row.vaultCt);
  const token = await decryptWith(key, row.tokenIv, row.tokenCt);
  // A row from before 1.2.52 moves into the OS key store the first time it is opened in the desktop app.
  if (!row.sealed && typeof window !== "undefined" && window.desktopBridge?.deviceKeySave) await saveDeviceWrap(email, vaultRaw, token).catch(() => undefined);
  return { vaultRaw, token, credentialId: row.credentialId || "" };
}

export async function savePinWrap(email: string, pin: string, vaultRaw: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await pinKey(pin, salt);
  const box = await encryptWith(key, vaultRaw);
  const prev = (await idbGet<Remember>("remember", email)) || {};
  await idbSet("remember", email, {
    ...prev,
    pinSalt: btoa(String.fromCharCode(...salt)),
    pinIv: box.iv,
    pinCt: box.ct,
  });
}

export async function unlockPin(email: string, pin: string) {
  const row = await idbGet<Remember>("remember", email);
  if (!row?.pinSalt || !row.pinIv || !row.pinCt) throw new Error("pin_failed");
  const salt = Uint8Array.from(atob(row.pinSalt), (c) => c.charCodeAt(0));
  const key = await pinKey(pin, salt);
  return decryptWith(key, row.pinIv, row.pinCt);
}

export async function hasPin(email: string) {
  const row = await idbGet<Remember>("remember", email);
  return Boolean(row?.pinCt);
}

/** deviceSecret: a key the OS keeps (Windows Hello / DPAPI), not stored here. keepKey: deviceSecret is the browser key read
 *  back from this row (renewal), so it is stored again. */
export async function saveBioWrap(email: string, vaultRaw: string, token: string, deviceSecret?: string, keepKey = false) {
  const raw = deviceSecret || btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const keyBytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  const box = await encryptWith(key, JSON.stringify({ vaultRaw, token }));
  const prev = (await idbGet<Remember>("remember", email)) || {};
  const external = Boolean(deviceSecret) && !keepKey;
  const wsKey = external ? null : await webSessionKey(true);
  const sealedKey = wsKey ? await encryptWith(wsKey, raw) : null;
  await idbSet("remember", email, {
    ...prev, bioIv: box.iv, bioCt: box.ct,
    bioKey: external || sealedKey ? "" : raw,
    bioKeyIv: sealedKey?.iv || "", bioKeyCt: sealedKey?.ct || "",
  });
  return raw;
}

/** The browser Hello key stored for this account ("" when none or when the browser session that locked it ended). */
export async function storedBioKey(email: string): Promise<string> {
  const row = await idbGet<Remember>("remember", email);
  if (row?.bioKeyIv && row.bioKeyCt) {
    const key = await webSessionKey(false);
    if (!key) return "";
    try { return await decryptWith(key, row.bioKeyIv, row.bioKeyCt); } catch { return ""; }
  }
  return row?.bioKey || "";
}

export async function unlockBioWrap(email: string, deviceSecret: string) {
  const row = await idbGet<Remember>("remember", email);
  if (!row?.bioIv || !row.bioCt) return null;
  const secret = deviceSecret || (await storedBioKey(email));
  if (!secret) return null;
  const keyBytes = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  const parsed = JSON.parse(await decryptWith(key, row.bioIv, row.bioCt)) as { vaultRaw: string; token: string };
  return parsed;
}

export async function hasBioWrap(email: string) {
  const row = await idbGet<Remember>("remember", email);
  return Boolean(row?.bioCt);
}

export async function clearBioWrap(email: string) {
  const prev = await idbGet<Remember>("remember", email);
  if (!prev) return;
  const next: Remember = { ...prev };
  delete next.bioIv;
  delete next.bioCt;
  delete next.bioKey;
  delete next.bioKeyIv;
  delete next.bioKeyCt;
  delete next.credentialId;
  await idbSet("remember", email, next);
}

export async function saveCredential(email: string, credentialId: string) {
  const prev = (await idbGet<Remember>("remember", email)) || {};
  await idbSet("remember", email, { ...prev, credentialId });
}

async function pinKey(pin: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: 200_000 },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptWith(key: CryptoKey, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { iv: btoa(String.fromCharCode(...iv)), ct: btoa(String.fromCharCode(...new Uint8Array(ct))) };
}

async function decryptWith(key: CryptoKey, iv: string, ct: string) {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Uint8Array.from(atob(iv), (c) => c.charCodeAt(0)) },
    key,
    Uint8Array.from(atob(ct), (c) => c.charCodeAt(0)),
  );
  return new TextDecoder().decode(plain);
}

// ---- v1.2.5: remembered Ekip Merkezi private key (device-bound, AES-GCM encrypted, IndexedDB only) ----
type EkipRemember = Remember & { ekipDeviceKey?: CryptoKey; ekipSealed?: boolean; ekipIv?: string; ekipCt?: string };

function bytesToB64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

export async function saveEkipRemember(accountId: string, pkcs8: Uint8Array) {
  const osKey = await osDeviceKey(accountId, true);
  const key = osKey ?? (await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pkcs8 as BufferSource);
  const prev = (await idbGet<EkipRemember>("remember", accountId)) || {};
  await idbSet("remember", accountId, {
    ...prev,
    ekipDeviceKey: osKey ? undefined : key,
    ekipSealed: Boolean(osKey),
    ekipIv: bytesToB64(iv),
    ekipCt: bytesToB64(new Uint8Array(ct)),
  });
}

/** Returns the decrypted PKCS#8 bytes, or null when nothing is remembered / it cannot be decrypted. */
export async function loadEkipRemember(accountId: string): Promise<Uint8Array | null> {
  const row = await idbGet<EkipRemember>("remember", accountId);
  if (!row?.ekipIv || !row.ekipCt) return null;
  const key = row.ekipSealed ? await osDeviceKey(accountId, false) : row.ekipDeviceKey;
  if (!key) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: Uint8Array.from(atob(row.ekipIv), (c) => c.charCodeAt(0)) },
      key,
      Uint8Array.from(atob(row.ekipCt), (c) => c.charCodeAt(0)),
    );
    const bytes = new Uint8Array(plain);
    if (!row.ekipSealed && typeof window !== "undefined" && window.desktopBridge?.deviceKeySave) await saveEkipRemember(accountId, bytes).catch(() => undefined);
    return bytes;
  } catch {
    return null;
  }
}

export async function hasEkipRemember(accountId: string) {
  const row = await idbGet<EkipRemember>("remember", accountId);
  return Boolean((row?.ekipDeviceKey || row?.ekipSealed) && row.ekipIv && row.ekipCt);
}

export async function clearEkipRemember(accountId: string) {
  const prev = await idbGet<EkipRemember>("remember", accountId);
  if (!prev) return;
  const next: EkipRemember = { ...prev };
  delete next.ekipDeviceKey;
  delete next.ekipSealed;
  delete next.ekipIv;
  delete next.ekipCt;
  await idbSet("remember", accountId, next);
}
