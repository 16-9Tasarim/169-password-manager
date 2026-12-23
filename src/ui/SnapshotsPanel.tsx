"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckSquare, Cloud, Eye, EyeOff, GitCompare, HardDrive, Lock, Pin, RotateCcw, Square, X } from "lucide-react";
import {
  computeSnapshotDiff,
  decryptSnapshot,
  encryptSnapshot,
  formatDefaultSnapshotLabel,
  listLocalPinnedSnapshots,
  mergePinnedSnapshots,
  saveLocalPinnedSnapshot,
  type PinnedSnapshotRecord,
  type SnapshotDiff,
  type SnapshotPayload,
} from "@/client/snapshots";
import { uid } from "@/client/types";
import { listPinnedSnapshots, savePinnedSnapshot } from "@/lib/firebaseVault";
import { useVault } from "@/ui/state";

export function SnapshotsPanel() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const L = (tr: string, eng: string) => (en ? eng : tr);

  const account = v.accounts.find((a) => a.accountId === v.active && !a.locked) || v.accounts.find((a) => !a.locked) || null;
  const [note, setNote] = useState("");
  const [snaps, setSnaps] = useState<PinnedSnapshotRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [pinning, setPinning] = useState(false);

  const [activeSnap, setActiveSnap] = useState<{ record: PinnedSnapshotRecord; payload: SnapshotPayload; diff: SnapshotDiff } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());
  const [restoring, setRestoring] = useState(false);

  const reload = useCallback(async () => {
    if (!account) return;
    setLoading(true);
    try {
      const local = await listLocalPinnedSnapshots(account.user.email).catch(() => []);
      const cloud = account.source !== "demo" && account.source !== "ekip"
        ? await listPinnedSnapshots(account.user.email).catch(() => [])
        : [];
      setSnaps(mergePinnedSnapshots(cloud, local));
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function pinBackup() {
    if (!account || !account.vaultRaw || pinning) return;
    setPinning(true);
    try {
      const now = new Date();
      const createdAt = now.toISOString();
      const defaultStamp = formatDefaultSnapshotLabel(now);
      const label = note.trim() ? `${defaultStamp} — ${note.trim().slice(0, 60)}` : defaultStamp;
      const live = account.items.filter((item) => !item.deletedAt);
      const payload: SnapshotPayload = {
        version: 1,
        createdAt,
        label,
        email: account.user.email,
        entries: live.map((item) => ({ id: item.id, data: item.data })),
      };
      const box = await encryptSnapshot(account.vaultRaw, payload);
      const id = `snap-${now.getTime()}-${uid().slice(0, 8)}`;
      const record = {
        id,
        email: account.user.email,
        label,
        itemCount: live.length,
        createdAt,
        iv: box.iv,
        ct: box.ct,
      };
      await saveLocalPinnedSnapshot(record);
      let cloudSaved = false;
      if (account.source !== "demo" && account.source !== "ekip") {
        try {
          await savePinnedSnapshot(account.user.email, record);
          cloudSaved = true;
        } catch {
          cloudSaved = false;
        }
      }
      setNote("");
      await reload();
      v.setToast({
        text: cloudSaved
          ? L(`Değiştirilemez yedek buluta ve bu cihaza sabitlendi (${live.length} kayıt).`, `Immutable backup pinned to cloud and device (${live.length} items).`)
          : L(`Değiştirilemez yedek bu cihaza sabitlendi (${live.length} kayıt).`, `Immutable backup pinned locally (${live.length} items).`),
        tone: "ok",
      });
    } catch {
      v.setToast({ text: L("Yedek sabitlenemedi.", "Could not pin backup."), tone: "error" });
    } finally {
      setPinning(false);
    }
  }

  async function openCompare(record: PinnedSnapshotRecord) {
    if (!account || !account.vaultRaw) return;
    try {
      const payload = await decryptSnapshot(account.vaultRaw, { iv: record.iv, ct: record.ct });
      const diff = computeSnapshotDiff(payload.entries, account.items);
      const restorableIds = [...diff.deleted.map((d) => d.id), ...diff.modified.map((m) => m.id)];
      setSelected(new Set(restorableIds));
      setRevealedKeys(new Set());
      setActiveSnap({ record, payload, diff });
    } catch {
      v.setToast({ text: L("Bu sabitlenmiş yedek çözülemedi (farklı kasa anahtarı olabilir).", "Could not decrypt this pinned backup."), tone: "error" });
    }
  }

  const allRestorableIds = useMemo(() => {
    if (!activeSnap) return [];
    return [...activeSnap.diff.deleted.map((d) => d.id), ...activeSnap.diff.modified.map((m) => m.id)];
  }, [activeSnap]);

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === allRestorableIds.length) setSelected(new Set());
    else setSelected(new Set(allRestorableIds));
  }

  function toggleReveal(key: string) {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function restoreSelected() {
    if (!account || !activeSnap || selected.size === 0 || restoring) return;
    setRestoring(true);
    try {
      let restored = 0;
      for (const del of activeSnap.diff.deleted) {
        if (!selected.has(del.id)) continue;
        await v.saveItem(account.accountId, del.pinned, null);
        restored++;
      }
      for (const mod of activeSnap.diff.modified) {
        if (!selected.has(mod.id)) continue;
        await v.saveItem(account.accountId, mod.pinned, mod.currentItem);
        restored++;
      }
      setActiveSnap(null);
      v.setToast({
        text: L(`${restored} kayıt sabitlenmiş yedekten geri yüklendi. Önceki şifreler geçmişte korundu.`, `${restored} item(s) restored from pinned backup. Previous passwords kept in history.`),
        tone: "ok",
      });
    } catch {
      v.setToast({ text: L("Bazı kayıtlar geri yüklenemedi.", "Some items could not be restored."), tone: "error" });
    } finally {
      setRestoring(false);
    }
  }

  if (!account) {
    return <p className="muted">{L("Sabitlenmiş yedekler için önce kasanı aç.", "Unlock your vault to manage pinned backups.")}</p>;
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div
        style={{
          padding: 14,
          borderRadius: 12,
          background: "rgba(16,185,129,0.06)",
          border: "1px solid rgba(16,185,129,0.22)",
          display: "grid",
          gap: 10,
        }}
      >
        <div className="row" style={{ alignItems: "center", gap: 8 }}>
          <Lock size={15} style={{ color: "#10b981" }} />
          <strong style={{ fontSize: 13.5 }}>
            {L("Değiştirilemez Tarihli Sabitleme", "Immutable Timestamped Pinning")}
          </strong>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
          {L(
            "Her sabitleme, o anki kasanın değiştirilemez ve silinemez şifreli bir fotoğrafını alır. Bulut eşitlemesi devam etse bile sabitlenmiş yedekler korunur; istediğin zaman farkları görerek yalnızca seçtiğin kayıtları geri yükleyebilirsin.",
            "Each pin takes an immutable, append-only encrypted snapshot of your vault. Live cloud sync continues while pinned backups stay untouched, letting you inspect diffs and selectively restore items anytime.",
          )}
        </p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={L(`İsteğe bağlı not (varsayılan: ${formatDefaultSnapshotLabel()})`, `Optional note (default: ${formatDefaultSnapshotLabel()})`)}
            style={{ flex: 1, minWidth: 200 }}
          />
          <button className="primary" onClick={() => void pinBackup()} disabled={pinning || !account.vaultRaw}>
            <Pin size={15} />{pinning ? L("Sabitleniyor...", "Pinning...") : L("Yedeği Sabitle", "Pin Backup")}
          </button>
        </div>
      </div>

      {loading && snaps.length === 0 ? (
        <p className="muted">{L("Sabitlenmiş yedekler yükleniyor...", "Loading pinned backups...")}</p>
      ) : snaps.length === 0 ? (
        <p className="muted" style={{ fontSize: 13 }}>
          {L("Henüz sabitlenmiş yedek yok. İlk anlık görüntünü almak için Yedeği Sabitle'ye bas.", "No pinned backups yet. Click Pin Backup to take your first immutable snapshot.")}
        </p>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {snaps.map((snap) => (
            <div
              key={snap.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "12px 14px",
                borderRadius: 10,
                background: "#161b22",
                border: "1px solid rgba(148,163,184,0.14)",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "grid", gap: 3 }}>
                <div className="row" style={{ gap: 8, alignItems: "center" }}>
                  <Lock size={13} style={{ color: "#10b981" }} />
                  <strong style={{ fontSize: 13.5 }}>{snap.label || formatDefaultSnapshotLabel(new Date(snap.createdAt))}</strong>
                  <span className="pill">{snap.itemCount} {L("kayıt", "items")}</span>
                </div>
                <div className="row" style={{ gap: 10, fontSize: 12, color: "#94a3b8" }}>
                  <span>{new Date(snap.createdAt).toLocaleString(en ? "en-US" : "tr-TR")}</span>
                  <span className="row" style={{ gap: 4, alignItems: "center" }}>
                    {snap.source === "both" ? <><Cloud size={12} /><HardDrive size={12} />{L("Bulut + Yerel", "Cloud + Local")}</> : snap.source === "cloud" ? <><Cloud size={12} />{L("Bulut", "Cloud")}</> : <><HardDrive size={12} />{L("Yerel", "Local")}</>}
                  </span>
                </div>
              </div>
              <button className="ghost" onClick={() => void openCompare(snap)}>
                <GitCompare size={14} />{L("Karşılaştır & Geri Yükle", "Compare & Restore")}
              </button>
            </div>
          ))}
        </div>
      )}

      {activeSnap && (
        <div className="modal-back" onClick={() => !restoring && setActiveSnap(null)}>
          <div className="modal stack" style={{ maxWidth: 740, maxHeight: "86vh", overflow: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ margin: 0 }}>{L("Sabitlenmiş Yedek Karşılaştırması", "Pinned Backup Diff & Restore")}</h3>
                <small className="muted">{activeSnap.record.label} · {activeSnap.payload.entries.length} {L("kayıt", "items")}</small>
              </div>
              <button className="iconbtn" onClick={() => !restoring && setActiveSnap(null)}><X size={16} /></button>
            </div>

            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="pill" style={{ background: "rgba(239,68,68,0.14)", color: "#fca5a5" }}>
                {L("Silinenler", "Deleted")}: {activeSnap.diff.deleted.length}
              </span>
              <span className="pill" style={{ background: "rgba(245,158,11,0.14)", color: "#fcd34d" }}>
                {L("Değiştirilenler", "Modified")}: {activeSnap.diff.modified.length}
              </span>
              <span className="pill" style={{ background: "rgba(16,185,129,0.14)", color: "#6ee7b7" }}>
                {L("Sonradan Eklenenler", "Added since")}: {activeSnap.diff.added.length}
              </span>
              <span className="pill">
                {L("Aynı Kalanlar", "Unchanged")}: {activeSnap.diff.unchangedCount}
              </span>
            </div>

            {allRestorableIds.length === 0 ? (
              <div style={{ padding: 20, borderRadius: 12, background: "#161b22", textAlign: "center", color: "#94a3b8" }}>
                {L("Güncel kasada bu sabitlenmiş yedeğe göre silinen veya değiştirilen bir kayıt yok.", "No deleted or modified items compared to this pinned backup.")}
              </div>
            ) : (
              <>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <button className="ghost" onClick={toggleAll}>
                    {selected.size === allRestorableIds.length ? <CheckSquare size={14} /> : <Square size={14} />}
                    {selected.size === allRestorableIds.length ? L("Seçimi Kaldır", "Deselect All") : L("Tümünü Seç", "Select All")}
                  </button>
                  <small className="muted">
                    {selected.size} / {allRestorableIds.length} {L("seçili", "selected")}
                  </small>
                </div>

                {activeSnap.diff.deleted.length > 0 && (
                  <div className="stack" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 13, color: "#fca5a5" }}>
                      {L("Silinenler (Sabitlenende var, güncel kasada yok)", "Deleted (in snapshot, missing now)")}
                    </strong>
                    {activeSnap.diff.deleted.map((row) => (
                      <label
                        key={row.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "10px 12px",
                          borderRadius: 10,
                          background: "rgba(239,68,68,0.06)",
                          border: "1px solid rgba(239,68,68,0.2)",
                          cursor: "pointer",
                        }}
                      >
                        <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggleOne(row.id)} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: 13.5 }}>{row.pinned.name || L("(adsız)", "(untitled)")}</div>
                          <small className="muted">
                            {row.pinned.logins[0]?.user || row.pinned.url || row.pinned.kind}
                          </small>
                        </div>
                      </label>
                    ))}
                  </div>
                )}

                {activeSnap.diff.modified.length > 0 && (
                  <div className="stack" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 13, color: "#fcd34d" }}>
                      {L("Değiştirilenler (Sabitlenen vs. Güncel)", "Modified (Pinned vs. Current)")}
                    </strong>
                    {activeSnap.diff.modified.map((row) => (
                      <div
                        key={row.id}
                        style={{
                          padding: "12px 14px",
                          borderRadius: 10,
                          background: "rgba(245,158,11,0.06)",
                          border: "1px solid rgba(245,158,11,0.22)",
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        <label className="row" style={{ gap: 10, alignItems: "center", cursor: "pointer" }}>
                          <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggleOne(row.id)} />
                          <strong style={{ fontSize: 13.5 }}>{row.pinned.name || row.current.name || L("(adsız)", "(untitled)")}</strong>
                        </label>
                        <div className="stack" style={{ gap: 6, paddingLeft: 24 }}>
                          {row.changes.map((chg) => {
                            const rKey = `${row.id}:${chg.field}`;
                            const show = !chg.isSecret || revealedKeys.has(rKey);
                            const mask = (val: string) => (!val ? "—" : show ? val : "••••••••");
                            return (
                              <div key={chg.field} style={{ display: "grid", gridTemplateColumns: "110px 1fr 1fr auto", gap: 8, alignItems: "center", fontSize: 12.5 }}>
                                <span className="muted">{en ? chg.labelEn : chg.labelTr}</span>
                                <span style={{ color: "#6ee7b7", wordBreak: "break-all" }}>
                                  <small className="muted">{L("Sabitlenen:", "Pinned:")} </small>{mask(chg.pinned)}
                                </span>
                                <span style={{ color: "#fca5a5", wordBreak: "break-all" }}>
                                  <small className="muted">{L("Güncel:", "Current:")} </small>{mask(chg.current)}
                                </span>
                                {chg.isSecret && (
                                  <button type="button" className="iconbtn" onClick={() => toggleReveal(rKey)} title={show ? L("Gizle", "Hide") : L("Göster", "Reveal")}>
                                    {show ? <EyeOff size={13} /> : <Eye size={13} />}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {activeSnap.diff.added.length > 0 && (
              <div className="stack" style={{ gap: 6 }}>
                <strong style={{ fontSize: 13, color: "#94a3b8" }}>
                  {L("Sonradan Eklenenler (Bilgi amaçlı — geri yüklemede silinmez)", "Added Since Snapshot (informational — kept untouched)")}
                </strong>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {activeSnap.diff.added.map((row) => (
                    <span key={row.id} className="pill">{row.current.name || L("(adsız)", "(untitled)")}</span>
                  ))}
                </div>
              </div>
            )}

            <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button className="ghost" onClick={() => setActiveSnap(null)} disabled={restoring}>{L("Kapat", "Close")}</button>
              {allRestorableIds.length > 0 && (
                <button className="primary" onClick={() => void restoreSelected()} disabled={selected.size === 0 || restoring}>
                  <RotateCcw size={14} />
                  {restoring ? L("Geri Yükleniyor...", "Restoring...") : L(`Seçilenleri Geri Yükle (${selected.size})`, `Restore Selected (${selected.size})`)}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
