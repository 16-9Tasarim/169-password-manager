const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ALL_SLOTS = ["daily-0", "daily-1", "daily-2", "weekly-0", "weekly-1", "monthly-0"];

function safeAccountDir(baseDir, accountId) {
  const hash = crypto.createHash("sha256").update(String(accountId || "").trim().toLowerCase()).digest("hex").slice(0, 24);
  // v1.2.18: baseDir is the backup folder itself (default Documents\169 Password Manager\Yedekler, user-selectable).
  return path.join(baseDir, hash);
}

function writeFileAtomicSync(targetPath, contents) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, "w", 0o600);
    const buf = Buffer.isBuffer(contents) ? contents : Buffer.from(String(contents), "utf8");
    fs.writeSync(fd, buf, 0, buf.length, 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
}

function utcDayKey(date) {
  return date.toISOString().slice(0, 10);
}

function utcMonthKey(date) {
  return date.toISOString().slice(0, 7);
}

function utcIsoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function readIndex(dir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
    if (raw && typeof raw === "object" && raw.slots && typeof raw.slots === "object") {
      return raw;
    }
  } catch { /* fresh index */ }
  return { version: 2, slots: {} };
}

function copySlotFileAtomic(dir, fromFile, toSlot) {
  const src = path.join(dir, fromFile);
  if (!fs.existsSync(src)) return null;
  const raw = fs.readFileSync(src);
  const destFile = `${toSlot}.pm169bak.json`;
  writeFileAtomicSync(path.join(dir, destFile), raw);
  return destFile;
}

/** v1.2.52: true for a backup made before 1.2.48, which was locked with a fixed word instead of the master password. */
function isWeakBackup(dir, entry) {
  try {
    const row = JSON.parse(fs.readFileSync(path.join(dir, entry.file), "utf8"));
    return Boolean(row && row.formatVersion === 2 && !row.masterKdfSalt);
  } catch {
    return false;
  }
}

/** Drops the weak copies once a strong one is safely on disk. An empty vault never replaces a full backup. */
function dropWeakBackups(dir, slots, envelope) {
  if (!envelope.masterKdfSalt) return;
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(path.join(dir, slots["daily-0"].file), "utf8")); } catch { return; }
  if (saved.ct !== envelope.ct || saved.masterKdfSalt !== envelope.masterKdfSalt) return;
  for (const slot of ALL_SLOTS) {
    const entry = slots[slot];
    if (slot === "daily-0" || !entry || !entry.file || !isWeakBackup(dir, entry)) continue;
    if (!Number(envelope.itemCount) && Number(entry.itemCount)) continue;
    delete slots[slot]; // the file itself goes with the orphan clean-up below
  }
}

function saveRotatingBackup(baseDir, accountId, envelope, now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const dir = safeAccountDir(baseDir, accountId);
  fs.mkdirSync(dir, { recursive: true });
  const index = readIndex(dir);
  const slots = index.slots;

  const dayKey = utcDayKey(nowDate);
  const weekKey = utcIsoWeekKey(nowDate);
  const monthKey = utcMonthKey(nowDate);

  // Rotate daily-0 -> daily-1 -> daily-2 when UTC day advances
  if (slots["daily-0"] && slots["daily-0"].periodKey !== dayKey) {
    if (slots["daily-1"]) {
      const f2 = copySlotFileAtomic(dir, slots["daily-1"].file, "daily-2");
      if (f2) slots["daily-2"] = { ...slots["daily-1"], slot: "daily-2", file: f2 };
    }
    const f1 = copySlotFileAtomic(dir, slots["daily-0"].file, "daily-1");
    if (f1) slots["daily-1"] = { ...slots["daily-0"], slot: "daily-1", file: f1 };
  }

  // Write fresh daily-0 atomically
  const payloadObj = { ...envelope, slot: "daily-0", savedAt: nowDate.toISOString() };
  const serialized = JSON.stringify(payloadObj);
  const dailyFile = "daily-0.pm169bak.json";
  writeFileAtomicSync(path.join(dir, dailyFile), serialized);
  slots["daily-0"] = {
    slot: "daily-0",
    tier: "daily",
    file: dailyFile,
    periodKey: dayKey,
    savedAt: nowDate.toISOString(),
    itemCount: Number(envelope.itemCount || 0),
    sizeBytes: Buffer.byteLength(serialized, "utf8"),
  };

  dropWeakBackups(dir, slots, envelope);

  // Promote / rotate weekly-0 -> weekly-1 when ISO week advances (or initialize weekly-0)
  if (!slots["weekly-0"] || slots["weekly-0"].periodKey !== weekKey) {
    if (slots["weekly-0"]) {
      const fw1 = copySlotFileAtomic(dir, slots["weekly-0"].file, "weekly-1");
      if (fw1) slots["weekly-1"] = { ...slots["weekly-0"], slot: "weekly-1", file: fw1 };
    }
    const weeklyPayload = JSON.stringify({ ...envelope, slot: "weekly-0", savedAt: nowDate.toISOString() });
    const fw0 = "weekly-0.pm169bak.json";
    writeFileAtomicSync(path.join(dir, fw0), weeklyPayload);
    slots["weekly-0"] = {
      slot: "weekly-0",
      tier: "weekly",
      file: fw0,
      periodKey: weekKey,
      savedAt: nowDate.toISOString(),
      itemCount: Number(envelope.itemCount || 0),
      sizeBytes: Buffer.byteLength(weeklyPayload, "utf8"),
    };
  }

  // Promote / update monthly-0 when UTC month advances (or initialize monthly-0)
  if (!slots["monthly-0"] || slots["monthly-0"].periodKey !== monthKey) {
    const monthlyPayload = JSON.stringify({ ...envelope, slot: "monthly-0", savedAt: nowDate.toISOString() });
    const fm0 = "monthly-0.pm169bak.json";
    writeFileAtomicSync(path.join(dir, fm0), monthlyPayload);
    slots["monthly-0"] = {
      slot: "monthly-0",
      tier: "monthly",
      file: fm0,
      periodKey: monthKey,
      savedAt: nowDate.toISOString(),
      itemCount: Number(envelope.itemCount || 0),
      sizeBytes: Buffer.byteLength(monthlyPayload, "utf8"),
    };
  }

  // Prune any unknown/orphaned files outside the 6 active slots + index.json
  const activeFiles = new Set(["index.json"]);
  for (const slot of ALL_SLOTS) {
    if (slots[slot] && slots[slot].file) activeFiles.add(slots[slot].file);
  }
  for (const name of fs.readdirSync(dir)) {
    if (!activeFiles.has(name)) {
      try { fs.unlinkSync(path.join(dir, name)); } catch { /* ignore */ }
    }
  }

  index.updatedAt = nowDate.toISOString();
  writeFileAtomicSync(path.join(dir, "index.json"), JSON.stringify(index, null, 2));
  return listRotatingBackups(baseDir, accountId);
}

function listRotatingBackups(baseDir, accountId) {
  const dir = safeAccountDir(baseDir, accountId);
  const index = readIndex(dir);
  const items = [];
  for (const slot of ALL_SLOTS) {
    const entry = index.slots[slot];
    if (entry && entry.file && fs.existsSync(path.join(dir, entry.file))) {
      items.push(entry);
    }
  }
  return {
    totalCopies: items.length,
    maxCopies: ALL_SLOTS.length,
    dailyCount: items.filter((i) => i.tier === "daily").length,
    weeklyCount: items.filter((i) => i.tier === "weekly").length,
    monthlyCount: items.filter((i) => i.tier === "monthly").length,
    slots: items,
  };
}

function readBackupSlot(baseDir, accountId, slot = "daily-0") {
  if (!ALL_SLOTS.includes(slot)) return null;
  const dir = safeAccountDir(baseDir, accountId);
  const index = readIndex(dir);
  const entry = index.slots[slot];
  if (!entry || !entry.file) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, entry.file), "utf8"));
  } catch {
    return null;
  }
}

function readLatestBackup(baseDir, accountId) {
  const info = listRotatingBackups(baseDir, accountId);
  if (!info.slots.length) return null;
  const sorted = [...info.slots].sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  return readBackupSlot(baseDir, accountId, sorted[0].slot);
}

function clearRotatingBackups(baseDir, accountId) {
  const dir = safeAccountDir(baseDir, accountId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return true;
}

module.exports = {
  ALL_SLOTS,
  writeFileAtomicSync,
  saveRotatingBackup,
  listRotatingBackups,
  readBackupSlot,
  readLatestBackup,
  clearRotatingBackups,
  utcDayKey,
  utcIsoWeekKey,
  utcMonthKey,
};
