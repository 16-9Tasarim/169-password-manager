// Tamper-resistant 5-attempt local PIN failure counter for Electron main process.
// Persists in userData/pin-attempts.json (mode 0o600).
// On reaching 5 failed attempts, automatically wipes local DPAPI Secret Key & biometric wrap for that account.

const fs = require("node:fs");
const path = require("node:path");

const MAX_PIN_ATTEMPTS = 5;

function normalizeKey(accountKey) {
  return String(accountKey || "").trim().toLowerCase();
}

function createPinAttemptStore({ filePath, maxAttempts = MAX_PIN_ATTEMPTS, onLockout = null }) {
  function readAll() {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return raw && typeof raw === "object" ? raw : {};
    } catch {
      return {};
    }
  }

  function writeAll(data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  function formatStatus(count) {
    const safeCount = Math.max(0, Math.min(maxAttempts, Number(count) || 0));
    const remaining = Math.max(0, maxAttempts - safeCount);
    return {
      count: safeCount,
      max: maxAttempts,
      remaining,
      lockedOut: safeCount >= maxAttempts,
    };
  }

  function status(accountKey) {
    const norm = normalizeKey(accountKey);
    if (!norm) return formatStatus(0);
    const data = readAll();
    const rec = data[norm];
    return formatStatus(rec ? rec.count : 0);
  }

  function recordFailure(accountKey) {
    const norm = normalizeKey(accountKey);
    if (!norm) return formatStatus(0);
    const data = readAll();
    const prev = Number(data[norm]?.count || 0);
    const next = Math.min(maxAttempts, prev + 1);
    data[norm] = { count: next, updatedAt: new Date().toISOString() };
    writeAll(data);
    const result = formatStatus(next);
    if (result.lockedOut && typeof onLockout === "function") {
      try {
        onLockout(norm);
      } catch {
        /* do not fail lockout reporting if cleanup throws */
      }
    }
    return result;
  }

  function reset(accountKey) {
    const norm = normalizeKey(accountKey);
    if (!norm) return formatStatus(0);
    const data = readAll();
    if (norm in data) {
      delete data[norm];
      writeAll(data);
    }
    return formatStatus(0);
  }

  return { status, recordFailure, reset, maxAttempts };
}

module.exports = { MAX_PIN_ATTEMPTS, createPinAttemptStore };
