// Vivaldi in the desktop extension installer: found, connected and opened like the other Chromium browsers.
// Runs the real desktop/extensions.cjs against a temporary home; only Electron and process start are replaced.
// Run: tsx tests/v1259vivaldi.test.ts
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

type Row = { id: string; path: string; installed: boolean };
type Installer = {
  HOST_NAME: string;
  CHROMIUM_IDS: string[];
  CHROME_STORE_LIVE: boolean;
  CHROME_STORE_URL: string;
  detectBrowsers(): Row[];
  installExtension(id: string): Promise<{ ok: boolean; path: string; extensionsUrl: string }>;
  macHostManifests(): string[];
  registerChromiumHosts(): void;
};

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) { await fn(); passed += 1; console.log(`  [PASS] ${name}`); }

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm169-vivaldi-"));
const home = path.join(root, "home");
const local = path.join(root, "local");
const pf = path.join(root, "pf");
const pf86 = path.join(root, "pf86");
Object.assign(process.env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: local, PROGRAMFILES: pf, "PROGRAMFILES(X86)": pf86 });

const started: { file: string; args: string[] }[] = [];
childProcess.spawn = ((file: string, args: string[]) => { started.push({ file, args }); return { unref() {} }; }) as unknown as typeof childProcess.spawn;

const loader = Module as unknown as { _load(request: string, ...rest: unknown[]): unknown };
const load = loader._load;
loader._load = function (request, ...rest) {
  if (request === "electron") return { app: { isPackaged: false }, clipboard: { writeText() {} }, shell: { openPath: async () => "" } };
  return load.call(this, request, ...rest);
};

// macOS applications have a fixed place, so only that one path is answered by the test.
const MAC_APP = "/Applications/Vivaldi.app";
const exists = fs.existsSync;
fs.existsSync = (file) => (String(file).startsWith("/Applications/") ? file === MAC_APP : exists(file));

const installer = createRequire(import.meta.url)("../desktop/extensions.cjs") as Installer;
const platform = (value: string) => Object.defineProperty(process, "platform", { value });
const vivaldi = () => installer.detectBrowsers().find((row) => row.id === "vivaldi");
const registryKeys = () => started.filter((s) => s.file === "reg").map((s) => s.args[1]);
const origins = (file: string) => JSON.parse(fs.readFileSync(file, "utf8")).allowed_origins;
const expectedOrigins = installer.CHROMIUM_IDS.map((id) => `chrome-extension://${id}/`);
// With the store switch on, Vivaldi gets the Chrome Web Store page; otherwise the bundled copy and its own page.
const PAGE = installer.CHROME_STORE_LIVE ? installer.CHROME_STORE_URL : "vivaldi://extensions";
// Vivaldi for Windows has no key of its own: like Chromium, it reads Chrome's.
const WIN_KEY = `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${installer.HOST_NAME}`;

async function main() {
  try {
    await check("1. Windows: found in the per-user and both all-users folders, not reported when missing", () => {
      platform("win32");
      assert.equal(vivaldi()?.installed, false);
      for (const base of [local, pf, pf86]) {
        const exe = path.join(base, "Vivaldi", "Application", "vivaldi.exe");
        fs.mkdirSync(path.dirname(exe), { recursive: true });
        fs.writeFileSync(exe, "");
        assert.equal(vivaldi()?.path, exe);
        assert.equal(vivaldi()?.installed, true);
        fs.rmSync(path.join(base, "Vivaldi"), { recursive: true });
      }
    });

    await check("2. Windows: start-up and install both register the host where Vivaldi reads it, and open its page", async () => {
      const exe = path.join(local, "Vivaldi", "Application", "vivaldi.exe");
      fs.mkdirSync(path.dirname(exe), { recursive: true });
      fs.writeFileSync(exe, "");
      installer.registerChromiumHosts();
      assert.deepEqual(registryKeys(), [WIN_KEY]);
      started.length = 0;
      const result = await installer.installExtension("vivaldi");
      assert.equal(result.ok, true);
      assert.deepEqual(registryKeys(), [WIN_KEY]);
      assert.deepEqual(origins(started[0].args[started[0].args.indexOf("/d") + 1]), expectedOrigins);
      assert.deepEqual(started.at(-1), { file: exe, args: [PAGE] });
      if (!installer.CHROME_STORE_LIVE) assert.ok(exists(path.join(result.path, "manifest.json")));
    });

    await check("3. macOS: found, host manifest written to Vivaldi's folder and kept fresh, page opened", async () => {
      platform("darwin");
      started.length = 0;
      assert.equal(vivaldi()?.installed, true);
      const result = await installer.installExtension("vivaldi");
      assert.equal(result.ok, true);
      const file = path.join(home, "Library", "Application Support", "Vivaldi", "NativeMessagingHosts", `${installer.HOST_NAME}.json`);
      assert.deepEqual(origins(file), expectedOrigins);
      assert.ok(installer.macHostManifests().includes(file));
      assert.deepEqual(started, [{ file: "open", args: ["-a", MAC_APP, PAGE] }]);
    });
  } finally {
    fs.existsSync = exists;
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`v1259vivaldi: ${passed}/3 passed`);
}

main().catch((error) => { console.error(error); process.exit(1); });
