export type ShortcutAction =
  | "globalSearch"
  | "globalQuickFill"
  | "globalOpenApp"
  | "globalLockAll"
  | "appSearch"
  | "appNewItem"
  | "appGenerator";

export type ShortcutMap = Record<ShortcutAction, string>;

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  globalSearch: "CommandOrControl+Shift+Space",
  globalQuickFill: "CommandOrControl+Shift+L",
  globalOpenApp: "CommandOrControl+Shift+P",
  globalLockAll: "CommandOrControl+Shift+K",
  appSearch: "Ctrl+F",
  appNewItem: "Ctrl+N",
  appGenerator: "Ctrl+G",
};

export const SHORTCUT_META: { id: ShortcutAction; scope: "global" | "app"; tr: string; en: string }[] = [
  { id: "globalSearch", scope: "global", tr: "Her yerden hızlı arama", en: "Quick search from anywhere" },
  { id: "globalQuickFill", scope: "global", tr: "Bu pencereye doldur", en: "Fill this window" },
  { id: "globalOpenApp", scope: "global", tr: "169 Password Manager'ı Aç", en: "Show Vault Window" },
  { id: "globalLockAll", scope: "global", tr: "Tüm Kasaları Kilitle", en: "Lock All Vaults" },
  { id: "appSearch", scope: "app", tr: "Kasada Ara", en: "Focus Search" },
  { id: "appNewItem", scope: "app", tr: "Yeni Kayıt Ekle", en: "New Entry" },
  { id: "appGenerator", scope: "app", tr: "Şifre Üretici", en: "Password Generator" },
];

const STORAGE_KEY = "pm169.shortcuts";

export function loadShortcuts(): ShortcutMap {
  if (typeof window === "undefined") return { ...DEFAULT_SHORTCUTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHORTCUTS };
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    const merged: ShortcutMap = { ...DEFAULT_SHORTCUTS };
    for (const meta of SHORTCUT_META) {
      const val = parsed[meta.id];
      if (typeof val === "string" && val.trim()) merged[meta.id] = val.trim();
    }
    return merged;
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveShortcuts(map: ShortcutMap): ShortcutMap {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
      window.dispatchEvent(new CustomEvent("pm169:shortcuts-updated", { detail: map }));
    } catch {
      /* ignore */
    }
  }
  return map;
}

export function resetShortcuts(): ShortcutMap {
  return saveShortcuts({ ...DEFAULT_SHORTCUTS });
}

export function displayShortcut(combo: string): string {
  return combo.replace(/CommandOrControl/gi, "Ctrl");
}

export function toElectronAccelerator(combo: string): string {
  return combo
    .split("+")
    .map((part) => {
      const p = part.trim();
      if (/^(ctrl|control|cmd|meta|commandorcontrol)$/i.test(p)) return "CommandOrControl";
      if (/^alt$/i.test(p)) return "Alt";
      if (/^shift$/i.test(p)) return "Shift";
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .filter(Boolean)
    .join("+");
}

const MODIFIER_ONLY = new Set(["Control", "Shift", "Alt", "Meta"]);

export function formatKeyEvent(e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; key: string }): string | null {
  if (MODIFIER_ONLY.has(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (!parts.length) return null; // Require at least one modifier
  const rawKey = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(rawKey);
  return parts.join("+");
}

export function matchesShortcut(
  e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; key: string },
  combo: string,
): boolean {
  const formatted = formatKeyEvent(e);
  if (!formatted) return false;
  return toElectronAccelerator(formatted).toLowerCase() === toElectronAccelerator(combo).toLowerCase();
}

export function findShortcutConflict(map: ShortcutMap, action: ShortcutAction, candidate: string): ShortcutAction | null {
  const norm = toElectronAccelerator(candidate).toLowerCase();
  for (const meta of SHORTCUT_META) {
    if (meta.id === action) continue;
    if (toElectronAccelerator(map[meta.id]).toLowerCase() === norm) return meta.id;
  }
  return null;
}
