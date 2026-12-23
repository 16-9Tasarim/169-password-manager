// Real-browser check of the "password changed" question — run: node scripts/save-prompt-browser-test.mjs [chrome path]
import { createServer } from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
const form = (fields, action = "/home") => `<!doctype html><html><body><form action="${action}" method="get">${fields}<button id="go">Gönder</button></form></body></html>`;
const user = (v = "ada") => `<label>E-posta <input name="email" autocomplete="username" value="${v}"></label>`;
const box = (label, v, ac = "") => `<label>${label} <input type="password" value="${v}" autocomplete="${ac}"></label>`;
const pages = {
  "/change": form(box("Mevcut şifre", "eski") + box("Yeni şifre", "yeni") + box("Yeni şifre tekrar", "yeni")),
  "/changeplain": form(box("A", "eski") + box("B", "yeni") + box("C", "yeni")),
  "/login": form(user() + box("Şifre", "yeni")),
  "/same": form(user() + box("Şifre", "eski")),
  "/newuser": form(user("baska") + box("Şifre", "x1")),
  "/failed": form(user() + box("Şifre", "yanlis"), "/same"),
  "/spa": `<!doctype html><html><body><div>${user()}${box("Şifre", "yeni")}<button id="go" type="button">Giriş yap</button></div></body></html>`,
  "/home": "<!doctype html><html><body><h1>Hoş geldin</h1></body></html>",
};
const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(pages[req.url.split("?")[0]] || ""); });
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const root = path.resolve("extensions/chromium");
const browser = await puppeteer.launch({ executablePath: process.argv[2] || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, pipe: true, enableExtensions: [root], args: ["--no-first-run"] });
let failed = 0;
try {
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"), { timeout: 15000 });
  const worker = await target.worker();
  const setup = (entries) => worker.evaluate((list) => {
    globalThis.saved = [];
    globalThis.fetchBridge = async (action, options) => {
      const name = String(action).replace(/^\//, "");
      if (name === "entries-for-origin") return { ok: true, unlocked: true, entries: list };
      if (name === "save-credential") { globalThis.saved.push(JSON.parse(options.body)); return { ok: true }; }
      return { ok: true, unlocked: true, codes: [] };
    };
  }, entries);
  const ada = { id: "1", name: "Site", user: "ada", pass: "eski" };
  const can = { id: "2", name: "Site 2", user: "can", pass: "baska" };
  const banner = (page) => page.evaluate(() => document.querySelector('[data-pm169="save"]')?.shadowRoot?.querySelector(".card")?.textContent || "");
  async function run(name, url, entries, want) {
    await setup(entries);
    const page = await browser.newPage();
    await page.goto(origin + url);
    await new Promise((done) => setTimeout(done, 500));
    await page.click("#go");
    await new Promise((done) => setTimeout(done, 2600));
    const text = await banner(page);
    let saved = null;
    if (want && text) {
      await page.evaluate(() => { const b = [...document.querySelector('[data-pm169="save"]').shadowRoot.querySelectorAll(".acts button")].find((x) => /güncelle|update|kaydet|save/i.test(x.textContent)); b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); b.click(); });
      await new Promise((done) => setTimeout(done, 500));
      saved = (await worker.evaluate(() => globalThis.saved))[0] || null;
    }
    const ok = want ? Boolean(saved && saved.username === want.user && saved.password === want.pass) : !text;
    if (!ok) failed += 1;
    console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${ok ? "" : ` — banner="${text.slice(0, 120)}" saved=${JSON.stringify(saved)}`}`);
    await page.close();
  }
  await run("change page: the new password is offered after the page moves on", "/change", [ada], { user: "ada", pass: "yeni" });
  await run("change page without labels", "/changeplain", [ada], { user: "ada", pass: "yeni" });
  await run("change page, two accounts: the old password picks the right one", "/change", [can, ada], { user: "ada", pass: "yeni" });
  await run("change page, two accounts, unknown old password: no guess", "/change", [can, { ...ada, pass: "bilinmeyen" }], null);
  await run("sign-in with a new password", "/login", [ada], { user: "ada", pass: "yeni" });
  await run("sign-in with the saved password stays silent", "/same", [ada], null);
  await run("a new user name is offered as a new record", "/newuser", [ada], { user: "baska", pass: "x1" });
  await run("failed sign-in is not offered", "/failed", [ada], null);
  await run("sign-in button without a form", "/spa", [ada], { user: "ada", pass: "yeni" });
} finally { await browser.close(); server.close(); }
console.log(failed ? `save-prompt: ${failed} failed` : "save-prompt: all passed");
process.exit(failed ? 1 : 0);
