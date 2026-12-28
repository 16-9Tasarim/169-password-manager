// v1.2.59: 169 as a real passkey (WebAuthn) authenticator.
// Windows hands requests to desktop/passkey/pm169-passkey.exe, which passes them unchanged to the app.
// This module reads those CTAP2 requests, creates ES256 (P-256) passkeys and signs with them.
// The private key is stored inside the encrypted vault record (passkey.privateKey, PKCS#8 base64):
// it is never written anywhere in plain form and never leaves the app.

export type CborValue = number | bigint | string | boolean | null | undefined | Uint8Array | CborValue[] | Map<CborValue, CborValue>;

// ---------------------------------------------------------------- CBOR (only what CTAP2 needs)
export function decodeCbor(bytes: Uint8Array): CborValue {
  let pos = 0;
  const need = (n: number) => {
    if (pos + n > bytes.length) throw new Error("cbor_truncated");
  };
  const readUint = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) { need(1); return bytes[pos++]; }
    if (info === 25) { need(2); const v = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; return v; }
    if (info === 26) { need(4); const v = ((bytes[pos] << 24) >>> 0) + (bytes[pos + 1] << 16) + (bytes[pos + 2] << 8) + bytes[pos + 3]; pos += 4; return v; }
    if (info === 27) {
      need(8);
      let v = 0n;
      for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(bytes[pos + i]);
      pos += 8;
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("cbor_too_big");
      return Number(v);
    }
    throw new Error("cbor_indefinite");
  };
  const item = (depth: number): CborValue => {
    if (depth > 16) throw new Error("cbor_deep");
    need(1);
    const first = bytes[pos++];
    const major = first >> 5;
    const info = first & 31;
    switch (major) {
      case 0: return readUint(info);
      case 1: return -1 - readUint(info);
      case 2: { const n = readUint(info); need(n); const v = bytes.slice(pos, pos + n); pos += n; return v; }
      case 3: { const n = readUint(info); need(n); const v = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(pos, pos + n)); pos += n; return v; }
      case 4: { const n = readUint(info); if (n > 4096) throw new Error("cbor_big_array"); const a: CborValue[] = []; for (let i = 0; i < n; i++) a.push(item(depth + 1)); return a; }
      case 5: {
        const n = readUint(info);
        if (n > 1024) throw new Error("cbor_big_map");
        const m = new Map<CborValue, CborValue>();
        for (let i = 0; i < n; i++) { const k = item(depth + 1); m.set(k, item(depth + 1)); }
        return m;
      }
      case 6: readUint(info); return item(depth + 1); // tags are ignored
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        throw new Error("cbor_simple");
      default: throw new Error("cbor_major");
    }
  };
  const value = item(0);
  if (pos !== bytes.length) throw new Error("cbor_trailing");
  return value;
}

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 0x100) return [(major << 5) | 24, n];
  if (n < 0x10000) return [(major << 5) | 25, n >> 8, n & 255];
  return [(major << 5) | 26, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

/** COSE_Key for an EC2 P-256 ES256 public key: {1:2, 3:-7, -1:1, -2:x, -3:y} */
export function coseEs256Key(x: Uint8Array, y: Uint8Array): Uint8Array {
  return concat(
    Uint8Array.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01]),
    Uint8Array.from([0x21, ...head(2, x.length)]), x,
    Uint8Array.from([0x22, ...head(2, y.length)]), y
  );
}

// ---------------------------------------------------------------- byte helpers
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
export function unb64(s: string): Uint8Array {
  const clean = String(s || "").replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
  const padded = clean + "===".slice((clean.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function b64url(bytes: Uint8Array): string {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function utf8b64(text: string): string {
  return b64(new TextEncoder().encode(text || ""));
}
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

// ---------------------------------------------------------------- CTAP2 requests
export type CredRef = { id: Uint8Array; type: string };
export type MakeCredentialRequest = {
  clientDataHash: Uint8Array;
  rpId: string;
  rpName: string;
  userId: Uint8Array;
  userName: string;
  displayName: string;
  algs: number[];
  exclude: CredRef[];
};
export type GetAssertionRequest = {
  rpId: string;
  clientDataHash: Uint8Array;
  allow: CredRef[];
};

/** The plugin request is the CTAP2 CBOR map; tolerate a leading command byte (0x01 / 0x02). */
function ctapMap(raw: Uint8Array, command: number): Map<CborValue, CborValue> {
  let body = raw;
  if (body.length > 1 && body[0] === command && (body[1] >> 5) === 5) body = body.subarray(1);
  const v = decodeCbor(body);
  if (!(v instanceof Map)) throw new Error("ctap_not_map");
  return v;
}
const asBytes = (v: CborValue): Uint8Array => (v instanceof Uint8Array ? v : new Uint8Array());
const asText = (v: CborValue): string => (typeof v === "string" ? v : "");
const asMap = (v: CborValue): Map<CborValue, CborValue> => (v instanceof Map ? v : new Map());
function credList(v: CborValue): CredRef[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((c) => asMap(c))
    .map((m) => ({ id: asBytes(m.get("id")), type: asText(m.get("type")) }))
    .filter((c) => c.id.length > 0 && c.type === "public-key");
}

export function parseMakeCredential(raw: Uint8Array): MakeCredentialRequest {
  const m = ctapMap(raw, 0x01);
  const rp = asMap(m.get(2));
  const user = asMap(m.get(3));
  const params = Array.isArray(m.get(4)) ? (m.get(4) as CborValue[]) : [];
  const req: MakeCredentialRequest = {
    clientDataHash: asBytes(m.get(1)),
    rpId: asText(rp.get("id")),
    rpName: asText(rp.get("name")),
    userId: asBytes(user.get("id")),
    userName: asText(user.get("name")),
    displayName: asText(user.get("displayName")),
    algs: params
      .map((p) => asMap(p))
      .filter((p) => asText(p.get("type")) === "public-key")
      .map((p) => Number(p.get("alg")))
      .filter((n) => Number.isFinite(n)),
    exclude: credList(m.get(5)),
  };
  if (req.clientDataHash.length !== 32) throw new Error("ctap_client_data_hash");
  if (!validRpId(req.rpId)) throw new Error("ctap_rp_id");
  if (req.userId.length < 1 || req.userId.length > 64) throw new Error("ctap_user_id");
  return req;
}

export function parseGetAssertion(raw: Uint8Array): GetAssertionRequest {
  const m = ctapMap(raw, 0x02);
  const req: GetAssertionRequest = {
    rpId: asText(m.get(1)),
    clientDataHash: asBytes(m.get(2)),
    allow: credList(m.get(3)),
  };
  if (req.clientDataHash.length !== 32) throw new Error("ctap_client_data_hash");
  if (!validRpId(req.rpId)) throw new Error("ctap_rp_id");
  return req;
}

export function validRpId(rpId: string): boolean {
  return /^[a-z0-9.-]{1,253}$/i.test(rpId) && !rpId.startsWith(".") && !rpId.endsWith(".") && !rpId.includes("..");
}

// ---------------------------------------------------------------- authenticator data
/** UP | UV | BE | BS — passkeys in 169 are synced through the vault, so backup eligible and backed up. */
export const FLAGS_ASSERT = 0x01 | 0x04 | 0x08 | 0x10;
/** ... plus AT (attested credential data) for a new passkey. */
export const FLAGS_CREATE = FLAGS_ASSERT | 0x40;
export const PM169_AAGUID = Uint8Array.from([0xf6, 0xb5, 0xcb, 0x38, 0xbc, 0x52, 0x4c, 0x91, 0x95, 0x1d, 0x56, 0x2d, 0x56, 0x1f, 0x30, 0x17]);

export async function authenticatorData(rpId: string, flags: number, signCount: number, attested?: Uint8Array): Promise<Uint8Array> {
  const rpHash = await sha256(new TextEncoder().encode(rpId));
  const counter = Uint8Array.from([(signCount >>> 24) & 255, (signCount >>> 16) & 255, (signCount >>> 8) & 255, signCount & 255]);
  return concat(rpHash, Uint8Array.from([flags]), counter, attested || new Uint8Array());
}

// ---------------------------------------------------------------- keys & signatures
export type StoredPasskey = {
  credentialId: string; // base64url
  rpId: string;
  userHandle: string; // base64url
  userName?: string;
  displayName?: string;
  rpName?: string;
  privateKey?: string; // PKCS#8, base64 — only inside the encrypted record
  signCount?: number;
  createdAt: string;
};

/** WebCrypto gives ECDSA as r||s (64 bytes); WebAuthn wants ASN.1 DER. */
export function rawToDer(sig: Uint8Array): Uint8Array {
  const half = sig.length / 2;
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.subarray(i);
    if (v[0] & 0x80) v = concat(Uint8Array.from([0]), v);
    return concat(Uint8Array.from([0x02, v.length]), v);
  };
  const r = int(sig.subarray(0, half));
  const s = int(sig.subarray(half));
  return concat(Uint8Array.from([0x30, r.length + s.length]), r, s);
}

export type CreatedPasskey = { passkey: StoredPasskey; authData: Uint8Array; credentialId: Uint8Array };

export async function createPasskey(req: MakeCredentialRequest): Promise<CreatedPasskey> {
  if (req.algs.length && !req.algs.includes(-7)) throw new Error("passkey_alg_unsupported");
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const credentialId = crypto.getRandomValues(new Uint8Array(32));
  const x = unb64(String(jwk.x || ""));
  const y = unb64(String(jwk.y || ""));
  const attested = concat(PM169_AAGUID, Uint8Array.from([0, credentialId.length]), credentialId, coseEs256Key(x, y));
  const authData = await authenticatorData(req.rpId, FLAGS_CREATE, 0, attested);
  return {
    credentialId,
    authData,
    passkey: {
      credentialId: b64url(credentialId),
      rpId: req.rpId,
      userHandle: b64url(req.userId),
      userName: req.userName,
      displayName: req.displayName,
      rpName: req.rpName || req.rpId,
      privateKey: b64(pkcs8),
      signCount: 0,
      createdAt: new Date().toISOString(),
    },
  };
}

export type Assertion = { authData: Uint8Array; signature: Uint8Array; credentialId: Uint8Array; userId: Uint8Array };

export async function signAssertion(stored: StoredPasskey, req: GetAssertionRequest): Promise<Assertion> {
  if (!stored.privateKey) throw new Error("passkey_no_key");
  if (stored.rpId !== req.rpId) throw new Error("passkey_wrong_site");
  const key = await crypto.subtle.importKey("pkcs8", unb64(stored.privateKey) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  // Synced passkeys keep the counter at 0 (WebAuthn: a constant 0 means "no counter").
  const authData = await authenticatorData(req.rpId, FLAGS_ASSERT, 0);
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, concat(authData, req.clientDataHash) as BufferSource));
  return { authData, signature: rawToDer(raw), credentialId: unb64(stored.credentialId), userId: unb64(stored.userHandle) };
}

/** Which stored passkeys answer this sign-in request. */
export function matchingPasskeys<T extends { passkey: StoredPasskey }>(records: T[], req: GetAssertionRequest): T[] {
  const usable = records.filter((r) => r.passkey && r.passkey.privateKey && r.passkey.rpId === req.rpId);
  if (!req.allow.length) return usable;
  return usable.filter((r) => {
    const id = unb64(r.passkey.credentialId);
    return req.allow.some((a) => sameBytes(a.id, id));
  });
}

/** A site asked not to create a second passkey for an account it already knows. */
export function excludedHit<T extends { passkey: StoredPasskey }>(records: T[], req: MakeCredentialRequest): boolean {
  if (!req.exclude.length) return false;
  return records.some((r) => {
    if (!r.passkey || r.passkey.rpId !== req.rpId || !r.passkey.privateKey) return false;
    const id = unb64(r.passkey.credentialId);
    return req.exclude.some((e) => sameBytes(e.id, id));
  });
}
