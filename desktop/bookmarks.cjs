const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function browserSpecs() {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  if (process.platform === "win32") {
    return [
      { id: "chrome", name: "Google Chrome", kind: "chromium", file: path.join(localAppData, "Google", "Chrome", "User Data", "Default", "Bookmarks") },
      { id: "edge", name: "Microsoft Edge", kind: "chromium", file: path.join(localAppData, "Microsoft", "Edge", "User Data", "Default", "Bookmarks") },
      { id: "opera", name: "Opera", kind: "chromium", file: path.join(appData, "Opera Software", "Opera Stable", "Bookmarks") },
      { id: "brave", name: "Brave", kind: "chromium", file: path.join(localAppData, "BraveSoftware", "Brave-Browser", "User Data", "Default", "Bookmarks") },
      { id: "safari", name: "Safari (HTML)", kind: "safari-html", file: "" },
    ];
  }
  if (process.platform === "darwin") {
    return [
      { id: "chrome", name: "Google Chrome", kind: "chromium", file: path.join(home, "Library", "Application Support", "Google", "Chrome", "Default", "Bookmarks") },
      { id: "edge", name: "Microsoft Edge", kind: "chromium", file: path.join(home, "Library", "Application Support", "Microsoft Edge", "Default", "Bookmarks") },
      { id: "opera", name: "Opera", kind: "chromium", file: path.join(home, "Library", "Application Support", "com.operasoftware.Opera", "Bookmarks") },
      { id: "brave", name: "Brave", kind: "chromium", file: path.join(home, "Library", "Application Support", "BraveSoftware", "Brave-Browser", "Default", "Bookmarks") },
      { id: "safari", name: "Safari", kind: "safari-plist", file: path.join(home, "Library", "Safari", "Bookmarks.plist") },
    ];
  }
  return [
    { id: "chrome", name: "Google Chrome", kind: "chromium", file: path.join(home, ".config", "google-chrome", "Default", "Bookmarks") },
    { id: "edge", name: "Microsoft Edge", kind: "chromium", file: path.join(home, ".config", "microsoft-edge", "Default", "Bookmarks") },
    { id: "opera", name: "Opera", kind: "chromium", file: path.join(home, ".config", "opera", "Bookmarks") },
    { id: "brave", name: "Brave", kind: "chromium", file: path.join(home, ".config", "BraveSoftware", "Brave-Browser", "Default", "Bookmarks") },
    { id: "safari", name: "Safari (HTML)", kind: "safari-html", file: "" },
  ];
}

function detectBookmarkBrowsers() {
  return browserSpecs().map((spec) => ({
    id: spec.id,
    name: spec.name,
    kind: spec.kind,
    available: Boolean(spec.file && fs.existsSync(spec.file)),
    canDirectExport: spec.kind === "chromium" && Boolean(spec.file && fs.existsSync(spec.file)),
  }));
}

function walkChromiumNodes(nodes, folder, out) {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    if (node.type === "url" && typeof node.url === "string" && /^https?:\/\//i.test(node.url)) {
      out.push({
        name: String(node.name || node.url).trim().slice(0, 140),
        url: String(node.url).trim(),
        folder: folder || "",
      });
    } else if (node.type === "folder" && Array.isArray(node.children)) {
      const nextFolder = node.name ? (folder ? `${folder} / ${node.name}` : String(node.name)) : folder;
      walkChromiumNodes(node.children, nextFolder, out);
    }
  }
}

function walkSafariPlist(node, folder, out) {
  if (!node || typeof node !== "object") return;
  if (node.WebBookmarkType === "WebBookmarkTypeLeaf" && typeof node.URLString === "string" && /^https?:\/\//i.test(node.URLString)) {
    const title = (node.URIDictionary && node.URIDictionary.title) || node.URLString;
    out.push({
      name: String(title).trim().slice(0, 140),
      url: String(node.URLString).trim(),
      folder: folder || "",
    });
    return;
  }
  if (Array.isArray(node.Children)) {
    const nextFolder = node.Title && node.Title !== "BookmarksBar" && node.Title !== "BookmarksMenu"
      ? (folder ? `${folder} / ${node.Title}` : String(node.Title))
      : folder;
    for (const child of node.Children) walkSafariPlist(child, nextFolder, out);
  }
}

function importBrowserBookmarks(browserId) {
  const spec = browserSpecs().find((b) => b.id === String(browserId || "").toLowerCase());
  if (!spec || !spec.file || !fs.existsSync(spec.file)) {
    return { ok: false, error: "browser_bookmarks_not_found", items: [] };
  }
  try {
    const items = [];
    if (spec.kind === "chromium") {
      const raw = JSON.parse(fs.readFileSync(spec.file, "utf8"));
      const roots = raw.roots || {};
      walkChromiumNodes(roots.bookmark_bar?.children, "", items);
      walkChromiumNodes(roots.other?.children, "Other", items);
      walkChromiumNodes(roots.synced?.children, "Synced", items);
      return { ok: true, browser: spec.name, items };
    }
    if (spec.kind === "safari-plist" && process.platform === "darwin") {
      const jsonText = execFileSync("plutil", ["-convert", "json", "-o", "-", spec.file], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
      const parsed = JSON.parse(jsonText);
      walkSafariPlist(parsed, "", items);
      return { ok: true, browser: spec.name, items };
    }
    return { ok: false, error: "unsupported_browser", items: [] };
  } catch (err) {
    return { ok: false, error: String(err?.message || "bookmark_read_failed"), items: [] };
  }
}

function exportBrowserBookmarks(browserId, bookmarks) {
  const spec = browserSpecs().find((b) => b.id === String(browserId || "").toLowerCase());
  if (!spec || spec.kind !== "chromium" || !spec.file || !fs.existsSync(spec.file)) {
    return { ok: false, error: "direct_export_unavailable", added: 0 };
  }
  try {
    const rawText = fs.readFileSync(spec.file, "utf8");
    const data = JSON.parse(rawText);
    const bar = data.roots && data.roots.bookmark_bar;
    if (!bar || !Array.isArray(bar.children)) {
      return { ok: false, error: "invalid_bookmark_structure", added: 0 };
    }
    // Timestamped backup first
    const backupPath = `${spec.file}.bak.${Date.now()}`;
    fs.writeFileSync(backupPath, rawText, "utf8");

    const folderName = "169 Password Manager";
    let targetFolder = bar.children.find((c) => c && c.type === "folder" && c.name === folderName);
    const chromeEpoch = () => String((Date.now() + 11644473600000) * 1000);
    if (!targetFolder) {
      targetFolder = {
        children: [],
        date_added: chromeEpoch(),
        date_last_used: "0",
        date_modified: chromeEpoch(),
        id: String(Date.now()),
        name: folderName,
        type: "folder",
      };
      bar.children.push(targetFolder);
    }
    if (!Array.isArray(targetFolder.children)) targetFolder.children = [];
    const existingUrls = new Set(targetFolder.children.filter((c) => c && c.url).map((c) => String(c.url).trim().toLowerCase()));
    let added = 0;
    for (const bm of Array.isArray(bookmarks) ? bookmarks : []) {
      const url = String(bm?.url || "").trim();
      if (!/^https?:\/\//i.test(url)) continue;
      if (existingUrls.has(url.toLowerCase())) continue;
      existingUrls.add(url.toLowerCase());
      targetFolder.children.push({
        date_added: chromeEpoch(),
        date_last_used: "0",
        id: String(Date.now() + added),
        name: String(bm?.name || url).trim().slice(0, 140),
        type: "url",
        url,
      });
      added++;
    }
    targetFolder.date_modified = chromeEpoch();
    // Atomic write (temp -> rename)
    const tmpPath = `${spec.file}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 3), "utf8");
    fs.renameSync(tmpPath, spec.file);
    return { ok: true, browser: spec.name, added, backupPath };
  } catch (err) {
    return { ok: false, error: String(err?.message || "bookmark_write_failed"), added: 0 };
  }
}

module.exports = {
  detectBookmarkBrowsers,
  importBrowserBookmarks,
  exportBrowserBookmarks,
};
