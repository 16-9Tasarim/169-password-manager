import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { chromePath, e2eProfileDir } from "./e2e-browser.mjs";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "out");
const PORT = 18177;
const CDP_PORT = 19227;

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
  ".gz": "application/octet-stream",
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
  // Draws a «screenshot» on a canvas and hands it to the hidden file input, as picking a file would.
  const feed = (id, lines, flip = false) => evalFn(async ({ id, lines, flip }) => {
    const c = document.createElement("canvas"); c.width = 900; c.height = 60 + lines.length * 54;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#111";
    if (flip) { x.translate(c.width, c.height); x.rotate(Math.PI); } // upside-down photo
    lines.forEach((l, i) => { x.font = (l.startsWith("#") ? "bold 34px" : "30px") + " Arial"; x.fillText(l.replace(/^#/, ""), 30, 60 + i * 54); });
    const file = await new Promise((r) => c.toBlob((b) => r(new File([b], "shot.png", { type: "image/png" })), "image/png"));
    const inp = document.querySelector(`[data-testid=${id}-input]`); const dt = new DataTransfer(); dt.items.add(file); inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, { id, lines, flip });
  const readResult = async () => {
    await waitForSelector("[data-testid=shot-fields],[data-testid=shot-empty],.shot-error", 90000);
    return evalFn(() => ({ kind: document.querySelector("[data-testid=shot-kind]")?.value || "", error: document.querySelector(".shot-error")?.textContent || "",
      vals: Object.fromEntries([...document.querySelectorAll("[data-testid=shot-field]")].map((r) => [r.querySelector(".shot-label").textContent, r.querySelectorAll("input")[1].value])) }));
  };

  // 1. Card picture → read on the device under the real CSP (WASM worker from /ocr/), detected as a card
  await feed("shot-add", ["#Garanti BBVA Bonus", "5555 5555 5555 4444", "VALID THRU 08/27", "ADA YILMAZ", "CVV 321"]);
  const card = await readResult();
  assert.equal(card.error, "", "OCR failed: " + card.error);
  assert.equal(card.kind, "card");
  assert.equal(card.vals["Kart numarası"], "5555 5555 5555 4444");
  assert.equal(card.vals["Son kullanma"], "08/27");
  checks++;
  console.log("  [E2E PASS] 1. Card screenshot read on device under CSP → card number + expiry");

  // 2. Apply → editor opens as a card with the values; nothing was requested from outside this site
  await evalFn(() => document.querySelector("[data-testid=shot-apply]").click());
  await waitForSelector("[data-testid=editor-modal]");
  const ed = await evalFn(() => [...document.querySelectorAll("[data-testid=editor-modal] input")].map((i) => i.value));
  assert.ok(ed.includes("5555 5555 5555 4444") && ed.includes("08/27") && ed.includes("321"), JSON.stringify(ed));
  const external = await evalFn(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /ocr|tesseract|traineddata/i.test(n) && !n.startsWith(location.origin)));
  assert.deepEqual(external, [], "OCR files must come from the app itself");
  checks++;
  console.log("  [E2E PASS] 2. «Alanlara yerleştir» opens the card editor filled in; OCR files only from this site");

  // 3. In the open editor: an identity picture for a NEW blank entry switches it to an identity
  await evalFn(() => document.querySelector("[data-testid=modal-close-btn]").click());
  await sleep(300);
  await evalFn(() => document.querySelector("[data-testid=add-item-btn]").click());
  await waitForSelector("[data-testid=editor-modal]");
  await feed("shot-fill", ["#TÜRKİYE CUMHURİYETİ KİMLİK KARTI", "T.C. Kimlik No / TR Identity No", "10000000146", "Soyadı / Surname", "YILMAZ", "Adı / Given Name(s)", "ADA", "Doğum Tarihi / Date of Birth", "01.02.1990"]);
  const id = await readResult();
  assert.equal(id.kind, "identity");
  assert.equal(id.vals["T.C. kimlik no"], "10000000146");
  assert.equal(id.vals["Ad"], "Ada");
  checks++;
  console.log("  [E2E PASS] 3. Identity picture inside the editor → T.C. no, name");

  // 4. Esc closes only the preview, the editor stays open
  await pressEsc();
  await sleep(300);
  assert.equal(await evalFn(() => Boolean(document.querySelector("[data-testid=shot-modal]"))), false);
  assert.equal(await evalFn(() => Boolean(document.querySelector("[data-testid=editor-modal]"))), true);
  checks++;
  console.log("  [E2E PASS] 4. Esc closes the preview and keeps the editor");

  // 5. v1.2.24: an upside-down picture is turned and still read
  await evalFn(() => document.querySelector("[data-testid=modal-close-btn]").click());
  await sleep(300);
  await feed("shot-add", ["#Garanti BBVA Bonus", "4111 1111 1111 1111", "VALID THRU 09/28", "ADA YILMAZ"], true);
  const flipped = await readResult();
  assert.equal(flipped.kind, "card");
  assert.equal(flipped.vals["Kart numarası"], "4111 1111 1111 1111");
  await evalFn(() => document.querySelector(".shot-modal .modal-close-btn").click());
  checks++;
  console.log("  [E2E PASS] 5. Upside-down picture is turned and read (card number found)");

  // 6. v1.2.24: identity form — read the front, then the back into the SAME record; a differing value waits for the user
  await nav("Kimlikler");
  await sleep(500);
  await evalFn(() => document.querySelector("[data-testid=add-item-btn]").click());
  await waitForSelector("[data-testid=id-front]");
  await feed("id-front", ["#TÜRKİYE CUMHURİYETİ KİMLİK KARTI", "T.C. Kimlik No / TR Identity No", "10000000146", "Soyadı / Surname", "YILMAZ", "Adı / Given Name(s)", "ADA", "Doğum Tarihi / Date of Birth", "15.01.1990"]);
  await readResult();
  assert.ok(await evalFn(() => document.querySelector(".shot-side")?.textContent === "Ön yüz"));
  await evalFn(() => document.querySelector("[data-testid=shot-apply]").click());
  await sleep(400);
  await feed("id-back", ["Anne Adı / Mother's Name", "AYSE", "I<TURB12C34567<1<10000000146<<<", "9001158F3306208TUR<<<<<<<<<<<8", "YILMAZ<<ADA<NUR<<<<<<<<<<<<<<"]);
  const back = await readResult();
  assert.ok(await evalFn(() => Boolean(document.querySelector("[data-testid=shot-conflict-note]"))), "differing given name is flagged");
  assert.equal(await evalFn(() => document.querySelector("[data-testid=shot-val-firstName]")?.closest("[data-testid=shot-field]").querySelector("input[type=checkbox]").checked), false, "a differing value is not taken without asking");
  assert.equal(back.vals["Seri / belge no"], "B12C34567");
  await evalFn(() => document.querySelector("[data-testid=shot-apply]").click());
  await sleep(400);
  const form = await evalFn(() => ({ first: document.querySelector("[data-testid=editor-modal]").querySelector("input[value='Ada']") ? "Ada" : "", doc: document.querySelector("[data-testid=identity-doc-no]").value, valid: document.querySelector("[data-testid=identity-valid]").value, mother: document.querySelector("[data-testid=identity-mother]").value }));
  assert.deepEqual(form, { first: "Ada", doc: "B12C34567", valid: "2033-06-20", mother: "Ayşe" }, JSON.stringify(form)); // Turkish letter restored
  await evalFn(() => document.querySelector("[data-testid=modal-close-btn]").click());
  await sleep(300);
  checks++;
  console.log("  [E2E PASS] 6. Identity: front + back fill one record; a differing name is left for the user to choose");

  // 7. v1.2.24: lock screen opens by itself when the right password is typed (no Enter); a wrong one is not counted
  await evalFn(() => [...document.querySelectorAll("button")].find((b) => /Tümünü kilitle|Lock all/i.test(b.textContent)).click());
  await waitForSelector("input[autocomplete=current-password]");
  const typePass = (pw) => evalFn(new Function("pw", setValExpr + 'setVal(document.querySelector("input[autocomplete=current-password]"), pw);'), pw);
  await typePass("Yanlis-1234");
  await sleep(2500);
  assert.ok(await evalFn(() => Boolean(document.querySelector("input[autocomplete=current-password]"))), "wrong password keeps it locked");
  assert.equal(await evalFn(() => Boolean(document.querySelector(".lock-bio-msg.error"))), false, "no error and no counted try for a quiet check");
  await typePass("Demo1234!");
  await waitForSelector(".navbtn", 15000);
  // v1.2.25 security: after 3 wrong quiet checks it no longer opens by itself (no unlimited guessing); Enter still works
  await evalFn(() => [...document.querySelectorAll("button")].find((b) => /Tümünü kilitle|Lock all/i.test(b.textContent)).click());
  await waitForSelector("input[autocomplete=current-password]");
  for (const wrong of ["Tahmin-0001", "Tahmin-0002", "Tahmin-0003"]) { await typePass(wrong); await sleep(2500); }
  assert.match(await evalFn(() => document.querySelector("[data-testid=auto-unlock-hint]").textContent), /Enter'a bas/);
  await typePass("Demo1234!");
  await sleep(2500);
  assert.ok(await evalFn(() => Boolean(document.querySelector("input[autocomplete=current-password]"))), "no quiet unlock once the budget is used");
  await evalFn(() => document.querySelector("input[autocomplete=current-password]").closest("form").requestSubmit());
  await waitForSelector(".navbtn", 15000);
  assert.equal(await evalFn(() => Object.keys(localStorage).filter((k) => k.startsWith("pm169.quietFails.")).length), 0, "a real unlock resets the budget");
  checks++;
  console.log("  [E2E PASS] 7. Right password opens without Enter; after 3 wrong quiet checks Enter is required (no unlimited guessing)");

  const realConsoleErrors = consoleErrors.filter((e) => !e.includes("google.com/s2/favicons") && !e.includes("ERR_NAME_NOT_RESOLVED"));
  console.log("    console errors:", JSON.stringify(realConsoleErrors), "page errors:", JSON.stringify(pageErrors));
  assert.equal(realConsoleErrors.length, 0, "Console errors: " + JSON.stringify(realConsoleErrors));
  assert.equal(pageErrors.length, 0, "Uncaught page errors: " + JSON.stringify(pageErrors));
  checks++;
  console.log("  [E2E PASS] 8. Zero console errors & zero uncaught page errors (" + checks + "/8)");
} finally {
  if (ws) try { ws.close(); } catch {}
  chrome.kill("SIGKILL");
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows may still lock the profile */ }
}
// Reached only when every check passed (a failed assert throws before this line), so it never hides a failure:
// on macOS an open handle kept node alive after the run.
process.exit(0);