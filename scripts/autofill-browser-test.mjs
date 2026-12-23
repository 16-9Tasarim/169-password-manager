import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = path.resolve("extensions/chromium");
const pages = {
  "/login": `<!doctype html><html lang="tr"><body>
    <form id="login">
      <label>E-posta <input id="user" name="email" autocomplete="username" /></label>
      <label>Şifre <input id="pass" name="password" type="password" autocomplete="current-password" /></label>
    </form>
    <script>
      const user = document.getElementById("user");
      const pass = document.getElementById("pass");
      const state = { user: "", pass: "" };
      for (const [el, key] of [[user, "user"], [pass, "pass"]]) {
        let last = el.value;
        el._valueTracker = { setValue(v) { last = String(v); }, getValue() { return last; } };
        el.addEventListener("input", () => { state[key] = el.value; last = el.value; });
      }
      setInterval(() => {
        if (user.value !== state.user) user.value = state.user;
        if (pass.value !== state.pass) pass.value = state.pass;
      }, 40);
      window.__state = state;
    </script>
  </body></html>`,
  "/step": `<!doctype html><html lang="en"><body>
    <form id="step1"><label>Email <input id="email" name="email" type="email" autocomplete="username" /></label>
    <button id="next" type="button">Next</button></form>
    <div id="mount"></div>
    <script>
      document.getElementById("next").onclick = () => {
        document.getElementById("step1").remove();
        const form = document.createElement("form");
        form.innerHTML = '<label>Password <input id="pass" type="password" autocomplete="current-password" /></label>';
        document.getElementById("mount").appendChild(form);
      };
    </script>
  </body></html>`,
  "/tr": `<!doctype html><html lang="tr"><head><meta http-equiv="content-language" content="tr"></head><body>
    <form id="addr">
      <label>Adres <input id="address1" name="address" autocomplete="street-address" /></label>
      <label>İl <select id="city" name="city"><option value="">Seçin</option><option>İstanbul</option><option>Ankara</option></select></label>
      <label>İlçe <input id="state" name="district" /></label>
      <label>Ülke <select id="country" name="country"><option value="">Seçin</option><option>Türkiye</option><option>Almanya</option></select></label>
      <label>Posta kodu <input id="zip" name="postal" autocomplete="postal-code" /></label>
      <label>Telefon <input id="phone" name="phone" type="tel" autocomplete="tel" /></label>
    </form>
  </body></html>`,
  "/en": `<!doctype html><html lang="en"><head><meta name="language" content="en"></head><body>
    <form id="addr">
      <label>Address <input id="address1" name="address" autocomplete="street-address" /></label>
      <label>City <select id="city" name="city"><option value="">Choose</option><option>Istanbul</option><option>Ankara</option></select></label>
      <label>State <input id="state" name="state" /></label>
      <label>Country <select id="country" name="country"><option value="">Choose</option><option>Turkey</option><option>Germany</option></select></label>
      <label>ZIP <input id="zip" name="zip" autocomplete="postal-code" /></label>
      <label>Phone <input id="phone" name="phone" type="tel" autocomplete="tel" /></label>
    </form>
  </body></html>`,
  "/mutate": `<!doctype html><html lang="en"><body style="height:2400px">
    <div id="box"></div>
    <button id="add" type="button">add</button>
    <script>
      function field(id) {
        const input = document.createElement("input");
        input.id = id; input.name = "email"; input.autocomplete = "username";
        document.getElementById("box").appendChild(input);
      }
      field("a"); field("b");
      document.getElementById("add").onclick = () => field("c" + Date.now());
    </script>
  </body></html>`,
};

const profiles = {
  locked: false,
  prefs: { autofillConfirm: "instant", autofillAll: true, fieldIcon: true },
  logins: [{ name: "Posta", username: "ada@example.com", password: "S3cret-Login!", bioConfirm: false, autoLogin: true }],
  identities: [{
    name: "Ev kimliği",
    tr: { firstName: "Ada", lastName: "Yılmaz", email: "ada@example.com", phone: "5551112233", address1: "Bağdat Caddesi 10", city: "İstanbul", state: "Kadıköy", zip: "34710", country: "Türkiye", company: "Örnek Şirket", jobTitle: "Tasarımcı" },
    en: { firstName: "Ada", lastName: "Yilmaz", email: "ada@example.com", phone: "5551112233", address1: "Bagdat Caddesi 10", city: "Istanbul", state: "Kadikoy", zip: "34710", country: "Turkey", company: "Ornek Sirket", jobTitle: "Designer" },
  }],
  cards: [{ name: "Kart", number: "4111111111111111", holder: "ADA YILMAZ", expiry: "12/28", cvv: "123" }],
};

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

const server = createServer((req, res) => {
  const html = pages[req.url || ""] || "<!doctype html><title>missing</title>";
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const origin = `http://127.0.0.1:${port}`;

const chromeForTesting = "/tmp/chrome-for-testing/chrome/linux-159.0.8154.112/chrome-linux64/chrome";
const browser = await puppeteer.launch({
  executablePath: chromeForTesting,
  headless: true,
  enableExtensions: true,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    "--no-sandbox",
    "--disable-gpu",
    `--disable-extensions-except=${root}`,
    `--load-extension=${root}`,
  ],
});

const errors = [];
async function extensionWorker() {
  const target = await browser.waitForTarget((item) => item.type() === "service_worker" && item.url().includes("chrome-extension://"), { timeout: 15000 });
  return target.worker();
}

async function open(pathname) {
  const page = await browser.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto(origin + pathname, { waitUntil: "domcontentloaded" });
  const worker = await extensionWorker();
  await worker.evaluate(async (payload) => {
    await chrome.storage.session.set({ testProfiles: payload });
  }, profiles);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const host = document.getElementById("pm169-autofill-root");
    return host && host.shadowRoot && host.shadowRoot.querySelectorAll(".icon").length > 0;
  }, { timeout: 8000 });
  return page;
}

async function shadowInfo(page) {
  return page.evaluate(() => {
    const host = document.getElementById("pm169-autofill-root");
    const icons = host?.shadowRoot ? [...host.shadowRoot.querySelectorAll(".icon")] : [];
    const pop = host?.shadowRoot?.querySelector(".pop");
    const langs = pop ? [...pop.querySelectorAll(".langs button")].map((button) => ({ lang: button.dataset.lang, on: button.classList.contains("on") })) : [];
    const rows = pop ? [...pop.querySelectorAll(".row")].map((row) => row.textContent) : [];
    return { icons: icons.length, langs, rows, text: pop ? pop.textContent : "" };
  });
}

async function openPopover(page, selector) {
  await page.click(selector);
  await page.waitForFunction(() => Boolean(document.getElementById("pm169-autofill-root")?.shadowRoot?.querySelector(".pop")), { timeout: 5000 });
}

async function clickLang(page, lang) {
  await page.evaluate((next) => {
    const button = document.getElementById("pm169-autofill-root").shadowRoot.querySelector(`.langs button[data-lang="${next}"]`);
    button.click();
  }, lang);
  await page.waitForFunction((next) => {
    const button = document.getElementById("pm169-autofill-root").shadowRoot.querySelector(`.langs button[data-lang="${next}"]`);
    return button && button.classList.contains("on");
  }, {}, lang);
}

async function clickRow(page, kind) {
  await page.evaluate((type) => {
    const row = document.getElementById("pm169-autofill-root").shadowRoot.querySelector(`.row[data-kind="${type}"]`);
    row.click();
  }, kind);
}

try {
  const login = await open("/login");
  await openPopover(login, "#user");
  await clickRow(login, "login");
  await login.waitForFunction(() => document.getElementById("user").value === "ada@example.com" && document.getElementById("pass").value === "S3cret-Login!");
  await new Promise((resolve) => setTimeout(resolve, 120));
  const kept = await login.evaluate(() => ({ user: document.getElementById("user").value, pass: document.getElementById("pass").value, state: window.__state }));
  assert(kept.user === "ada@example.com" && kept.pass === "S3cret-Login!", "controlled login reset the filled values");
  assert(kept.state.user === "ada@example.com" && kept.state.pass === "S3cret-Login!", "controlled login state did not accept native input events");
  await login.close();

  const step = await open("/step");
  await openPopover(step, "#email");
  await clickRow(step, "login");
  await step.waitForFunction(() => document.getElementById("email").value === "ada@example.com");
  await step.click("#next");
  await step.waitForSelector("#pass");
  await step.waitForFunction(() => document.getElementById("pass") && document.getElementById("pass").value === "S3cret-Login!", { timeout: 5000 });
  await step.close();

  const tr = await open("/tr");
  await openPopover(tr, "#address1");
  let info = await shadowInfo(tr);
  assert(info.langs.find((row) => row.lang === "tr")?.on, "Turkish page did not preselect TR");
  assert(info.text.includes("Bağdat Caddesi 10") && info.text.includes("İstanbul"), "Turkish preview missing TR values");
  await clickRow(tr, "identity");
  await tr.waitForFunction(() => document.getElementById("address1").value === "Bağdat Caddesi 10" && document.getElementById("city").value === "İstanbul" && document.getElementById("country").value === "Türkiye");
  await openPopover(tr, "#address1");
  await clickLang(tr, "en");
  info = await shadowInfo(tr);
  assert(info.text.includes("Bagdat Caddesi 10") && info.text.includes("Istanbul") && info.text.includes("Turkey"), "EN preview missing transliterated values");
  await clickRow(tr, "identity");
  await tr.waitForFunction(() => document.getElementById("address1").value === "Bagdat Caddesi 10" && document.getElementById("city").value === "İstanbul" && document.getElementById("country").value === "Türkiye" && document.getElementById("state").value === "Kadikoy");
  await tr.close();

  const en = await open("/en");
  await openPopover(en, "#address1");
  info = await shadowInfo(en);
  assert(info.langs.find((row) => row.lang === "en")?.on, "English page did not preselect EN");
  assert(info.text.includes("Bagdat Caddesi 10") && info.text.includes("Turkey"), "English preview missing EN values");
  await clickRow(en, "identity");
  await en.waitForFunction(() => document.getElementById("address1").value === "Bagdat Caddesi 10" && document.getElementById("city").value === "Istanbul" && document.getElementById("country").value === "Turkey");
  await openPopover(en, "#address1");
  await clickLang(en, "tr");
  await clickRow(en, "identity");
  await en.waitForFunction(() => document.getElementById("address1").value === "Bağdat Caddesi 10" && document.getElementById("city").value === "Istanbul" && document.getElementById("country").value === "Turkey" && document.getElementById("state").value === "Kadıköy");
  await en.close();

  const mutate = await open("/mutate");
  const before = await shadowInfo(mutate);
  await mutate.evaluate(() => window.scrollTo(0, 800));
  await mutate.focus("#a");
  await mutate.keyboard.press("Escape");
  await mutate.click("#add");
  await mutate.evaluate(() => {
    document.getElementById("b").remove();
    const modal = document.createElement("div");
    modal.innerHTML = '<label>Email <input id="modal-email" name="email" autocomplete="username" /></label>';
    document.body.appendChild(modal);
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const after = await mutate.evaluate(() => {
    const host = document.getElementById("pm169-autofill-root");
    const icons = [...host.shadowRoot.querySelectorAll(".icon")];
    const inputs = [...document.querySelectorAll("input")].filter((el) => el.offsetParent !== null || el.getClientRects().length);
    return { icons: icons.length, inputs: inputs.length, hosts: document.querySelectorAll("#pm169-autofill-root").length };
  });
  assert(after.hosts === 1, "duplicate autofill roots");
  assert(after.icons === after.inputs, `icon count ${after.icons} != visible inputs ${after.inputs}`);
  assert(before.icons >= 2, "initial icons missing");
  await mutate.close();

  const realErrors = errors.filter((text) => !/favicon|Download the React DevTools/i.test(text));
  assert(realErrors.length === 0, `console errors: ${realErrors.join(" | ")}`);
  await mkdir("/opt/cursor/artifacts", { recursive: true });
  await writeFile("/opt/cursor/artifacts/autofill-browser-test.json", JSON.stringify({ ok: true, origin }, null, 2));
  console.log("autofill browser tests passed");
} finally {
  await browser.close();
  server.close();
}
