import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { chromePath, e2eProfileDir } from "./e2e-browser.mjs";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "out");
const PORT = 18170;
const CDP_PORT = 19224;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

const fbJson = JSON.parse(fs.readFileSync(path.join(ROOT, "firebase.json"), "utf8"));
const cspHeader = fbJson.hosting.headers[0].headers.find((h) => h.key === "Content-Security-Policy")?.value || "";

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  let filePath = path.join(OUT_DIR, urlPath === "/" ? "index.html" : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const withHtml = filePath + ".html";
    filePath = fs.existsSync(withHtml) ? withHtml : path.join(OUT_DIR, "index.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    ...(cspHeader ? { "Content-Security-Policy": cspHeader } : {}),
  });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

const userDataDir = e2eProfileDir();
const chrome = spawn(chromePath(), [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--disable-dev-shm-usage",
  "--remote-debugging-port=" + CDP_PORT,
  "--user-data-dir=" + userDataDir,
  "--window-size=1280,800",
  "about:blank",
], { stdio: ["ignore", "pipe", "pipe"] });

async function waitForCdp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch("http://127.0.0.1:" + CDP_PORT + "/json/list");
      const list = await r.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("CDP did not become ready");
}

let ws;
let seq = 0;
const pending = new Map();
const consoleErrors = [];
const faviconRequests = [];
const pageErrors = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalFn(fn, arg) {
  const res = await send("Runtime.evaluate", {
    expression: "(" + fn.toString() + ")(" + JSON.stringify(arg) + ")",
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error("Eval error: " + res.exceptionDetails.text + " " + (res.exceptionDetails.exception?.description || ""));
  }
  return res.result?.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForSelector(sel, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await evalFn((s) => Boolean(document.querySelector(s)), sel);
    if (found) return;
    await sleep(150);
  }
  throw new Error("Timeout waiting for selector: " + sel);
}


const netRequests = [];
try {
  const wsUrl = await waitForCdp();
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled") {
      if (msg.params.type === "error") consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || "").join(" "));
    } else if (msg.method === "Network.requestWillBeSent") {
      netRequests.push(msg.params.request?.url || "");
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || "unknown");
    }
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  let checks = 0;

  // ---- Desktop-shell simulation: mock desktopBridge with Ekip Google bridge
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__ekipBridgeCalls = 0; window.__popupCalls = 0;
    const origOpen = window.open; window.open = function(...a){ window.__popupCalls++; return origOpen.apply(this, a); };
    window.desktopBridge = {
      platform: 'win32',
      startGoogleSignIn: async () => { throw new Error('not used'); },
      startEkipGoogleSignIn: async () => { window.__ekipBridgeCalls++; await new Promise(r => setTimeout(r, 300)); throw new Error('google_cancelled'); },
      cancelEkipGoogleSignIn: async () => true,
    };
  ` });
  await send("Page.navigate", { url: "http://127.0.0.1:" + PORT + "/?demo=1" });
  await waitForSelector("[data-testid=add-item-btn]");
  await sleep(600);

  const setValExpr = `const setVal = (el, val) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; s.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };`;

  // 1. Kimlik phone: new identity prefills +90, typing formats, paste normalizes, bare +90 -> empty on blur
  await evalFn(() => document.querySelector("[data-testid=add-item-btn]").click());
  await waitForSelector("[data-testid=editor-modal]");
  await evalFn(() => document.querySelector("[data-testid=kind-tab-identity]").click());
  await waitForSelector("[data-testid=identity-phone-mobile]");
  await sleep(200);
  const prefill = await evalFn(() => ({
    mobile: document.querySelector("[data-testid=identity-phone-mobile]").value,
    home: document.querySelector("[data-testid=identity-phone-home]").value,
  }));
  assert.equal(prefill.mobile, "+90 ", "mobile prefilled");
  assert.equal(prefill.home, "+90 ", "home prefilled");
  let typed = "+90 ";
  for (const ch of "5321234567") {
    typed = await evalFn(new Function("ch", setValExpr + `
      const el = document.querySelector("[data-testid=identity-phone-mobile]");
      el.focus();
      setVal(el, el.value + ch);
      return el.value;
    `), ch);
  }
  assert.equal(typed, "+90 532 123 45 67", "typed digits formatted, got " + typed);
  const pasted = await evalFn(new Function(setValExpr + `
    const el = document.querySelector("[data-testid=identity-phone-home]");
    el.focus(); setVal(el, "05321234567"); return el.value;
  `));
  assert.equal(pasted, "+90 532 123 45 67", "pasted 0532 normalized, got " + pasted);
  const foreign = await evalFn(new Function(setValExpr + `
    const el = document.querySelector("[data-testid=identity-phone-home]");
    setVal(el, "+1 415 555 0199"); return el.value;
  `));
  assert.equal(foreign, "+1 415 555 0199", "foreign preserved");
  const bareBlur = await evalFn(new Function(setValExpr + `
    const el = document.querySelector("[data-testid=identity-phone-home]");
    setVal(el, "+90 "); el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return new Promise(r => setTimeout(() => r(el.value), 100));
  `));
  assert.equal(bareBlur, "", "bare +90 cleared on blur, got " + JSON.stringify(bareBlur));
  checks++;
  console.log("  [E2E PASS] 1. Kimlik phones: +90 prefill, typing -> +90 532 123 45 67, paste 0532.. normalized, foreign kept, bare +90 cleared on blur");

  // 2. Address autocomplete (real Nominatim/Photon)
  const addrType = async (text) => {
    await evalFn(new Function("text", setValExpr + `
      const el = document.querySelector("[data-testid=identity-address-input]");
      el.focus(); setVal(el, text);
    `), text);
    await sleep(3500);
    return evalFn(() => [...document.querySelectorAll("[data-testid=identity-address-dropdown] .addr-option")].map((b) => b.textContent.trim()));
  };
  const sug1 = await addrType("Halitağa caddesi no 72");
  console.log("    suggestions(no 72):", JSON.stringify(sug1));
  assert.ok(sug1.length > 0 && sug1[0].includes("Halitağa"), "Halitağa first");
  assert.ok(sug1.some((s) => s.includes("Kadıköy") && s.includes("İstanbul")), "Kadıköy İstanbul present");
  assert.ok(!sug1.some((s) => /Tokat|Balıkesir|Amasya/.test(s)), "no irrelevant cities");
  const sug2 = await addrType("Halitağa caddesi no 72 daire:5");
  console.log("    suggestions(daire:5):", JSON.stringify(sug2));
  assert.ok(sug2.length > 0 && sug2[0].includes("Halitağa"), "daire:5 still yields Halitağa");
  await evalFn(() => document.querySelector("[data-testid=identity-address-dropdown] .addr-option").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  await sleep(300);
  const picked = await evalFn(() => {
    const m = document.querySelector("[data-testid=editor-modal]");
    const field = (label) => {
      const l = [...m.querySelectorAll("label.field")].find((x) => (x.childNodes[0]?.textContent || "").trim() === label);
      return l ? l.querySelector("input").value : null;
    };
    return { address: document.querySelector("[data-testid=identity-address-input]").value, il: field("İl"), ilce: field("İlçe"), zip: field("Posta kodu") ?? field("Posta Kodu"), country: field("Ülke") };
  });
  console.log("    picked:", JSON.stringify(picked));
  assert.ok(picked.address.includes("Halitağa") && picked.address.includes("No: 72") && picked.address.includes("Daire: 5"), "address keeps No: 72 + Daire: 5");
  assert.equal(picked.il, "İstanbul");
  assert.equal(picked.ilce, "Kadıköy");
  assert.ok(/^34\d{3}$/.test(picked.zip || ""), "postcode filled");
  assert.ok(netRequests.some((u) => u.startsWith("https://nominatim.openstreetmap.org/")), "Nominatim queried");
  checks++;
  console.log("  [E2E PASS] 2. Address autocomplete: Nominatim-first, Halitağa/Kadıköy/İstanbul ranked first, daire:5 stripped & restored, İl/İlçe/Posta filled");

  // save identity with bare +90 mobile? mobile has real number; close modal
  await evalFn(() => document.querySelector("[data-testid=modal-close-btn]").click());
  await sleep(300);

  // 3. Ekip Google in desktop shell uses bridge, shows status + inline error
  const opened = await evalFn(() => {
    const btn = document.querySelector(".account-card.account-add");
    if (btn) { btn.click(); return "account-add"; }
    return [...document.querySelectorAll("button")].map(b => b.textContent.trim()).slice(0, 40).join(" | ");
  });
  console.log("    open add account:", opened);
  await sleep(500);
  const tabbed = await evalFn(() => {
    const t = [...document.querySelectorAll(".modal .tabs button")].find((b) => b.textContent.includes("Ekip"));
    if (t) t.click();
    return Boolean(t);
  });
  assert.equal(tabbed, true, "Ekip tab found");
  await waitForSelector("[data-testid=ekip-google-btn]");
  await evalFn(() => document.querySelector("[data-testid=ekip-google-btn]").click());
  await sleep(120);
  const busyText = await evalFn(() => document.querySelector("[data-testid=ekip-google-btn]")?.textContent || "");
  await sleep(900);
  const ekipRes = await evalFn(() => ({
    calls: window.__ekipBridgeCalls,
    popups: window.__popupCalls,
    err: document.querySelector("[data-testid=ekip-google-error]")?.textContent || "",
    firebasePopup: performance.getEntriesByType("resource").some((e) => e.name.includes("your-team-firebase-project.firebaseapp.com")),
  }));
  console.log("    ekip:", JSON.stringify({ busyText, ...ekipRes }));
  assert.equal(ekipRes.calls, 1, "desktop Ekip Google bridge called");
  assert.equal(ekipRes.popups, 0, "no raw popup");
  assert.ok(busyText.includes("bekleniyor"), "status shown while waiting");
  assert.ok(ekipRes.err.includes("iptal"), "inline error shown, got " + ekipRes.err);
  checks++;
  console.log("  [E2E PASS] 3. Desktop Ekip Merkezi > Google ile bağlan routes through system-browser bridge (no popup) and shows status + inline error");

  // 4. errors
  const realConsoleErrors = consoleErrors.filter((e) => !e.includes("google.com/s2/favicons") && !e.includes("ERR_NAME_NOT_RESOLVED"));
  assert.equal(realConsoleErrors.length, 0, "Console errors: " + JSON.stringify(realConsoleErrors));
  assert.equal(pageErrors.length, 0, "Uncaught page errors: " + JSON.stringify(pageErrors));
  checks++;
  console.log("  [E2E PASS] 4. Zero console errors & zero uncaught page errors (" + checks + "/4)");
} finally {
  if (ws) try { ws.close(); } catch {}
  chrome.kill("SIGKILL");
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows may still lock the profile */ }
}
