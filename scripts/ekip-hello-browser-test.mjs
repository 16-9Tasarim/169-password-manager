// Real-browser check of the answer Ekip Merkezi gets — run: node scripts/ekip-hello-browser-test.mjs [chrome path]
// The pages are served by the test itself; nothing is sent to the real sites.
import path from "node:path";
import puppeteer from "puppeteer-core";
const html = `<!doctype html><html><body><script>window.got=[];addEventListener("message",e=>{if(e.data&&e.data.source==="169-password-manager")got.push(e.data)});window.ask=()=>postMessage({source:"ekip-merkezi-app",type:"PM169_HELLO"},location.origin)</script></body></html>`;
const browser = await puppeteer.launch({ executablePath: process.argv[2] || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, pipe: true, enableExtensions: [path.resolve("extensions/chromium")], args: ["--no-first-run"] });
let failed = 0;
const check = (name, ok, more = "") => { if (!ok) failed += 1; console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${ok ? "" : ` ${more}`}`); };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
try {
  const worker = await (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"), { timeout: 15000 })).worker();
  const setOpen = (open) => worker.evaluate((v) => { globalThis.fetchBridge = async () => ({ ok: true, unlocked: v }); }, open);
  async function visit(url) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (req) => void req.respond({ status: 200, contentType: "text/html", body: html }));
    await page.goto(url);
    await pause(900);
    return page;
  }
  await setOpen(false);
  const ekip = await visit("https://your-team-firebase-project.web.app/");
  let got = await ekip.evaluate(() => window.got);
  check("installed, 169 locked: announced on load", got.length > 0 && got.at(-1).open === false && /^\d+\.\d+/.test(got.at(-1).version), JSON.stringify(got));
  await setOpen(true);
  await ekip.evaluate(() => { window.got = []; window.ask(); });
  await pause(900);
  got = await ekip.evaluate(() => window.got);
  check("169 open: the answer says open", got.length > 0 && got.at(-1).open === true, JSON.stringify(got));
  check("nothing but source, type, version, open", got.every((m) => Object.keys(m).sort().join() === "open,source,type,version"), JSON.stringify(got));
  for (const url of ["https://example.com/", "https://your-team-firebase-project.web.app.example.com/", "http://your-team-firebase-project.web.app/"]) {
    const page = await visit(url);
    await page.evaluate(() => window.ask());
    await pause(700);
    check(`${url} gets no answer`, (await page.evaluate(() => window.got.length)) === 0);
  }
} finally { await browser.close(); }
console.log(failed ? `ekip-hello: ${failed} failed` : "ekip-hello: all passed");
process.exit(failed ? 1 : 0);
