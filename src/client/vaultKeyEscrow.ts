// v1.2.55: the small encrypted account documents (settings incl. two-step sign-in, folders, categories, menu order) and
// pinned snapshots are encrypted with a key that comes from the master password. Until now an e-mail reset (or a reset
// with the recovery code) left them unreadable: the new master password makes a new key and nobody knew the old one —
// that is how category names got lost. This keeps the master-derived key, and the earlier ones, sealed for the account's
// OWN RSA key pair (the same pair every record already uses, and that a reset only re-wraps): a fresh AES-256-GCM key
// encrypts the list, that AES key is wrapped with the account's public key (RSA-OAEP). Whoever can open it already holds
// the private key, which opens every record anyway, so this adds no new way in. After a reset the old key is taken from
// here and the documents are re-encrypted with the new one. Stored as users/{email}/blobs/vkEscrow (existing blob rule).
import { b64, b64d, freshIv96 } from "./crypto";

export const VK_ESCROW_BLOB = "vkEscrow";
/** Blobs encrypted with the master-derived key (not ekipKey / vkEscrow, which are sealed for the RSA pair). */
export const MASTER_KEYED_BLOBS = ["settings", "folders", "cats", "navOrder"] as const;
const KEEP_OLD = 12;

export type VkEscrow = { cur: string; old: string[] };

const aad = (email: string) => new TextEncoder().encode(`pm169-vk-escrow-v1:${email.trim().toLowerCase()}`);

export async function sealVkEscrow(value: VkEscrow, publicKeySpki: string, email: string): Promise<{ iv: string; ct: string }> {
  const pub = await crypto.subtle.importKey("spki", b64d(publicKeySpki), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["wrapKey"]);
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = freshIv96();
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(email) }, aes, new TextEncoder().encode(JSON.stringify(value)));
  const wrapped = await crypto.subtle.wrapKey("raw", aes, pub, { name: "RSA-OAEP" });
  return { iv: b64(iv), ct: `${b64(wrapped)}.${b64(ct)}` };
}

export async function openVkEscrow(box: { iv: string; ct: string }, privateKey: CryptoKey, email: string): Promise<VkEscrow> {
  const [wrappedB64, ctB64] = String(box.ct || "").split(".");
  if (!wrappedB64 || !ctB64 || !box.iv) throw new Error("vk_escrow_bad");
  const aes = await crypto.subtle.unwrapKey("raw", b64d(wrappedB64), privateKey, { name: "RSA-OAEP" }, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv), additionalData: aad(email) }, aes, b64d(ctB64));
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as Partial<VkEscrow>;
  return { cur: String(parsed.cur || ""), old: Array.isArray(parsed.old) ? parsed.old.map(String).filter(Boolean) : [] };
}

/** The escrow after this device opened the vault with `vaultRaw`: it becomes current, the previous one moves to «old». */
export function nextVkEscrow(prev: VkEscrow | null, vaultRaw: string): VkEscrow {
  const old = [prev?.cur || "", ...(prev?.old || [])].filter((k) => k && k !== vaultRaw);
  return { cur: vaultRaw, old: Array.from(new Set(old)).slice(0, KEEP_OLD) };
}

/** Every key a document of this account may still be encrypted with, newest first, the current one excluded. */
export function olderKeys(escrow: VkEscrow | null, vaultRaw: string): string[] {
  if (!escrow) return [];
  return Array.from(new Set([escrow.cur, ...escrow.old])).filter((k) => k && k !== vaultRaw);
}
