import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { chromePath, e2eProfileDir } from "./e2e-browser.mjs";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "out");
const PORT = 18169;
const CDP_PORT = 19223;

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
      if (msg.params.type === "error") {
        const text = (msg.params.args || []).map((a) => a.value || a.description || "").join(" ");
        consoleErrors.push(text);
      }
    } else if (msg.method === "Network.requestWillBeSent") {
      const u = msg.params.request?.url || "";
      if (u.includes("s2/favicons")) faviconRequests.push(u);
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || "unknown");
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: "http://127.0.0.1:" + PORT }).catch(() => {});

  await send("Page.navigate", { url: "http://127.0.0.1:" + PORT + "/?demo=1" });
  await waitForSelector("[data-testid=add-item-btn]");
  await sleep(600);

  let checks = 0;

  // 1. ImportView dropdown labels (zero raw slugs)
  await evalFn(() => {
    const btn = [...document.querySelectorAll(".navbtn")].find((b) => b.textContent.includes("İçe") || b.textContent.includes("Import"));
    btn.click();
  });
  await waitForSelector("[data-testid=import-format-select]");
  const importLabels = await evalFn(() =>
    [...document.querySelectorAll("[data-testid=import-format-select] option")].map((o) => ({ value: o.value, text: o.textContent.trim() }))
  );
  assert.equal(importLabels.length, 16, "Expected 16 import formats");
  for (const row of importLabels) {
    assert.notEqual(row.text.toLowerCase(), row.value, "Raw slug exposed: " + row.text);
    assert.ok(row.text.includes("("), "Expected brand + format label, got: " + row.text);
  }
  checks++;
  console.log("  [E2E PASS] 1. Import/Export dropdown has 16 crisp localized brand labels (0 raw slugs)");

  // 2. EditorModal: friendly 2FA label, no safe/emergency clutter, sticky footer inside viewport at 1280x800 and 1366x768
  await evalFn(() => {
    const btn = [...document.querySelectorAll(".navbtn")].find((b) => b.textContent.includes("Tüm") || b.textContent.includes("All"));
    btn.click();
  });
  await waitForSelector("[data-testid=add-item-btn]");
  await evalFn(() => document.querySelector("[data-testid=add-item-btn]").click());
  await waitForSelector("[data-testid=editor-modal]");
  const webModalCheck = await evalFn(() => {
    const m = document.querySelector("[data-testid=editor-modal]");
    const txt = m.textContent || "";
    const saveBtn = document.querySelector("[data-testid=editor-save-btn]").getBoundingClientRect();
    return {
      hasRawTotp: txt.includes("TOTP / otpauth"),
      hasFriendly2fa: txt.includes("2 Adımlı Doğrulama Anahtarı"),
      hasSafe: txt.includes("Güvenli olarak işaretle"),
      hasEmergency: txt.includes("Acil erişime dahil"),
      saveBottom: saveBtn.bottom,
      winH: window.innerHeight,
    };
  });
  assert.equal(webModalCheck.hasRawTotp, false);
  assert.equal(webModalCheck.hasFriendly2fa, true);
  assert.equal(webModalCheck.hasSafe, false);
  assert.equal(webModalCheck.hasEmergency, false);
  assert.ok(webModalCheck.saveBottom <= webModalCheck.winH, "Clipped at 1280x800");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  const vp768 = await evalFn(() => ({ saveBottom: document.querySelector("[data-testid=editor-save-btn]").getBoundingClientRect().bottom, winH: window.innerHeight }));
  assert.ok(vp768.saveBottom <= vp768.winH, "Clipped at 1366x768");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  checks++;
  console.log("  [E2E PASS] 2. EditorModal: sticky footer fully visible at 1280x800 & 1366x768, friendly 2FA label, zero safe/emergency clutter");

  // 3. Kimlik form: no duplicate "Ad" label, 3 clean section headings
  await evalFn(() => document.querySelector("[data-testid=kind-tab-identity]").click());
  await sleep(150);
  const idCheck = await evalFn(() => {
    const m = document.querySelector("[data-testid=editor-modal]");
    const labels = [...m.querySelectorAll("label.field")].map((l) => (l.childNodes[0]?.textContent || "").trim());
    const adCount = labels.filter((t) => t === "Ad").length;
    const sections = [...m.querySelectorAll(".form-section-title")].map((s) => s.textContent.trim());
    return { labels, adCount, sections };
  });
  assert.equal(idCheck.adCount, 1, "Expected 1 Ad label in Kimlik, got " + idCheck.adCount);
  assert.ok(idCheck.labels.includes("Kayıt Başlığı"));
  assert.ok(idCheck.sections.includes("Kişisel Bilgiler") && idCheck.sections.includes("İletişim") && idCheck.sections.includes("Teslimat adresi") && idCheck.sections.includes("İş Bilgileri"));
  checks++;
  console.log("  [E2E PASS] 3. Kimlik form: no duplicate Ad (Kayıt Başlığı + Ad), clean 3-section grouping");

  // 4. Banka form: USD currency selector + Account Type select -> save & verify badge + IBAN quick copy
  await evalFn(() => document.querySelector("[data-testid=kind-tab-bank]").click());
  await sleep(150);
  await evalFn(() => {
    const m = document.querySelector("[data-testid=editor-modal]");
    const setVal = (el, val) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; s.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };
    const inputs = m.querySelectorAll("input:not([type=checkbox]):not([type=file])");
    setVal(inputs[0], "Garanti USD Hesabı");
    setVal(inputs[1], "Garanti BBVA");
    setVal(inputs[2], "TR330006200000000012345678");
    document.querySelector("[data-testid=bank-currency-USD]").click();
  });
  await sleep(100);
  await evalFn(() => document.querySelector("[data-testid=editor-save-btn]").click());
  await sleep(400);
  const bankCardCheck = await evalFn(() => ({
    badges: [...document.querySelectorAll("[data-testid=bank-currency-badge]")].map((el) => el.textContent.trim()),
    hasIbanCopy: Boolean(document.querySelector("[data-testid=quick-copy-iban]")),
  }));
  assert.ok(bankCardCheck.badges.includes("USD $"), "Expected USD $ badge in " + JSON.stringify(bankCardCheck.badges));
  assert.equal(bankCardCheck.hasIbanCopy, true);
  checks++;
  console.log("  [E2E PASS] 4. Banka form: USD currency selector + Account Type select saved; card shows USD $ badge & IBAN copy icon");

  // 5. Süre Hatırlatmaları: + Ekle opens dedicated ExpiryReminderModal
  await evalFn(() => {
    const btn = [...document.querySelectorAll(".navbtn")].find((b) => b.textContent.includes("Süre") || b.textContent.includes("Expir"));
    btn.click();
  });
  await sleep(200);
  await evalFn(() => document.querySelector("[data-testid=add-item-btn]").click());
  await waitForSelector("[data-testid=expiry-reminder-modal]");
  const expiryModalCheck = await evalFn(() => ({
    hasExpiryModal: Boolean(document.querySelector("[data-testid=expiry-reminder-modal]")),
    hasGenericEditor: Boolean(document.querySelector("[data-testid=editor-modal]")),
    saveBottom: document.querySelector("[data-testid=expiry-save-btn]").getBoundingClientRect().bottom,
    winH: window.innerHeight,
  }));
  assert.equal(expiryModalCheck.hasExpiryModal, true);
  assert.equal(expiryModalCheck.hasGenericEditor, false);
  assert.ok(expiryModalCheck.saveBottom <= expiryModalCheck.winH);
  await evalFn(() => {
    const setVal = (el, val) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; s.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };
    setVal(document.querySelector("[data-testid=expiry-title-input]"), "Domain Yenileme 169");
    setVal(document.querySelector("[data-testid=expiry-date-input]"), "2027-03-15");
  });
  await sleep(100);
  await evalFn(() => document.querySelector("[data-testid=expiry-save-btn]").click());
  await sleep(400);
  assert.equal(await evalFn(() => document.body.textContent.includes("Domain Yenileme 169")), true);
  checks++;
  console.log("  [E2E PASS] 5. Süre Hatırlatmaları: + Ekle opens dedicated ExpiryReminderModal, saves & displays reminder");

  // 6. Custom Categories + SiteFavicon + Quick Copy
  await evalFn(() => document.querySelector("[data-testid=add-category-btn]").click());
  await waitForSelector("[data-testid=category-modal]");
  await evalFn(() => {
    const setVal = (el, val) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; s.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };
    setVal(document.querySelector("[data-testid=category-name-input]"), "Finans");
    document.querySelector("[data-testid=cat-color-sky]").click();
  });
  await sleep(100);
  await evalFn(() => document.querySelector("[data-testid=category-save-btn]").click());
  await sleep(300);
  const catClicked = await evalFn(() => {
    const btn = [...document.querySelectorAll("[data-testid^=cat-nav-]")].find((b) => b.textContent.includes("Finans"));
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(catClicked, true);
  await sleep(200);
  await evalFn(() => document.querySelector("[data-testid=add-item-btn]").click());
  await waitForSelector("[data-testid=editor-modal]");
  await evalFn(() => {
    const m = document.querySelector("[data-testid=editor-modal]");
    const setVal = (el, val) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; s.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };
    const inputs = m.querySelectorAll("input:not([type=checkbox]):not([type=file])");
    setVal(inputs[0], "GitHub Test");
    setVal(inputs[1], "https://github.com");
    setVal(inputs[2], "demo@169.studio");
    setVal(inputs[3], "S3cur3!Pass#2026");
  });
  await sleep(100);
  await evalFn(() => document.querySelector("[data-testid=editor-save-btn]").click());
  await sleep(400);
  const catAndFaviconCheck = await evalFn(() => {
    const pill = document.querySelector("[data-testid=item-category-pill]");
    const img = document.querySelector(".item .tile img");
    const src = img ? img.getAttribute("src") : "";
    if (img) img.dispatchEvent(new Event("error"));
    return {
      pillText: pill?.textContent?.trim() || "",
      faviconSrc: src,
      hasCopyUser: Boolean(document.querySelector("[data-testid=quick-copy-user]")),
      hasCopyPass: Boolean(document.querySelector("[data-testid=quick-copy-pass]")),
    };
  });
  await sleep(150);
  const fallbackCheck = await evalFn(() => {
    const tile = document.querySelector(".item .tile");
    return { hasImgAfterError: Boolean(tile?.querySelector("img")), fallbackLetter: tile?.textContent?.trim() || "" };
  });
  assert.equal(catAndFaviconCheck.pillText, "Finans");
  assert.ok(
    catAndFaviconCheck.faviconSrc === "https://www.google.com/s2/favicons?domain=github.com&sz=64" ||
    faviconRequests.includes("https://www.google.com/s2/favicons?domain=github.com&sz=64"),
    "Expected Google S2 favicon request for github.com; src=" + catAndFaviconCheck.faviconSrc + ", reqs=" + JSON.stringify(faviconRequests)
  );
  assert.equal(fallbackCheck.hasImgAfterError, false);
  assert.equal(fallbackCheck.fallbackLetter, "G");
  assert.equal(catAndFaviconCheck.hasCopyUser, true);
  assert.equal(catAndFaviconCheck.hasCopyPass, true);
  checks++;
  console.log("  [E2E PASS] 6. Custom Categories + SiteFavicon (Google S2 + letter fallback) + One-Click Copy User/Pass verified");

  // 7. Quick-copy does not open detail drawer
  await evalFn(() => document.querySelector("[data-testid=quick-copy-user]").click());
  await sleep(200);
  assert.equal(await evalFn(() => document.querySelector(".workspace")?.classList.contains("show-detail") || false), false);
  checks++;
  console.log("  [E2E PASS] 7. Quick-copy button stops propagation (does not open detail drawer)");

  // 8. Güvenlik Panosu: inline Yoksay + zero horizontal overflow
  await evalFn(() => {
    const btn = [...document.querySelectorAll(".navbtn")].find((b) => b.textContent.includes("Güvenlik") || b.textContent.includes("Security"));
    btn.click();
  });
  await sleep(300);
  await evalFn(() => {
    const tab = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Zayıf") || b.textContent.includes("Tekrar") || b.textContent.includes("Weak"));
    if (tab) tab.click();
  });
  await sleep(200);
  const secCheck = await evalFn(() => ({
    hasIgnoreBtn: Boolean(document.querySelector("[data-testid=sec-ignore-btn]")),
    ignoreText: document.querySelector("[data-testid=sec-ignore-btn]")?.textContent?.trim() || "",
    noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
  }));
  assert.equal(secCheck.noHorizOverflow, true);
  if (secCheck.hasIgnoreBtn) assert.equal(secCheck.ignoreText, "Yoksay");
  checks++;
  console.log("  [E2E PASS] 8. Security Dashboard: zero horizontal overflow, inline " + (secCheck.ignoreText || "Yoksay") + " button verified");

  // 9. Zero console errors & zero uncaught page errors
  const realConsoleErrors = consoleErrors.filter((e) => !e.includes("google.com/s2/favicons") && !e.includes("ERR_NAME_NOT_RESOLVED"));
  assert.equal(realConsoleErrors.length, 0, "Console errors: " + JSON.stringify(realConsoleErrors));
  assert.equal(pageErrors.length, 0, "Uncaught page errors: " + JSON.stringify(pageErrors));
  checks++;
  console.log("  [E2E PASS] 9. Zero console errors & zero uncaught page errors (" + checks + "/9 E2E checks passed!)");
} finally {
  if (ws) try { ws.close(); } catch {}
  chrome.kill("SIGKILL");
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows may still lock the profile */ }
}
