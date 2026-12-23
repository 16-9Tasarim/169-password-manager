const WIN_EXCLUDE_MONITOR_FORMAT = "ExcludeClipboardContentFromMonitorProcessing";
const WIN_HISTORY_FORMAT = "CanIncludeInClipboardHistory";
const WIN_CLOUD_FORMAT = "CanUploadToCloudClipboard";

function writeSecretToClipboard(clipboardApi, text, platform = process.platform) {
  const value = String(text || "");
  clipboardApi.writeText(value);
  let winHistoryExcluded = false;
  if (platform === "win32" && typeof clipboardApi.writeBuffer === "function") {
    const zeroDword = Buffer.from([0, 0, 0, 0]);
    const oneDword = Buffer.from([1, 0, 0, 0]);
    try { clipboardApi.writeBuffer(WIN_EXCLUDE_MONITOR_FORMAT, oneDword); } catch { /* ignore */ }
    try { clipboardApi.writeBuffer(WIN_HISTORY_FORMAT, zeroDword); } catch { /* ignore */ }
    try { clipboardApi.writeBuffer(WIN_CLOUD_FORMAT, zeroDword); } catch { /* ignore */ }
    // On Windows Electron, clipboard.writeBuffer creates a ScopedClipboardWriter which
    // calls EmptyClipboard(), wiping out the preceding CF_UNICODETEXT. Verify immediately
    // and unconditionally restore the plain text so Ctrl+V always pastes the secret.
    if (typeof clipboardApi.readText === "function" && clipboardApi.readText() !== value) {
      clipboardApi.writeText(value);
      winHistoryExcluded = false;
    } else {
      winHistoryExcluded = true;
    }
  }
  let ok = typeof clipboardApi.readText === "function" ? clipboardApi.readText() === value : true;
  if (!ok && typeof clipboardApi.writeText === "function") {
    clipboardApi.writeText(value);
    ok = typeof clipboardApi.readText === "function" ? clipboardApi.readText() === value : true;
  }
  return {
    ok,
    winHistoryExcluded,
  };
}

function clearClipboardIfExactMatch(clipboardApi, expected) {
  const target = String(expected || "");
  if (!target) return { cleared: false };
  const current = typeof clipboardApi.readText === "function" ? clipboardApi.readText() : "";
  if (current === target) {
    clipboardApi.clear();
    return { cleared: true };
  }
  return { cleared: false };
}

module.exports = {
  WIN_EXCLUDE_MONITOR_FORMAT,
  WIN_HISTORY_FORMAT,
  WIN_CLOUD_FORMAT,
  writeSecretToClipboard,
  clearClipboardIfExactMatch,
};
