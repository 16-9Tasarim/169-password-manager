import { aesFromRaw, decryptJson, encryptJson } from "@/client/crypto";
import { normalizeEntry, primaryLogin, type Box, type EntryData, type OpenItem } from "@/client/types";

export type SnapshotEntry = {
  id: string;
  data: EntryData;
};

export type SnapshotPayload = {
  version: 1;
  createdAt: string;
  label: string;
  email: string;
  entries: SnapshotEntry[];
};

export type PinnedSnapshotRecord = {
  id: string;
  email: string;
  label: string;
  itemCount: number;
  createdAt: string;
  iv: string;
  ct: string;
  source: "cloud" | "local" | "both";
};

export type FieldDiff = {
  field: string;
  labelTr: string;
  labelEn: string;
  pinned: string;
  current: string;
  isSecret?: boolean;
};

export type SnapshotDiff = {
  deleted: { id: string; pinned: EntryData }[];
  modified: { id: string; currentItem: OpenItem; pinned: EntryData; current: EntryData; changes: FieldDiff[] }[];
  added: { id: string; currentItem: OpenItem; current: EntryData }[];
  unchangedCount: number;
};

const SNAP_DB = "pm169-pinned-snapshots";
const SNAP_STORE = "snapshots";

function openSnapshotDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SNAP_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAP_STORE)) db.createObjectStore(SNAP_STORE, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function formatDefaultSnapshotLabel(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function encryptSnapshot(vaultRaw: string, payload: SnapshotPayload): Promise<Box> {
  const key = await aesFromRaw(vaultRaw);
  return encryptJson(key, payload);
}

export async function decryptSnapshot(vaultRaw: string, box: Box): Promise<SnapshotPayload> {
  const key = await aesFromRaw(vaultRaw);
  const raw = await decryptJson<SnapshotPayload>(key, box);
  return {
    ...raw,
    entries: Array.isArray(raw.entries)
      ? raw.entries.map((entry) => ({ id: entry.id, data: normalizeEntry(entry.data) }))
      : [],
  };
}

export async function saveLocalPinnedSnapshot(record: Omit<PinnedSnapshotRecord, "source">): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openSnapshotDb();
  const key = `${record.email.toLowerCase()}::${record.id}`;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SNAP_STORE, "readwrite");
    const store = tx.objectStore(SNAP_STORE);
    // Append-only: add() rejects if key already exists, preserving immutability
    const req = store.add({ ...record, key, email: record.email.toLowerCase() });
    req.onerror = () => {
      // If already exists, keep original immutable record intact
      if (req.error?.name === "ConstraintError") resolve();
      else reject(req.error);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      if (tx.error?.name === "ConstraintError") resolve();
      else reject(tx.error);
    };
  });
}

export async function listLocalPinnedSnapshots(email: string): Promise<PinnedSnapshotRecord[]> {
  if (typeof indexedDB === "undefined") return [];
  const normalized = email.toLowerCase();
  const db = await openSnapshotDb();
  const all = await new Promise<(Omit<PinnedSnapshotRecord, "source"> & { key: string })[]>((resolve, reject) => {
    const req = db.transaction(SNAP_STORE).objectStore(SNAP_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []) as (Omit<PinnedSnapshotRecord, "source"> & { key: string })[]);
    req.onerror = () => reject(req.error);
  });
  return all
    .filter((row) => row.email.toLowerCase() === normalized)
    .map((row) => ({
      id: row.id,
      email: row.email,
      label: row.label,
      itemCount: row.itemCount,
      createdAt: row.createdAt,
      iv: row.iv,
      ct: row.ct,
      source: "local" as const,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function mergePinnedSnapshots(
  cloud: Omit<PinnedSnapshotRecord, "source">[],
  local: PinnedSnapshotRecord[],
): PinnedSnapshotRecord[] {
  const map = new Map<string, PinnedSnapshotRecord>();
  for (const row of local) map.set(row.id, { ...row, source: "local" });
  for (const row of cloud) {
    const prev = map.get(row.id);
    map.set(row.id, {
      ...row,
      source: prev ? "both" : "cloud",
    });
  }
  return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function diffEntryData(pinned: EntryData, current: EntryData): FieldDiff[] {
  const changes: FieldDiff[] = [];
  const check = (field: string, labelTr: string, labelEn: string, a: string, b: string, isSecret = false) => {
    if ((a || "") !== (b || "")) changes.push({ field, labelTr, labelEn, pinned: a || "", current: b || "", isSecret });
  };
  check("name", "Ad", "Name", pinned.name, current.name);
  check("url", "Adres (URL)", "URL", pinned.url, current.url);
  const pLogin = primaryLogin(pinned);
  const cLogin = primaryLogin(current);
  check("user", "Kullanıcı Adı", "Username", pLogin?.user || "", cLogin?.user || "");
  check("pass", "Şifre", "Password", pLogin?.pass || pinned.fields?.pass || "", cLogin?.pass || current.fields?.pass || "", true);
  check("totp", "2FA Anahtarı", "2FA Secret", pLogin?.totp || "", cLogin?.totp || "", true);
  check("note", "Not", "Note", pinned.note, current.note);
  check("body", "İçerik", "Body", pinned.body, current.body);
  const fieldKeys = new Set([...Object.keys(pinned.fields || {}), ...Object.keys(current.fields || {})]);
  for (const key of fieldKeys) {
    if (key === "pass" || key === "fileDataB64") continue;
    check(`field:${key}`, key, key, pinned.fields?.[key] || "", current.fields?.[key] || "", /cvv|pin|secret/i.test(key));
  }
  if ((pinned.fields?.fileDataB64 || "") !== (current.fields?.fileDataB64 || "")) {
    changes.push({
      field: "attachment",
      labelTr: "Ekli Dosya",
      labelEn: "Attached File",
      pinned: pinned.fields?.fileName || "(dosya)",
      current: current.fields?.fileName || "(yok)",
    });
  }
  return changes;
}

export function computeSnapshotDiff(pinnedEntries: SnapshotEntry[], liveItems: OpenItem[]): SnapshotDiff {
  const activeLive = liveItems.filter((item) => !item.deletedAt);
  const liveById = new Map<string, OpenItem>();
  for (const item of activeLive) liveById.set(item.id, item);

  const pinnedIds = new Set<string>();
  const deleted: SnapshotDiff["deleted"] = [];
  const modified: SnapshotDiff["modified"] = [];
  let unchangedCount = 0;

  for (const entry of pinnedEntries) {
    pinnedIds.add(entry.id);
    const live = liveById.get(entry.id);
    if (!live) {
      deleted.push({ id: entry.id, pinned: normalizeEntry(entry.data) });
      continue;
    }
    const normalizedPinned = normalizeEntry(entry.data);
    const normalizedCurrent = normalizeEntry(live.data);
    const changes = diffEntryData(normalizedPinned, normalizedCurrent);
    if (changes.length > 0) {
      modified.push({
        id: entry.id,
        currentItem: live,
        pinned: normalizedPinned,
        current: normalizedCurrent,
        changes,
      });
    } else {
      unchangedCount++;
    }
  }

  const added: SnapshotDiff["added"] = [];
  for (const item of activeLive) {
    if (!pinnedIds.has(item.id)) {
      added.push({ id: item.id, currentItem: item, current: normalizeEntry(item.data) });
    }
  }

  return { deleted, modified, added, unchangedCount };
}
