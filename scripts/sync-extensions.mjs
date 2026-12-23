import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";

const source = path.join("extensions", "chromium");
const skip = new Set(["manifest.json"]);

async function copyTree(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (skip.has(entry.name) && from === source) continue;
    const nextFrom = path.join(from, entry.name);
    const nextTo = path.join(to, entry.name);
    if (entry.isDirectory()) await copyTree(nextFrom, nextTo);
    else await copyFile(nextFrom, nextTo);
  }
}

for (const target of ["firefox", "safari"]) {
  await copyTree(source, path.join("extensions", target));
}
console.log("extensions synced");
