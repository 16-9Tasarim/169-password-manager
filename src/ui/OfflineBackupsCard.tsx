"use client";

import { useEffect, useRef, useState } from "react";
import { HardDrive, RefreshCw, ShieldCheck } from "lucide-react";
import {
  createSelfContainedOfflineBackup,
  unlockSelfContainedOfflineBackup,
  listOfflineBackups,
  saveOfflineBackup,
  type RotatingBackupSummary,
} from "@/client/offlineBackup";
import { generateVaultKeyV2 } from "@/client/cryptoV2";
import { generateSecretKey, readLocalSecretKey, saveLocalSecretKey } from "@/client/secretKey";
import { useVault, type Account } from "@/ui/state";

// v1.2.15: the same backup the button makes, also taken automatically (see AutoOfflineBackup).
export async function makeOfflineBackup(account: Account) {
  const email = account.user.email;
  let sk = await readLocalSecretKey(email);
  if (!sk) {
    sk = (await generateSecretKey()).formatted;
    await saveLocalSecretKey(email, sk, { rememberDevice: true });
  }
  // v1.2.48: the backup is locked with the key that comes from the master password (vaultRaw), not with a fixed
  // word that anyone could read in the source. Opening it needs the master password + this device's Secret Key;
  // the master password's salt is saved in the backup (it is not secret) so it opens fully offline.
  if (!account.vaultRaw || !account.user.kdfSalt) throw new Error("vault_locked");
  const vk = await generateVaultKeyV2();
  const live = account.items.filter((i) => !i.deletedAt);
  const envelope = await createSelfContainedOfflineBackup({
    uid: account.user.id || email,
    email,
    pin: account.vaultRaw,
    masterKdfSalt: account.user.kdfSalt,
    secretKey: sk,
    vaultKeyRaw32: vk.raw,
    itemCount: live.length,
    payload: { email, twoFactor: Boolean(account.secrets?.totpEnabled && account.secrets.totpSecret), items: live.map((i) => ({ id: i.id, data: i.data })), savedAt: new Date().toISOString() },
  });
  // v1.2.52: saving also removes the older, weaker backups, so prove first that this one opens and is complete.
  const check = await unlockSelfContainedOfflineBackup<{ items?: unknown[] }>({ backup: envelope, pin: account.vaultRaw, secretKey: sk });
  if (check.payload.items?.length !== live.length) throw new Error("backup_check_failed");
  const summary = await saveOfflineBackup(email, envelope);
  try { window.localStorage.setItem(`pm169.autoBackupAt.${email}`, String(Date.now())); } catch { /* blocked */ }
  return summary;
}

export function lastBackupAt(email: string) {
  try { return Number(window.localStorage.getItem(`pm169.autoBackupAt.${email}`) || 0); } catch { return 0; }
}

/** Automatic offline backup: 1 minute after unlock, then checked every hour; one new copy per day per account
 *  (the 3 daily + 2 weekly + 1 monthly rotation keeps itself tidy). Ekip Merkezi accounts have their own backups. */
export function AutoOfflineBackup() {
  const v = useVault();
  const ref = useRef(v.accounts);
  ref.current = v.accounts;
  const key = v.accounts.filter((a) => !a.locked && a.source !== "ekip").map((a) => a.user.email).join("|");
  useEffect(() => {
    if (!key) return;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        for (const a of ref.current) {
          if (a.locked || a.source === "ekip" || !a.items.length) continue;
          if (Date.now() - lastBackupAt(a.user.email) < 20 * 3600_000) continue;
          await makeOfflineBackup(a).catch(() => undefined);
        }
      } finally {
        running = false;
      }
    };
    const first = window.setTimeout(() => void run(), 60_000);
    const timer = window.setInterval(() => void run(), 3600_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [key]);
  return null;
}

export function OfflineBackupsCard({ account }: { account: Account }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const email = account.user.email;
  const [summary, setSummary] = useState<RotatingBackupSummary>({
    totalCopies: 0,
    maxCopies: 6,
    dailyCount: 0,
    weeklyCount: 0,
    monthlyCount: 0,
    slots: [],
  });
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(() => lastBackupAt(email));

  async function refreshList() {
    const data = await listOfflineBackups(email);
    setSummary(data);
  }

  useEffect(() => {
    void refreshList();
  }, [email]);

  async function backupNow() {
    setBusy(true);
    try {
      const updated = await makeOfflineBackup(account);
      setSummary(updated);
      setLast(Date.now());
      v.setToast({
        text: en
          ? "Encrypted offline backup saved atomically."
          : "Şifreli yerel yedek atomik olarak kaydedildi.",
      });
    } catch {
      v.setToast({
        text: en ? "Could not save offline backup." : "Yerel yedek kaydedilemedi.",
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="card stack"
      data-testid="offline-backups-card"
      style={{ padding: 16, border: "1px solid rgba(110,231,183,0.28)" }}
    >
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div className="row" style={{ alignItems: "center", gap: 8 }}>
          <HardDrive size={18} />
          <strong>
            {en
              ? "Offline backup on this computer"
              : "Bu bilgisayarda çevrimdışı yedek"}
          </strong>
        </div>
        <span className="pill open">
          <ShieldCheck size={12} /> {summary.totalCopies}/{summary.maxCopies}
        </span>
      </div>

      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        {en
          ? "Taken automatically once a day while the vault is open — you do not need to press anything. The last 3 days, 2 weeks and 1 month are kept (6 copies), encrypted; older ones are replaced by themselves."
          : "Kasa açıkken her gün kendiliğinden alınır; bir şeye basmana gerek yok. Son 3 gün, 2 hafta ve 1 ayın kopyası şifreli olarak saklanır (6 kopya); eskiler kendiliğinden yenilenir."}
      </p>
      <p className="muted" style={{ fontSize: 12.5, margin: 0 }} data-testid="offline-backup-last">
        {last
          ? (en ? `Last backup: ${new Date(last).toLocaleString("en-GB")} · automatic` : `Son yedek: ${new Date(last).toLocaleString("tr-TR")} · otomatik açık`)
          : (en ? "First automatic backup: about a minute after unlocking." : "İlk otomatik yedek: kasa açıldıktan yaklaşık 1 dakika sonra.")}
      </p>

      <BackupLocationRow en={en} />

      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <span className="pill">{en ? "Daily" : "Günlük"}: {summary.dailyCount}/3</span>
        <span className="pill">{en ? "Weekly" : "Haftalık"}: {summary.weeklyCount}/2</span>
        <span className="pill">{en ? "Monthly" : "Aylık"}: {summary.monthlyCount}/1</span>
      </div>

      {summary.slots.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          {summary.slots.map((s) => (
            <div key={s.slot} className="row" style={{ justifyContent: "space-between", fontSize: 12, opacity: 0.9 }}>
              <code>{s.slot}</code>
              <span>{s.periodKey} · {s.itemCount} {en ? "items" : "kayıt"}</span>
              <span className="muted">{Math.max(1, Math.round(s.sizeBytes / 1024))} KB</span>
            </div>
          ))}
        </div>
      )}

      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="primary" disabled={busy} onClick={() => void backupNow()}>
          <HardDrive size={14} /> {busy ? (en ? "Saving..." : "Kaydediliyor...") : (en ? "Back up now" : "Şimdi de yedekle")}
        </button>
        <button type="button" className="ghost" onClick={() => void refreshList()}>
          <RefreshCw size={14} /> {en ? "Refresh" : "Yenile"}
        </button>
      </div>
    </section>
  );
}

// v1.2.18: where the backups are (Documents\169 Password Manager\Yedekler by default) — change it, open it, reset it.
type LocationBridge = {
  backupLocation?: () => Promise<{ dir: string; isDefault: boolean }>;
  backupLocationChoose?: () => Promise<{ dir: string; changed: boolean; moved?: number }>;
  backupLocationReset?: () => Promise<{ dir: string; changed: boolean; moved?: number }>;
  backupLocationOpen?: () => Promise<string>;
};
function BackupLocationRow({ en }: { en: boolean }) {
  const v = useVault();
  const bridge = (typeof window !== "undefined" ? (window as unknown as { desktopBridge?: LocationBridge }).desktopBridge : undefined);
  const [loc, setLoc] = useState<{ dir: string; isDefault: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!bridge?.backupLocation) return;
    void bridge.backupLocation().then(setLoc).catch(() => setLoc(null));
  }, [bridge]);
  if (!bridge?.backupLocation) return null;
  async function run(fn?: () => Promise<{ dir: string; changed: boolean; moved?: number }>) {
    if (!fn) return;
    setBusy(true);
    try {
      const res = await fn();
      if (res.changed) {
        const next = await bridge!.backupLocation!();
        setLoc(next);
        v.setToast({ text: en ? "Backup folder changed — existing backups were moved." : "Yedek klasörü değişti; mevcut yedekler oraya taşındı." });
      }
    } catch {
      v.setToast({ tone: "error", text: en ? "The folder could not be used. Pick another one." : "Bu klasör kullanılamadı. Başka bir klasör seç." });
    } finally { setBusy(false); }
  }
  return (
    <div className="backup-loc" data-testid="backup-location">
      <span className="muted small">{en ? "Backup folder" : "Yedek klasörü"}</span>
      <code className="backup-loc-path" title={loc?.dir || ""}>{loc?.dir || "…"}</code>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="ghost small" data-testid="backup-loc-open" onClick={() => void bridge.backupLocationOpen?.()}>{en ? "Open folder" : "Klasörü aç"}</button>
        <button type="button" className="ghost small" data-testid="backup-loc-change" disabled={busy} onClick={() => void run(bridge.backupLocationChoose)}>{en ? "Change folder" : "Klasörü değiştir"}</button>
        {loc && !loc.isDefault && <button type="button" className="ghost small" disabled={busy} onClick={() => void run(bridge.backupLocationReset)}>{en ? "Back to Documents" : "Belgeler'e geri al"}</button>}
      </div>
    </div>
  );
}
