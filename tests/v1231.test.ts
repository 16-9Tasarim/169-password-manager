// v1.2.31: the Ekip Merkezi vault key follows the 169 office account to every device.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openEkipKey, sealEkipKey, EKIP_CLOUD_BLOB } from "../src/client/ekipCloudKey";
import { b64 } from "../src/client/crypto";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

async function rsa(bits = 2048) {
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["wrapKey", "unwrapKey", "encrypt", "decrypt"],
  );
  return { pub: b64(await crypto.subtle.exportKey("spki", pair.publicKey)), priv: pair.privateKey, pkcs8: new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey)) };
}

const EMAIL = "office@example.test";

async function main() {

await check("1. Ekip key (RSA-3072 PKCS#8) round-trips through the 169 account key and fits the blob rule", async () => {
  const owner = await rsa();
  const ekip = await rsa(3072);
  const box = await sealEkipKey(ekip.pkcs8, owner.pub, EMAIL);
  assert.ok(box.iv.length > 8 && box.iv.length < 64, "iv fits validBlob");
  assert.ok(box.ct.length > 8 && box.ct.length < 400000, "ct fits validBlob");
  assert.ok(!box.ct.includes(b64(ekip.pkcs8).slice(0, 40)), "no plaintext in the blob");
  const back = await openEkipKey(box, owner.priv, EMAIL);
  assert.deepEqual([...back], [...ekip.pkcs8]);
  assert.equal(EKIP_CLOUD_BLOB, "ekipKey");
});

await check("2. Another account's key, another e-mail or a tampered blob cannot open it", async () => {
  const owner = await rsa();
  const stranger = await rsa();
  const ekip = await rsa(3072);
  const box = await sealEkipKey(ekip.pkcs8, owner.pub, EMAIL);
  await assert.rejects(openEkipKey(box, stranger.priv, EMAIL));
  await assert.rejects(openEkipKey(box, owner.priv, "someone@example.test"));
  const [w, c] = box.ct.split(".");
  const flipped = c.slice(0, 10) + (c[10] === "A" ? "B" : "A") + c.slice(11);
  await assert.rejects(openEkipKey({ iv: box.iv, ct: `${w}.${flipped}` }, owner.priv, EMAIL));
});

await check("3. Wiring: uploaded after every Ekip unlock, restored after a 169 unlock, one Google step otherwise", () => {
  const st = fs.readFileSync("src/ui/state.tsx", "utf8");
  assert.equal((st.match(/backupEkipKeyToCloud\(email, pkcs8, true\)/g) || []).length, 2, "password unlock + setup force a fresh upload");
  assert.ok(/restoreEkipVault\(email, pkcs8\);\s*await backupEkipKeyToCloud\(email, pkcs8\)/.test(st), "remembered unlock uploads once");
  assert.ok(/void syncEkipCloudKey\(user, token, privateKey\)/.test(st), "runs after each 169 unlock");
  assert.ok(/signed\.email !== held\.email/.test(st), "Google account must be the same e-mail");
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(app.includes('data-testid="ekip-cloud-modal"') && app.includes('data-testid="ekip-cloud-connect"'));
  assert.ok(!/ekip-cloud[\s\S]{0,1500}type="password"/.test(app.slice(app.indexOf("function EkipCloudModal"), app.indexOf("function ResetModal"))), "no vault password asked");
});

console.log(`v1.2.31 checks: ${passed}/3 passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
