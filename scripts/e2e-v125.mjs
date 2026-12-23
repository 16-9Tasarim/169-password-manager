import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { chromePath, e2eProfileDir } from "./e2e-browser.mjs";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "out");
const PORT = 18171;
const CDP_PORT = 19225;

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
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  let checks = 0;
  await send("Page.navigate", { url: "http://127.0.0.1:" + PORT + "/?demo=1&e2e=1" });
  await waitForSelector("[data-testid=add-item-btn]");
  await sleep(800);

  const navActive = await activeNav();
  console.log("    active nav:", JSON.stringify(navActive));
  assert.ok(navActive.some((t) => t.startsWith("Favoriler")), "default view is Favoriler / Hızlı Erişim");
  const favRows = await rowNames();
  console.log("    favorites rows:", JSON.stringify(favRows));
  assert.ok(favRows.length > 0, "demo favorites listed");
  const allStarred = await evalFn(() => [...document.querySelectorAll(".listpane .item")].every((row) => row.querySelector("[data-testid=quick-star-btn]")?.getAttribute("data-starred") === "1"));
  assert.equal(allStarred, true, "every favorites row shows a filled star");
  checks++;
  console.log("  [E2E PASS] 1. Default landing view after open/unlock is Favoriler / Hızlı Erişim (only starred records)");

  assert.equal(await nav("Tüm Kayıtlar"), true);
  await sleep(300);
  const unstarred = await evalFn(() => {
    const row = [...document.querySelectorAll(".listpane .item")].find((r) => r.querySelector("[data-testid=quick-star-btn]")?.getAttribute("data-starred") === "0");
    return row ? row.querySelector(".item-meta strong").textContent.trim() : null;
  });
  assert.ok(unstarred, "found a non-favorite record");
  const starCountAll = await evalFn(() => ({ stars: document.querySelectorAll(".listpane [data-testid=quick-star-btn]").length, rows: document.querySelectorAll(".listpane .item").length }));
  assert.equal(starCountAll.stars, starCountAll.rows, "every row in Tüm Kayıtlar has a star");
  await nav("Favoriler");
  await sleep(300);
  assert.ok(!(await rowNames()).includes(unstarred), "non-favorite not in favorites");
  await search(unstarred);
  const searchRows = await rowNames();
  console.log("    search '" + unstarred + "' from favorites:", JSON.stringify(searchRows));
  assert.ok(searchRows.includes(unstarred), "search on favorites finds non-favorite record across all items");
  await clickStar(unstarred);
  assert.equal(await evalFn(() => document.querySelector(".workspace")?.classList.contains("show-detail") || false), false, "star click does not open detail");
  const toast1 = await evalFn(() => document.querySelector(".toast")?.textContent?.trim() || "");
  assert.equal(await starState(unstarred), "1", "star filled after click");
  assert.ok(toast1.includes("Favorilere eklendi"), "toast Favorilere eklendi, got " + toast1);
  await search("");
  await sleep(300);
  assert.ok((await rowNames()).includes(unstarred), "starred record now appears in Favoriler");
  await clickStar(unstarred);
  const toast2 = await evalFn(() => document.querySelector(".toast")?.textContent?.trim() || "");
  assert.ok(!(await rowNames()).includes(unstarred), "unstarring removes from Favoriler");
  assert.ok(toast2.includes("Favorilerden çıkarıldı"), "toast Favorilerden çıkarıldı, got " + toast2);
  await nav("Tüm Kayıtlar");
  await sleep(300);
  await clickStar(unstarred);
  assert.equal(await starState(unstarred), "1");
  await nav("Favoriler");
  await sleep(300);
  assert.ok((await rowNames()).includes(unstarred), "star from Tüm Kayıtlar pins to Favoriler");
  await clickStar(unstarred);
  checks++;
  console.log("  [E2E PASS] 2. Search on Favoriler searches all items; 1-click star (search results, Favoriler, Tüm Kayıtlar) adds/removes with toasts, no detail open");

  await showEkip();
  const afford = await evalFn(() => {
    const m = document.querySelector("[data-testid=ekip-vault-modal]");
    const x = m.querySelector("[data-testid=ekip-vault-close]");
    const c = m.querySelector("[data-testid=ekip-vault-cancel]");
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden"; };
    return { x: vis(x), cancel: vis(c), cancelText: c?.textContent.trim(), title: m.textContent.includes("Ekip Merkezi kasa şifresi") };
  });
  console.log("    modal:", JSON.stringify(afford));
  assert.ok(afford.title && afford.x && afford.cancel, "x and Vazgeç visible");
  assert.equal(afford.cancelText, "Vazgeç");
  await evalFn(() => document.querySelector("[data-testid=ekip-vault-cancel]").click());
  await sleep(250);
  assert.equal(await modalOpen(), false, "Vazgeç closes");
  assert.ok(await evalFn(() => Boolean(document.querySelector("[data-testid=add-item-btn]"))), "vault still shown after cancel");
  await showEkip();
  await evalFn(() => document.querySelector("[data-testid=ekip-vault-close]").click());
  await sleep(250);
  assert.equal(await modalOpen(), false, "x closes");
  await showEkip();
  await pressEsc();
  await sleep(250);
  assert.equal(await modalOpen(), false, "Esc closes");
  await showEkip();
  await evalFn(() => { const b = document.querySelector("[data-testid=ekip-vault-modal]"); b.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  await sleep(250);
  assert.equal(await modalOpen(), false, "backdrop click closes");
  assert.equal(await evalFn(() => window.__pm169E2E.pendingEkipAuthSet()), false, "pending Ekip auth cleared");
  checks++;
  console.log("  [E2E PASS] 3. Ekip Merkezi kasa şifresi modal: visible × and Vazgeç; closes on Vazgeç / × / Esc / backdrop; returns to unlocked vault");

  await evalFn(() => document.querySelector(".account-card.account-add")?.click());
  await sleep(400);
  const authX = await evalFn(() => Boolean(document.querySelector("[data-testid=auth-close]")));
  assert.equal(authX, true, "add-account modal opened with × button");
  await pressEsc();
  await sleep(250);
  assert.equal(await evalFn(() => Boolean(document.querySelector("[data-testid=auth-close]"))), false, "Esc closes add-account modal");
  checks++;
  console.log("  [E2E PASS] 4. Add-account modal has × and closes with Esc while vault is unlocked");

  const realConsoleErrors = consoleErrors.filter((e) => !e.includes("google.com/s2/favicons") && !e.includes("ERR_NAME_NOT_RESOLVED"));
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
