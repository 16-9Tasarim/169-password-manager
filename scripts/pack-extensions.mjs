import { mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const out = path.join(root, "public", "downloads");
const outStatic = path.join(root, "out", "extensions");
await mkdir(out, { recursive: true });
await mkdir(outStatic, { recursive: true });

function zipDir(source, dest, rootName) {
  const srcAbs = path.join(root, source);
  const py = [
    "import os, sys, zipfile",
    "src, dst, root_name = sys.argv[1], sys.argv[2], sys.argv[3]",
    "if os.path.exists(dst): os.remove(dst)",
    "with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:",
    "    for dirpath, _, filenames in os.walk(src):",
    "        for fn in sorted(filenames):",
    "            full = os.path.join(dirpath, fn)",
    "            rel = os.path.relpath(full, src)",
    "            zf.write(full, os.path.join(root_name, rel))",
  ].join("\n");
  const res = spawnSync("python3", ["-c", py, srcAbs, dest, rootName], { stdio: "inherit" });
  if (res.status !== 0) process.exit(res.status || 1);
}

zipDir("extensions/chromium", path.join(out, "169-chromium-extension.zip"), "169-password-manager-chromium");
zipDir("extensions/firefox", path.join(out, "169-firefox-extension.zip"), "169-password-manager-firefox");
zipDir("extensions/chromium", path.join(outStatic, "169-chromium-extension.zip"), "169-password-manager-chromium");
zipDir("extensions/firefox", path.join(outStatic, "169-firefox-extension.zip"), "169-password-manager-firefox");
console.log("extension zips ready");
