// Real-browser check of the v1.2.60 extension window (closed, locked, open, add, search) with a stubbed app.
// Run: node scripts/popup-browser-test.mjs [chrome path]. Firefox and Safari ship the same popup.js / background.js.
import path from "node:path";
import puppeteer from "puppeteer-core";
const browser = await puppeteer.launch({ executablePath: process.argv[2] || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, pipe: true, enableExtensions: [path.resolve("extensions/chromium")], args: ["--use-mock-keychain"] });
let failed = 0;
const check = (name, ok, more = "") => { if (!ok) failed += 1; console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${ok ? "" : ` ${more}`}`); };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
try {
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"), { timeout: 15000 });
  const worker = await target.worker();
  const app = (mode) => worker.evaluate((m) => {
    globalThis.calls = globalThis.calls || [];
    globalThis.checkDesktopStatus = async () => ({ running: m !== "closed", unlocked: m === "open", appVersion: "1.2.61" });
    globalThis.activeTab = async () => ({ id: 1, url: "https://ornek.test/giris", title: "Örnek" });
    globalThis.fetchBridge = async (action, options) => {
      const body = options && options.body ? JSON.parse(options.body) : {};
      globalThis.calls.push([action, body]);
      if (action === "entries-for-origin") return { ok: true, entries: [{ id: "a1", name: "<b>Örnek</b>", user: "ada", pass: "gizli-sifre", hasTotp: true }], vaults: [{ id: "k", label: "Kişisel" }, { id: "o", label: "Ofis", locked: true }], suggest: "k" };
      if (action === "search-entries") return { ok: true, entries: [{ id: "b2", name: "Banka", user: "ada2", hasPass: true }] };
      if (action === "copy-secret") return { ok: true, clearsIn: 30 };
      return { ok: true, unlocked: m === "open" };
    };
  }, mode);
  const errors = [];
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  const url = target.url().replace("background.js", "popup.html");
  const visible = (id) => page.$eval(`#${id}`, (e) => !e.hidden && e.offsetHeight > 0);
  await app("closed"); await page.goto(url); await pause(500);
  check("app closed: only the open-the-app card", await visible("vClosed") && !(await visible("vOpen")) && !(await visible("vLocked")));
  await app("locked"); await pause(1900);
  check("locked: the window follows the app by itself", await visible("vLocked") && !(await visible("vOpen")));
  await app("open"); await pause(1900);
  check("open: the site's login is listed", await visible("vOpen") && (await page.$eval("#matches", (e) => e.innerText)).includes("ada"));
  const html = await page.content();
  check("the password never reaches the window", !html.includes("gizli-sifre"));
  check("record names are text, not HTML", (await page.$$("#matches b b")).length === 0 && html.includes("&lt;b&gt;"));
  await page.type("#search", "ban"); await pause(500);
  const results = await page.$eval("#results", (e) => e.innerText);
  check("search shows results", results.includes("Banka"), results);
  check("a record of another site has no Fill button", (await page.$$("#results .fill")).length === 0);
  await page.click("#addBtn"); await pause(100);
  await page.type("#aUser", "yeni"); await page.type("#aPass", "p4ss"); await page.click("#saveLogin"); await pause(300);
  const saved = await worker.evaluate(() => globalThis.calls.find((c) => c[0] === "save-credential"));
  check("Add saves a login to the chosen vault", saved && saved[1].username === "yeni" && saved[1].password === "p4ss" && saved[1].account === "k", JSON.stringify(saved));
  await page.click("#addBtn"); await page.click("#tabNote"); await page.type("#nText", "deneme notu"); await page.click("#saveNote"); await pause(300);
  const note = await worker.evaluate(() => globalThis.calls.find((c) => c[0] === "save-note"));
  check("Add saves a note", note && note[1].text === "deneme notu", JSON.stringify(note));
  if (process.env.SHOT) { await page.setViewport({ width: 380, height: 560 }); await page.screenshot({ path: process.env.SHOT }); }
  await page.click("#advanced"); await pause(600);
  check("Advanced opens the old window", page.url().endsWith("classic.html"));
  check("no page errors", errors.length === 0, errors.join(" | "));
} finally { await browser.close(); }
console.log(failed ? `${failed} FAILED` : "popup: all passed");
process.exit(failed ? 1 : 0);
