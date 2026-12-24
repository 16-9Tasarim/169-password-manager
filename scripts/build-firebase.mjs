import { rename, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const apiDir = path.join(root, "app", "api");
const apiHold = path.join(root, "app", "_api_hold");
const middleware = path.join(root, "middleware.ts");
const middlewareHold = path.join(root, "middleware.hold.ts");

async function hold(from, to) {
  await rename(from, to).catch(() => undefined);
}

async function restore(from, to) {
  await rename(from, to).catch(() => undefined);
}

const ocr = spawnSync("node", ["scripts/copy-ocr.mjs"], { cwd: root, stdio: "inherit" });
if (ocr.status !== 0) process.exit(ocr.status || 1);
// v1.2.46: extension site matching = the phones' (src/client/siteMatch.ts), regenerated before every sync.
const siteMatchJs = spawnSync("node", ["scripts/build-ext-sitematch.mjs"], { cwd: root, stdio: "inherit" });
if (siteMatchJs.status !== 0) throw new Error("build-ext-sitematch failed");
const packed = spawnSync("node", ["scripts/sync-extensions.mjs"], { cwd: root, stdio: "inherit" });
if (packed.status !== 0) process.exit(packed.status || 1);
const zipped = spawnSync("node", ["scripts/pack-extensions.mjs"], { cwd: root, stdio: "inherit" });
if (zipped.status !== 0) process.exit(zipped.status || 1);
const meta = spawnSync("node", ["scripts/write-update-meta.mjs"], { cwd: root, stdio: "inherit" });
if (meta.status !== 0) process.exit(meta.status || 1);
await rm(path.join(root, "out"), { recursive: true, force: true });
await hold(apiDir, apiHold);
await hold(middleware, middlewareHold);
const built = spawnSync("npx", ["next", "build"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32", // v1.2.7: npx is npx.cmd on Windows
  env: { ...process.env, FIREBASE_STATIC: "1" },
});
await restore(apiHold, apiDir);
await restore(middlewareHold, middleware);
if (built.status !== 0) process.exit(built.status || 1);
// v1.2.55: the CSP lists the hashes of exactly the inline scripts this build ships (scripts/csp-hashes.mjs).
const csp = spawnSync("node", ["scripts/csp-hashes.mjs", root], { cwd: root, stdio: "inherit" });
if (csp.status !== 0) process.exit(csp.status || 1);
