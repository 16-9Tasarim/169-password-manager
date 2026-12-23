// v1.2.7 — renders the real brand icons from SVG with Electron (no placeholder art).
// Run: npx electron scripts/render-icons.cjs
// Writes: desktop/build/icon.png (512), desktop/build/tray-unlocked(.png|@2x.png), tray-locked(.png|@2x.png),
//         public/icons/icon-512.png, public/icons/icon-192.png
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const SHIELD = "M64 10 110 28v34c0 30-19 49-46 58C37 111 18 92 18 62V28L64 10Z";

const appIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#121821"/><stop offset="1" stop-color="#07090d"/></linearGradient>
    <linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#059669"/></linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <g transform="translate(14 10) scale(0.78)">
    <path d="${SHIELD}" fill="url(#sh)"/>
    <path d="${SHIELD}" fill="none" stroke="#a7f3d0" stroke-opacity=".35" stroke-width="3"/>
    <circle cx="64" cy="56" r="13" fill="#0a0d12"/>
    <path d="M57 62h14l4 30H53z" fill="#0a0d12"/>
  </g>
  <text x="64" y="121" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="800" fill="#10b981" letter-spacing="1">169</text>
</svg>`;

const trayUnlocked = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <path d="${SHIELD}" fill="#10b981" stroke="#065f46" stroke-width="6" stroke-linejoin="round"/>
  <circle cx="64" cy="54" r="15" fill="#06140f"/>
  <path d="M56 60h16l5 34H51z" fill="#06140f"/>
</svg>`;

const trayLocked = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <path d="${SHIELD}" fill="#6b7686" stroke="#3b4350" stroke-width="6" stroke-linejoin="round"/>
  <path d="M48 60V50a16 16 0 0 1 32 0v10" fill="none" stroke="#151a21" stroke-width="10" stroke-linecap="round"/>
  <rect x="38" y="58" width="52" height="40" rx="8" fill="#151a21"/>
  <circle cx="64" cy="76" r="6" fill="#6b7686"/>
</svg>`;

async function render(svg, size, outs) {
  const win = new BrowserWindow({ show: false, width: size, height: size, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  win.webContents.setFrameRate(1);
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden"><img style="display:block;width:${size}px;height:${size}px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"></body></html>`;
  await win.loadURL("data:text/html;base64," + Buffer.from(html).toString("base64"));
  await new Promise((r) => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  const png = img.resize({ width: size, height: size, quality: "best" }).toPNG();
  for (const out of outs) {
    const file = path.join(root, out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, png);
    console.log("wrote", out, png.length, "bytes");
  }
  win.destroy();
}

app.disableHardwareAcceleration();
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  await render(appIcon, 512, ["desktop/build/icon.png", "public/icons/icon-512.png"]);
  await render(appIcon, 192, ["public/icons/icon-192.png"]);
  await render(trayUnlocked, 16, ["desktop/build/tray-unlocked.png"]);
  await render(trayUnlocked, 32, ["desktop/build/tray-unlocked@2x.png"]);
  await render(trayLocked, 16, ["desktop/build/tray-locked.png"]);
  await render(trayLocked, 32, ["desktop/build/tray-locked@2x.png"]);
  app.quit();
});
