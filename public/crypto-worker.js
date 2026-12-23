self.onmessage = async (event) => {
  const { id, password, saltB64, iterations, purpose } = event.data || {};
  try {
    if (typeof password !== "string" || typeof saltB64 !== "string" || iterations !== 600000) {
      throw new Error("kdf_downgrade");
    }
    const enc = new TextEncoder();
    const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const contexts =
      purpose === "recovery"
        ? ["16:9-recovery-auth-v1", "16:9-recovery-vault-v1"]
        : ["16:9-auth-v1", "16:9-vault-v1"];
    const [auth, vault] = await Promise.all(
      contexts.map(async (label) => {
        const info = enc.encode(label);
        const mixed = new Uint8Array(salt.length + info.length);
        mixed.set(salt, 0);
        mixed.set(info, salt.length);
        const bits = await crypto.subtle.deriveBits(
          { name: "PBKDF2", hash: "SHA-256", salt: mixed, iterations: 600000 },
          baseKey,
          256,
        );
        const bytes = new Uint8Array(bits);
        let raw = "";
        for (const b of bytes) raw += String.fromCharCode(b);
        bytes.fill(0);
        return btoa(raw);
      }),
    );
    self.postMessage({ id, ok: true, auth, vault });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error && error.message === "kdf_downgrade" ? "kdf_downgrade" : "kdf_failed" });
  }
};
