import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { chromePath, e2eProfileDir } from "./e2e-browser.mjs";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "out");
const PORT = 18176;
const CDP_PORT = 19226;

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


const nav = async (label) => evalFn((l) => {
  const b = [...document.querySelectorAll(".navbtn")].find((x) => x.textContent.trim().startsWith(l));
  if (b) b.click();
  return Boolean(b);
}, label);
const activeNav = () => evalFn(() => [...document.querySelectorAll(".navbtn.active")].map((b) => b.textContent.trim()));
const rowNames = () => evalFn(() => [...document.querySelectorAll(".listpane .item .item-meta strong")].map((b) => b.textContent.trim()));
const pressEsc = async () => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); };
const modalOpen = () => evalFn(() => Boolean(document.querySelector("[data-testid=ekip-vault-modal]")));
const showEkip = async () => { await evalFn(() => window.__pm169E2E.showEkipVault("ekip:office1@example.com")); await waitForSelector("[data-testid=ekip-vault-modal]"); await sleep(150); };
const starState = async (name) => evalFn((n) => {
  const row = [...document.querySelectorAll(".listpane .item")].find((r) => r.querySelector(".item-meta strong").textContent.trim() === n);
  return row ? row.querySelector("[data-testid=quick-star-btn]").getAttribute("data-starred") : null;
}, name);
const clickStar = async (name) => { await evalFn((n) => {
  const row = [...document.querySelectorAll(".listpane .item")].find((r) => r.querySelector(".item-meta strong").textContent.trim() === n);
  row.querySelector("[data-testid=quick-star-btn]").click();
}, name); await sleep(500); };
const setValExpr = 'const setVal = (el, val) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; s.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };';
const search = async (text) => { await evalFn(new Function("text", setValExpr + 'setVal(document.querySelector(".search input"), text);'), text); await sleep(350); };

const cardOpen = () => evalFn(() => Boolean(document.querySelector("[data-testid=onboarding-card]")));
const showOnboarding = async (step) => { await evalFn((s) => window.__pm169E2E.showOnboarding("office1@example.com", s), step); await waitForSelector("[data-testid=onboarding-card]"); await sleep(200); };
const setInputs = (vals) => evalFn((vals) => {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  const inputs = [...document.querySelectorAll("[data-testid=onboarding-card] input[type=password]")];
  vals.forEach((v, i) => { if (inputs[i]) { set.call(inputs[i], v); inputs[i].dispatchEvent(new Event("input", { bubbles: true })); } });
  return inputs.length;
}, vals);
const clickPrimary = () => evalFn(() => { document.querySelector("[data-testid=onboarding-card] button.primary").click(); });
try {
  const wsUrl = await waitForCdp();
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled") {
      if (msg.params.type === "error") consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || "").join(" "));
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || "unknown");
    }
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  let checks = 0;
  await send("Page.navigate", { url: "http://127.0.0.1:" + PORT + "/?demo=1&e2e=1" });
  await waitForSelector(".navbtn", 20000);
  await sleep(800);

  // 1. Create-vault screen for office Google account shows x and closes with x / Esc / Vazgec / backdrop
  await showOnboarding("create");
  const info = await evalFn(() => {
    const card = document.querySelector("[data-testid=onboarding-card]");
    const x = card.querySelector("[data-testid=onboarding-close-btn]");
    const r = x ? x.getBoundingClientRect() : null;
    return { email: card.textContent.includes("office1@example.com"), title: card.querySelector("h1")?.textContent, x: Boolean(x), visible: Boolean(r && r.width > 10 && r.height > 10), overlay: Boolean(document.querySelector(".onboarding-back")) };
  });
  console.log("    onboarding:", JSON.stringify(info));
  assert.equal(info.email, true);
  assert.equal(info.x && info.visible, true, "x button visible");
  await evalFn(() => document.querySelector("[data-testid=onboarding-close-btn]").click());
  await sleep(300);
  assert.equal(await cardOpen(), false, "x closes onboarding");
  await showOnboarding("create");
  await pressEsc();
  await sleep(300);
  assert.equal(await cardOpen(), false, "Esc closes onboarding");
  await showOnboarding("create");
  await evalFn(() => { const b = [...document.querySelectorAll("[data-testid=onboarding-card] button.ghost")].find((x) => /Vazgeç|Cancel/.test(x.textContent)); b.click(); });
  await sleep(300);
  assert.equal(await cardOpen(), false, "Cancel closes onboarding");
  if (info.overlay) {
    await showOnboarding("create");
    await evalFn(() => { const back = document.querySelector(".onboarding-back"); back.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    await sleep(300);
    assert.equal(await cardOpen(), false, "backdrop closes onboarding");
  }
  checks++;
  console.log("  [E2E PASS] 1. Google create-vault screen (office1) has visible × and closes via × / Esc / Vazgeç" + (info.overlay ? " / backdrop" : ""));

  // 2. Mismatch shows inline error in card
  await showOnboarding("create");
  await setInputs(["abcdef", "abcdeg"]);
  await clickPrimary();
  await waitForSelector("[data-testid=onboarding-error]", 5000);
  const mismatch = await evalFn(() => document.querySelector("[data-testid=onboarding-error]").textContent);
  console.log("    mismatch inline:", mismatch);
  assert.ok(mismatch.length > 3);
  assert.equal(await cardOpen(), true);
  checks++;
  console.log("  [E2E PASS] 2. Password mismatch error is shown inside the create-vault card");

  // 3. Google vault creation failure (no Google session in headless) shows a specific, non-black-box error inline, not bare generic
  await setInputs(["abcdef", "abcdef"]);
  await clickPrimary();
  await sleep(2500);
  const err = await evalFn(() => document.querySelector("[data-testid=onboarding-error]")?.textContent || "");
  const toasts = await evalFn(() => [...document.querySelectorAll(".toast")].map((t) => t.textContent.trim()));
  console.log("    failure inline:", err, "toasts:", JSON.stringify(toasts));
  assert.ok(err.length > 3, "inline error shown");
  assert.notEqual(err.trim(), "İşlem tamamlanamadı.", "error must not be bare generic");
  assert.equal(await cardOpen(), true, "card stays open so user can retry or cancel");
  await pressEsc();
  await sleep(300);
  assert.equal(await cardOpen(), false, "Esc closes after failure");
  checks++;
  console.log("  [E2E PASS] 3. Google create-vault failure shows specific error inline (" + err + ") and screen can be dismissed");

  // 4. Unlock step also closable
  await showOnboarding("unlock");
  assert.equal(await evalFn(() => Boolean(document.querySelector("[data-testid=onboarding-close-btn]"))), true);
  await pressEsc();
  await sleep(300);
  assert.equal(await cardOpen(), false);
  checks++;
  console.log("  [E2E PASS] 4. Google unlock screen has × and closes with Esc");

  const realConsoleErrors = consoleErrors.filter((e) => !e.includes("google.com/s2/favicons") && !e.includes("ERR_NAME_NOT_RESOLVED") && !e.includes("password provider link skipped"));
  console.log("    console errors:", JSON.stringify(realConsoleErrors), "page errors:", JSON.stringify(pageErrors));
  assert.equal(realConsoleErrors.length, 0, "Console errors: " + JSON.stringify(realConsoleErrors));
  assert.equal(pageErrors.length, 0, "Uncaught page errors: " + JSON.stringify(pageErrors));
  checks++;
  console.log("  [E2E PASS] 5. Zero console errors & zero uncaught page errors (" + checks + "/5)");
} finally {
  if (ws) try { ws.close(); } catch {}
  chrome.kill("SIGKILL");
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows may still lock the profile */ }
}
