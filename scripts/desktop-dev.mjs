import { spawn } from "node:child_process";

const electron = spawn("npx", ["electron", "desktop/main.cjs"], {
  stdio: "inherit",
  env: { ...process.env, ELECTRON_START_URL: process.env.ELECTRON_START_URL || "http://127.0.0.1:3000" },
  shell: process.platform === "win32",
});
electron.on("exit", (code) => process.exit(code ?? 0));
