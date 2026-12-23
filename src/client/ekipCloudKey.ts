// v1.2.31: the Ekip Merkezi vault key follows the 169 office account to every device.
// The Ekip RSA private key (PKCS#8) is sealed for the 169 account's OWN RSA key pair:
// a fresh AES-256-GCM key encrypts the PKCS#8, and that AES key is wrapped with the 169 public key (RSA-OAEP).
// Only someone who can open the 169 vault (master password / Hello / PIN) can open it again. The 169 key pair
// survives a master-password reset (it is only re-wrapped), so this backup keeps working after a reset too.
// Stored as users/{email}/blobs/ekipKey → { iv, ct: "<wrappedAesB64>.<ciphertextB64>" } (fits the existing blob rule).
import { b64, b64d, freshIv96 } from "./crypto";

export const EKIP_CLOUD_BLOB = "ekipKey";

const aad = (email: string) => new TextEncoder().encode(`pm169-ekip-key-v1:${email.trim().toLowerCase()}`);

export async function sealEkipKey(pkcs8: Uint8Array, publicKeySpki: string, email: string): Promise<{ iv: string; ct: string }> {
  const pub = await crypto.subtle.importKey("spki", b64d(publicKeySpki), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["wrapKey"]);
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = freshIv96();
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(email) }, aes, pkcs8 as BufferSource);
  const wrapped = await crypto.subtle.wrapKey("raw", aes, pub, { name: "RSA-OAEP" });
  return { iv: b64(iv), ct: `${b64(wrapped)}.${b64(ct)}` };
}

export async function openEkipKey(box: { iv: string; ct: string }, privateKey: CryptoKey, email: string): Promise<Uint8Array> {
  const [wrappedB64, ctB64] = String(box.ct || "").split(".");
  if (!wrappedB64 || !ctB64 || !box.iv) throw new Error("ekip_cloud_key_bad");
  const aes = await crypto.subtle.unwrapKey("raw", b64d(wrappedB64), privateKey, { name: "RSA-OAEP" }, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv), additionalData: aad(email) }, aes, b64d(ctB64));
  return new Uint8Array(plain);
}
