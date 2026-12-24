// v1.2.55: the web site's Content-Security-Policy lists the SHA-256 of every inline <script> the static export ships.
// When a CSP carries hashes, current browsers ignore 'unsafe-inline' for scripts, so only our own inline scripts run —
// a script slipped into a page would not. 'unsafe-inline' stays only as the fallback for very old browsers (CSP 1).
// Run after `next build` (build-firebase.mjs calls it); rewrites the script-src of firebase.json in place.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = process.argv[2] || process.cwd();
const outDir = path.join(root, "out");
const firebaseJson = path.join(root, "firebase.json");

function htmlFiles(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) found.push(...htmlFiles(full));
    else if (name.endsWith(".html")) found.push(full);
  }
  return found;
}

export function inlineScriptHashes(html) {
  const hashes = new Set();
  const re = /<script(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1]?.toLowerCase() || "";
    if (type && !["text/javascript", "module", "application/javascript"].includes(type)) continue; // data blocks never run
    hashes.add(`'sha256-${createHash("sha256").update(m[2], "utf8").digest("base64")}'`);
  }
  return hashes;
}

export function withScriptHashes(csp, hashes) {
  return csp.replace(/script-src([^;]*)/, (_all, list) => {
    const kept = list.trim().split(/\s+/).filter((token) => token && !token.startsWith("'sha256-"));
    return `script-src ${[...kept, ...[...hashes].sort()].join(" ")}`;
  });
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const hashes = new Set();
  for (const file of htmlFiles(outDir)) for (const h of inlineScriptHashes(readFileSync(file, "utf8"))) hashes.add(h);
  if (!hashes.size) throw new Error("csp-hashes: no inline scripts found in out/ — build first");
  const raw = readFileSync(firebaseJson, "utf8");
  const config = JSON.parse(raw);
  let changed = 0;
  for (const block of config.hosting.headers || []) {
    for (const header of block.headers || []) {
      if (header.key !== "Content-Security-Policy") continue;
      const next = withScriptHashes(header.value, hashes);
      if (next !== header.value) { header.value = next; changed++; }
    }
  }
  if (changed) writeFileSync(firebaseJson, `${JSON.stringify(config, null, 2)}\n`);
  const csp = config.hosting.headers.flatMap((b) => b.headers || []).find((h) => h.key === "Content-Security-Policy")?.value || "";
  console.log(`csp-hashes: ${hashes.size} inline script hash(es); CSP ${csp.length} chars; firebase.json ${changed ? "updated" : "unchanged"}`);
}
