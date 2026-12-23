const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);
const mac = () => require("../mac.cjs"); // loaded only when used: it needs Electron

function run(file, args) {
  return execFileAsync(file, args, { timeout: 4000, windowsHide: true, maxBuffer: 1024 * 64 });
}

async function activeWindow() {
  try {
    if (process.platform === "win32") {
      const script =
        "Add-Type @'\nusing System; using System.Runtime.InteropServices; using System.Text;\npublic class W { [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); }\n'@; $h=[W]::GetForegroundWindow(); $sb=New-Object Text.StringBuilder 512; [void][W]::GetWindowText($h,$sb,$sb.Capacity); $p=0; [void][W]::GetWindowThreadProcessId($h,[ref]$p); $proc=(Get-Process -Id $p).ProcessName; Write-Output ($sb.ToString() + '|' + $proc + '|' + $h)";
      const { stdout } = await run("powershell.exe", ["-NoProfile", "-Command", script]);
      const [title, processName, windowId] = stdout.trim().split("|");
      return { title: title || "", process: processName || "", bundleId: processName || "", windowId: windowId || "" };
    }
    if (process.platform === "darwin") {
      return await mac().frontApp();
    }
    if (process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) {
      return { title: "", process: "", bundleId: "", windowId: "", wayland: true };
    }
    const { stdout: idOut } = await run("xdotool", ["getactivewindow"]);
    const windowId = idOut.trim();
    const { stdout: title } = await run("xdotool", ["getwindowname", windowId]);
    const { stdout: pidOut } = await run("xdotool", ["getwindowpid", windowId]);
    let processName = "";
    try {
      const { stdout: comm } = await run("ps", ["-p", pidOut.trim(), "-o", "comm="]);
      processName = comm.trim();
    } catch {
      processName = "";
    }
    return { title: title.trim(), process: processName, bundleId: processName, windowId };
  } catch (error) {
    return { title: "", process: "", bundleId: "", windowId: "", error: error instanceof Error ? error.message : "window" };
  }
}

function safeType(value) {
  return String(value || "").replace(/[\u0000-\u001f]/g, "");
}

async function autotype(payload) {
  // v1.2.21: card fill sends `fields` (number, expiry, CVV) typed with Tab between them; Linux uses the first two.
  const fields = Array.isArray(payload.fields) ? payload.fields.slice(0, 4).map(safeType).filter(Boolean) : [];
  const username = fields.length ? fields[0] : safeType(payload.username);
  const password = fields.length ? fields[1] || "" : safeType(payload.password);
  try {
    if (process.platform === "win32") {
      // v1.2.15: one PowerShell run instead of three (faster), and the values travel over stdin, never on the
      // command line (other programs can read command lines). Special SendKeys characters are escaped.
      const esc = (text) => text.replace(/[+^%~(){}[\]]/g, "{$&}");
      const keys = fields.length
        ? fields.flatMap((f, i) => (i ? ["{TAB}", esc(f)] : [esc(f)]))
        : [username ? esc(username) : "", username ? "{TAB}" : "", password ? esc(password) : "", payload.submit ? "{ENTER}" : ""].filter(Boolean);
      const script = "Add-Type -AssemblyName System.Windows.Forms; $k = [Console]::In.ReadToEnd() | ConvertFrom-Json; foreach ($x in $k) { [System.Windows.Forms.SendKeys]::SendWait([string]$x); Start-Sleep -Milliseconds 40 }";
      await new Promise((resolve, reject) => {
        const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 8000, windowsHide: true }, (error) => (error ? reject(error) : resolve()));
        child.stdin.end(JSON.stringify(keys));
      });
      return { ok: true };
    }
    if (process.platform === "darwin") {
      return await mac().typeInto({ username, password, fields, submit: payload.submit, bundleId: payload.bundleId });
    }
    if (process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) {
      return { ok: false, error: "wayland_clipboard_fallback" };
    }
    if (username) await run("xdotool", ["type", "--clearmodifiers", "--", username]);
    await run("xdotool", ["key", "Tab"]);
    if (password) await run("xdotool", ["type", "--clearmodifiers", "--", password]);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "autotype" };
  }
}

module.exports = { activeWindow, autotype };
