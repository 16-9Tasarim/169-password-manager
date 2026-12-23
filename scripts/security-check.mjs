import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const roots = ["src", "app", "public", "desktop", "extensions", "middleware.ts"];
const banned = [/violet/i, /purple/i, /#7c3aed/i, /#8b5cf6/i];
const secretish = [/BEGIN (RSA |OPENSSH )?PRIVATE KEY/, /sk_live_/, /DATABASE_URL\s*=\s*postgres/];

async function walk(entry, files = []) {
  const stat = await readdir(entry, { withFileTypes: true }).catch(() => null);
  if (!stat) {
    files.push(entry);
    return files;
  }
  for (const item of stat) {
    if (item.name === "node_modules" || item.name === ".next") continue;
    await walk(path.join(entry, item.name), files);
  }
  return files;
}

let failed = 0;
for (const root of roots) {
  for (const file of await walk(root)) {
    if (!/\.(ts|tsx|js|cjs|css|json|md|html|svg)$/.test(file)) continue;
    const text = await readFile(file, "utf8");
    for (const rule of banned) {
      if (rule.test(text)) {
        console.error(`banned color token in ${file}`);
        failed++;
      }
    }
    for (const rule of secretish) {
      if (rule.test(text)) {
        console.error(`possible secret in ${file}`);
        failed++;
      }
    }
  }
}
if (failed) process.exit(1);
console.log("security-check ok");
