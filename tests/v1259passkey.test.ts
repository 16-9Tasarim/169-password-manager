// v1.2.59: 169 as a Windows passkey manager — CTAP2 parsing, passkey creation and signing, checked the way a website
// checks them; Windows request signatures (desktop/passkeyProvider.cjs) are verified.
// run: tsx tests/v1259passkey.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import nodeCrypto from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  coseEs256Key,
  createPasskey,
  decodeCbor,
  excludedHit,
  matchingPasskeys,
  parseGetAssertion,
  parseMakeCredential,
  signAssertion,
  FLAGS_CREATE,
  PM169_AAGUID,
} from "../src/client/passkeyAuth";
import { createPasskeyHost, passkeyEntry, windowsCredentialList, type HostAccount } from "../src/ui/passkeyHost";
import type { EntryData } from "../src/client/types";

const require = createRequire(path.join(process.cwd(), "tests", "v1259passkey.test.ts"));
const provider = require("../desktop/passkeyProvider.cjs");
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) { await fn(); passed += 1; console.log(`  [PASS] ${name}`); }

// ---- tiny CBOR encoder for test requests
function enc(v: unknown): Uint8Array {
  const head = (major: number, n: number) => n < 24 ? [(major << 5) | n] : n < 256 ? [(major << 5) | 24, n] : [(major << 5) | 25, n >> 8, n & 255];
  if (typeof v === "number") return Uint8Array.from(v >= 0 ? head(0, v) : head(1, -1 - v));
  if (typeof v === "boolean") return Uint8Array.from([v ? 0xf5 : 0xf4]);
  if (typeof v === "string") { const b = new TextEncoder().encode(v); return Uint8Array.from([...head(3, b.length), ...b]); }
  if (v instanceof Uint8Array) return Uint8Array.from([...head(2, v.length), ...v]);
  if (Array.isArray(v)) return Uint8Array.from([...head(4, v.length), ...v.flatMap((x) => [...enc(x)])]);
  if (v instanceof Map) return Uint8Array.from([...head(5, v.size), ...[...v.entries()].flatMap(([k, x]) => [...enc(k), ...enc(x)])]);
  throw new Error("enc");
}
const cdh = nodeCrypto.createHash("sha256").update("client-data").digest();
const userId = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
const makeReq = (exclude: Uint8Array[] = []) => enc(new Map<unknown, unknown>([
  [1, new Uint8Array(cdh)],
  [2, new Map([["id", "webauthn.io"], ["name", "WebAuthn.io"]])],
  [3, new Map<unknown, unknown>([["id", userId], ["name", "ali"], ["displayName", "Çağla"]])],
  [4, [new Map<unknown, unknown>([["alg", -7], ["type", "public-key"]]), new Map<unknown, unknown>([["alg", -257], ["type", "public-key"]])]],
  ...(exclude.length ? [[5, exclude.map((id) => new Map<unknown, unknown>([["id", id], ["type", "public-key"]]))] as [number, unknown]] : []),
]));
const getReq = (allow: Uint8Array[] = [], rpId = "webauthn.io") => enc(new Map<unknown, unknown>([
  [1, rpId],
  [2, new Uint8Array(cdh)],
  ...(allow.length ? [[3, allow.map((id) => new Map<unknown, unknown>([["id", id], ["type", "public-key"]]))] as [number, unknown]] : []),
]));

/** What the website does: parse authData + COSE key, check rpIdHash/flags, verify the DER signature. */
function siteVerify(createAuthData: Uint8Array, assertAuthData: Uint8Array, signature: Uint8Array) {
  const credLen = (createAuthData[53] << 8) | createAuthData[54];
  const cose = decodeCbor(createAuthData.subarray(55 + credLen)) as Map<unknown, unknown>;
  const x = Buffer.from(cose.get(-2) as Uint8Array).toString("base64url");
  const y = Buffer.from(cose.get(-3) as Uint8Array).toString("base64url");
  const key = nodeCrypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" });
  return nodeCrypto.verify("sha256", Buffer.concat([assertAuthData, cdh]), { key, dsaEncoding: "der" }, signature);
}

async function main() {
await check("CTAP2 makeCredential and getAssertion requests are read (with or without the command byte)", () => {
  const m = parseMakeCredential(makeReq());
  assert.equal(m.rpId, "webauthn.io");
  assert.equal(m.userName, "ali");
  assert.equal(m.displayName, "Çağla");
  assert.deepEqual(m.algs, [-7, -257]);
  const g = parseGetAssertion(Uint8Array.from([0x02, ...getReq()]));
  assert.equal(g.rpId, "webauthn.io");
  assert.throws(() => parseGetAssertion(getReq([], "bad..host")));
  assert.throws(() => decodeCbor(Uint8Array.from([0x5a, 0xff, 0xff, 0xff, 0xff])));
});

await check("a new passkey and its sign-in signature pass the website's own check", async () => {
  const created = await createPasskey(parseMakeCredential(makeReq()));
  const ad = created.authData;
  assert.deepEqual(Buffer.from(ad.subarray(0, 32)), nodeCrypto.createHash("sha256").update("webauthn.io").digest());
  assert.equal(ad[32], FLAGS_CREATE);
  assert.deepEqual([...ad.subarray(37, 53)], [...PM169_AAGUID]);
  const a = await signAssertion(created.passkey, parseGetAssertion(getReq([created.credentialId])));
  assert.equal(a.authData[32] & 0x40, 0, "no attested data on sign-in");
  assert.equal(siteVerify(ad, a.authData, a.signature), true);
  assert.deepEqual([...a.userId], [...userId]);
  // another site cannot use it
  await assert.rejects(signAssertion(created.passkey, parseGetAssertion(getReq([], "evil.example"))));
  // COSE key is canonical
  assert.equal(coseEs256Key(new Uint8Array(32), new Uint8Array(32))[0], 0xa5);
});

await check("matching respects the site and the allow list; excludeList stops a duplicate", async () => {
  const one = await createPasskey(parseMakeCredential(makeReq()));
  const two = await createPasskey(parseMakeCredential(makeReq()));
  const recs = [{ passkey: one.passkey }, { passkey: two.passkey }, { passkey: { ...one.passkey, rpId: "other.com" } }];
  assert.equal(matchingPasskeys(recs, parseGetAssertion(getReq())).length, 2);
  assert.equal(matchingPasskeys(recs, parseGetAssertion(getReq([two.credentialId]))).length, 1);
  assert.equal(excludedHit(recs, parseMakeCredential(makeReq([one.credentialId]))), true);
  assert.equal(excludedHit(recs, parseMakeCredential(makeReq([new Uint8Array(32)]))), false);
});

await check("the app side: create saves into the personal vault, sign-in finds it; office/Ekip never used; Windows list has no key", async () => {
  const saved: { accountId: string; data: EntryData }[] = [];
  const accounts: HostAccount[] = [
    { accountId: "ekip:o", source: "ekip", items: [], user: { email: "o" } },
    { accountId: "office", source: "local", items: [], user: { email: "office", accountKind: "office" } },
    { accountId: "me", source: "local", items: [], user: { email: "me", accountKind: "personal" } },
  ];
  const host = createPasskeyHost({
    accounts: () => accounts, activeId: () => "office", lang: () => "tr", toast: () => undefined,
    waitForUnlock: async () => false, pick: async (c) => c[0].id,
    save: async (accountId, data) => { saved.push({ accountId, data }); accounts.find((a) => a.accountId === accountId)!.items.push({ id: "n1", data }); },
  });
  const req64 = Buffer.from(makeReq()).toString("base64");
  const prep = await host.handle({ id: "op1", step: "prepare", kind: "create", request: req64 }) as { ok: boolean; verified: boolean; opId: string };
  assert.equal(prep.ok, true);
  assert.equal(prep.verified, false, "vault already open: Windows Hello is still asked");
  const fin = await host.handle({ step: "finish", opId: prep.opId }) as { ok: boolean; authData: string };
  assert.equal(fin.ok, true);
  assert.equal(saved[0].accountId, "me");
  assert.equal(saved[0].data.kind, "passkey");
  assert.equal(saved[0].data.url, "https://webauthn.io");
  const list = windowsCredentialList(accounts);
  assert.equal(list.length, 1);
  assert.equal(JSON.stringify(list).includes(saved[0].data.passkey.privateKey!), false);
  const g = await host.handle({ id: "op2", step: "prepare", kind: "get", request: Buffer.from(getReq()).toString("base64") }) as { ok: boolean; opId: string };
  const ga = await host.handle({ step: "finish", opId: g.opId }) as { ok: boolean; sig: string; authData: string };
  assert.equal(ga.ok, true);
  assert.equal(siteVerify(Buffer.from(fin.authData, "base64"), Buffer.from(ga.authData, "base64"), Buffer.from(ga.sig, "base64")), true);
  // a second create with the excludeList → «already exists»
  const dup = await host.handle({ id: "op3", step: "prepare", kind: "create", request: Buffer.from(makeReq([Buffer.from(saved[0].data.passkey.credentialId, "base64url")])).toString("base64") }) as { ok: boolean; hr: string };
  assert.deepEqual([dup.ok, dup.hr], [false, "8009000F"]);
  // nothing found on an unknown site
  const none = await host.handle({ id: "op4", step: "prepare", kind: "get", request: Buffer.from(getReq([], "nope.example")).toString("base64") }) as { ok: boolean; hr: string };
  assert.deepEqual([none.ok, none.hr], [false, "80090011"]);
  // locked vault and the user gives up → cancelled, nothing saved
  for (const a of accounts) a.locked = true;
  const locked = await host.handle({ id: "op5", step: "prepare", kind: "create", request: req64 }) as { ok: boolean; hr: string };
  assert.deepEqual([locked.ok, locked.hr], [false, "80090036"]);
  assert.equal(passkeyEntry(await createPasskey(parseMakeCredential(makeReq()))).name, "WebAuthn.io");
});

await check("Windows request signatures: ECC and RSA-PSS blobs verify, tampering is refused", () => {
  const data = Buffer.from("ctap-request");
  // ECC P-256 → BCRYPT_ECCPUBLIC_BLOB (ECS1)
  const ec = nodeCrypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = ec.publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const ecBlob = Buffer.concat([Buffer.from([0x45, 0x43, 0x53, 0x31, 32, 0, 0, 0]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  const ecSig = nodeCrypto.sign("sha256", data, { key: ec.privateKey, dsaEncoding: "ieee-p1363" });
  assert.equal(provider.verifyWindowsSignature(ecBlob, data, ecSig), true);
  assert.equal(provider.verifyWindowsSignature(ecBlob, Buffer.from("other"), ecSig), false);
  // RSA → BCRYPT_RSAPUBLIC_BLOB (RSA1), PSS salt 32
  const rsa = nodeCrypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rj = rsa.publicKey.export({ format: "jwk" }) as { n: string; e: string };
  const e = Buffer.from(rj.e, "base64url"), n = Buffer.from(rj.n, "base64url");
  const head = Buffer.alloc(24);
  head.writeUInt32LE(0x31415352, 0); head.writeUInt32LE(2048, 4); head.writeUInt32LE(e.length, 8); head.writeUInt32LE(n.length, 12);
  const rsaBlob = Buffer.concat([head, e, n]);
  const rsaSig = nodeCrypto.sign("sha256", data, { key: rsa.privateKey, padding: nodeCrypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 });
  assert.equal(provider.verifyWindowsSignature(rsaBlob, data, rsaSig), true);
  assert.equal(provider.verifyWindowsSignature(rsaBlob, data, Buffer.alloc(256)), false);
  assert.equal(provider.verifyWindowsSignature(null, data, ecSig), false);
});

await check("packaging: COM server class id matches the helper, helper is shipped, provider is packaged", () => {
  const xml = read("desktop/appx-passkey-extension.xml");
  const c = read("desktop/passkey/pm169-passkey.c");
  assert.match(xml, /Class Id="07aed92d-7ba7-481f-b795-5cae0e07cb9a"/);
  assert.match(c, /0x07aed92d, 0x7ba7, 0x481f/);
  assert.match(xml, /Arguments="-PluginActivated"/);
  const yml = read("desktop/electron-builder.yml");
  assert.match(yml, /customExtensionsPath: desktop\/appx-passkey-extension.xml/);
  assert.match(yml, /pm169-passkey.exe/);
  assert.match(yml, /- desktop\/passkeyProvider.cjs/);
  // the helper never holds keys: no private key handling in C
  assert.doesNotMatch(c, /BCryptSignHash|NCryptSignHash|privateKey/);
});

console.log(`v1.2.59 passkey: ${passed}/6 passed`);
}
main().catch((error) => { console.error(error); process.exit(1); });
