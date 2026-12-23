const params = new URLSearchParams(location.search);
const requestId = params.get("id") || "";

async function verify() {
  const stored = await chrome.storage.local.get(["bioCredential"]);
  if (!stored.bioCredential || !window.PublicKeyCredential) throw new Error("biometric_unavailable");
  const raw = Uint8Array.from(atob(stored.bioCredential), (c) => c.charCodeAt(0));
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: raw }],
      userVerification: "required",
      timeout: 60000,
    },
  });
  if (!assertion) throw new Error("biometric_unavailable");
}

document.getElementById("go").addEventListener("click", async () => {
  try {
    await verify();
    await chrome.runtime.sendMessage({ type: "biometricResult", id: requestId, ok: true });
    window.close();
  } catch (error) {
    document.getElementById("msg").textContent = "Biyometrik onay tamamlanamadı.";
    await chrome.runtime.sendMessage({ type: "biometricResult", id: requestId, ok: false, error: String(error && error.message || error) });
  }
});

void verify().then(async () => {
  await chrome.runtime.sendMessage({ type: "biometricResult", id: requestId, ok: true });
  window.close();
}).catch(() => undefined);
