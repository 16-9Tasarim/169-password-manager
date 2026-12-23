"use client";

// v1.2.18: «Cihazlar ve Güvenlik Günlüğü» + the background watcher (device heartbeat, new-device notice, remote sign-out)
// + «Ortak bilgisayar» mode (5 min idle / 2 min in background / 1 h max, then everything on this computer is wiped).
import { useEffect, useRef, useState } from "react";
import { Globe, Laptop, LogOut, Puzzle, RefreshCw, ShieldAlert, Smartphone, Timer } from "lucide-react";
import { api } from "@/client/api";
import { sendNativeNotification } from "@/client/notifications";
import {
  describeDevice, deviceIcon, deviceId, eventLabel, isPublicMode, isStale, LOG_DAYS, PUBLIC_DIRTY_KEY, setPublicMode,
  type DeviceRow, type SecurityEvent,
} from "@/client/devices";
import { useVault, type Account } from "@/ui/state";

const KNOWN_KEY = "pm169.knownDevices";
const liveAccounts = (accounts: Account[]) => accounts.filter((a) => !a.locked && a.token && a.source !== "demo" && a.source !== "ekip");

export async function logSecurityEvent(account: Account | undefined, type: string, detail = "") {
  if (!account?.token || account.source === "demo" || account.source === "ekip") return;
  const me = describeDevice();
  await api("events", { method: "POST", token: account.token || undefined, body: { type, detail, device: me.name, deviceId: deviceId() } }).catch(() => undefined);
}

/** Runs in the background while the app is open. */
export function DeviceWatch() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const seenUnlocked = useRef<Set<string>>(new Set());
  const vRef = useRef(v);
  vRef.current = v;

  async function beat(account: Account, firstTime: boolean) {
    const me = describeDevice();
    const id = deviceId();
    try {
      const res = await api<{ ok: boolean; isNew: boolean; revoked: boolean }>("devices", { method: "POST", token: account.token || undefined, body: { id, device: me } });
      if (res.revoked) {
        // Signed out from another device: forget this device's id and the account here.
        try { window.localStorage.removeItem("pm169.deviceId"); window.sessionStorage.removeItem("pm169.deviceId"); } catch { /* ignore */ }
        vRef.current.setToast({ tone: "error", text: en ? "This device was signed out from another device." : "Bu cihazın oturumu başka bir cihazdan kapatıldı." });
        if (isPublicMode()) { await wipeThisComputer(); return; }
        await vRef.current.logout(account.accountId);
        return;
      }
      if (res.isNew) await logSecurityEvent(account, "new_device", me.public ? (en ? "shared computer" : "ortak bilgisayar") : "");
      if (firstTime) await logSecurityEvent(account, "unlock");
      // New device on the account (seen in the last 24 h, not this one) → tell the user once.
      if (isPublicMode()) return;
      const list = await api<{ devices: DeviceRow[] }>("devices", { token: account.token || undefined });
      let known: string[] | null = null;
      try { known = JSON.parse(window.localStorage.getItem(KNOWN_KEY) || "null"); } catch { known = null; }
      const ids = list.devices.map((d) => d.id);
      if (!Array.isArray(known)) { window.localStorage.setItem(KNOWN_KEY, JSON.stringify(ids)); return; }
      const fresh = list.devices.filter((d) => d.id !== id && !known!.includes(d.id) && Date.now() - Date.parse(d.firstSeen) < 86_400_000);
      for (const d of fresh) {
        void sendNativeNotification(
          en ? "New device signed in" : "Yeni cihazdan giriş",
          en ? `${d.name} — ${account.user.email}. Not you? Open «Devices» and sign it out.` : `${d.name} — ${account.user.email}. Sen değilsen «Cihazlar» ekranından oturumunu kapat.`,
          `pm169-newdev-${d.id}`,
        );
      }
      window.localStorage.setItem(KNOWN_KEY, JSON.stringify(Array.from(new Set([...known, ...ids])).slice(-200)));
    } catch { /* offline — try again later */ }
  }

  useEffect(() => {
    let stop = false;
    const tick = () => {
      if (stop || document.hidden) return;
      for (const account of liveAccounts(vRef.current.accounts)) {
        const firstTime = !seenUnlocked.current.has(account.accountId);
        seenUnlocked.current.add(account.accountId);
        void beat(account, firstTime);
      }
      // Forget locked accounts so the next unlock is logged again.
      for (const id of Array.from(seenUnlocked.current)) {
        if (!liveAccounts(vRef.current.accounts).some((a) => a.accountId === id)) seenUnlocked.current.delete(id);
      }
    };
    const first = window.setTimeout(tick, 4000);
    const timer = window.setInterval(tick, isPublicMode() ? 60_000 : 180_000);
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stop = true; window.clearTimeout(first); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveAccounts(v.accounts).map((a) => a.accountId).join(",")]);
  return null;
}

/** A shared-computer session that ended by closing the tab: clean up on the next visit. */
export function PublicLeftovers() {
  useEffect(() => {
    try {
      if (window.localStorage.getItem(PUBLIC_DIRTY_KEY) === "1" && !isPublicMode()) void wipeThisComputer();
    } catch { /* ignore */ }
  }, []);
  return null;
}

/** Removes everything this app stored on this computer, then starts again from the sign-in screen. */
export async function wipeThisComputer() {
  try { window.localStorage.clear(); } catch { /* ignore */ }
  try { window.sessionStorage.clear(); } catch { /* ignore */ }
  try { await navigator.clipboard?.writeText(""); } catch { /* ignore */ }
  try {
    const dbs = await (indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> }).databases?.();
    await Promise.all((dbs || []).map((d) => new Promise<void>((resolve) => {
      if (!d.name) return resolve();
      const req = indexedDB.deleteDatabase(d.name);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    })));
  } catch { /* ignore */ }
  try {
    const keys = await caches?.keys?.();
    await Promise.all((keys || []).map((k) => caches.delete(k)));
  } catch { /* ignore */ }
  window.location.replace("/");
}

const IDLE_MS = 5 * 60_000;
const HIDDEN_MS = 2 * 60_000;
const MAX_MS = 60 * 60_000;
const START_KEY = "pm169.publicStart";

/** «Ortak bilgisayar» session: countdown chip + automatic close. */
export function PublicSession() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [left, setLeft] = useState<number | null>(null);
  const last = useRef(Date.now());
  const hiddenAt = useRef<number | null>(null);
  const on = typeof window !== "undefined" && isPublicMode();
  const anyOpen = v.accounts.some((a) => !a.locked);
  useEffect(() => {
    if (!on) return;
    let start = Number(window.sessionStorage.getItem(START_KEY) || 0);
    if (!start) { start = Date.now(); window.sessionStorage.setItem(START_KEY, String(start)); }
    const poke = () => { last.current = Date.now(); };
    const vis = () => { hiddenAt.current = document.hidden ? Date.now() : null; if (!document.hidden) poke(); };
    const events = ["mousemove", "mousedown", "keydown", "touchstart", "wheel"];
    events.forEach((e) => window.addEventListener(e, poke, { passive: true }));
    document.addEventListener("visibilitychange", vis);
    const timer = window.setInterval(() => {
      const now = Date.now();
      const idleLeft = IDLE_MS - (now - last.current);
      const maxLeft = MAX_MS - (now - start);
      const hiddenLeft = hiddenAt.current ? HIDDEN_MS - (now - hiddenAt.current) : Infinity;
      const rest = Math.min(idleLeft, maxLeft, hiddenLeft);
      setLeft(rest);
      if (rest <= 0) {
        window.clearInterval(timer);
        const acc = v.accounts.find((a) => !a.locked && a.token);
        void logSecurityEvent(acc, "session_expired").finally(() => void wipeThisComputer());
      }
    }, 1000);
    return () => { window.clearInterval(timer); events.forEach((e) => window.removeEventListener(e, poke)); document.removeEventListener("visibilitychange", vis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  if (!on || left === null || !anyOpen) return null;
  const s = Math.max(0, Math.ceil(left / 1000));
  const mm = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, "0");
  return (
    <div className={`public-chip ${s < 60 ? "soon" : ""}`} data-testid="public-chip" role="status">
      <Timer size={14} />
      <span>{en ? `Shared computer · closes in ${mm}:${ss}` : `Ortak bilgisayar · oturum ${mm}:${ss} sonra kapanacak`}</span>
      <button type="button" className="ghost small" data-testid="public-end" onClick={() => void wipeThisComputer()}><LogOut size={13} />{en ? "End & wipe now" : "Şimdi bitir ve temizle"}</button>
    </div>
  );
}

/** Check box on the sign-in screens (web only; the desktop app is always «my computer»). */
export function PublicModeToggle({ en }: { en: boolean }) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(isPublicMode()); }, []);
  const desktop = typeof window !== "undefined" && Boolean((window as unknown as { desktopBridge?: unknown }).desktopBridge);
  if (desktop) return null;
  return (
    <label className="public-toggle" data-testid="public-toggle">
      <input type="checkbox" checked={on} onChange={(e) => { setPublicMode(e.target.checked); setOn(e.target.checked); }} />
      <span>
        <strong>{en ? "This is not my device" : "Bu benim cihazım değil"}</strong>
        <small className="muted">{en ? "Nothing is remembered; closes after 5 idle minutes (1 hour at most)." : "Hiçbir şey hatırlanmaz; 5 dakika dokunulmazsa (en çok 1 saat) kendiliğinden kapanır."}</small>
      </span>
    </label>
  );
}

function DeviceGlyph({ kind }: { kind: DeviceRow["kind"] }) {
  const i = deviceIcon(kind);
  return i === "laptop" ? <Laptop size={18} /> : i === "phone" ? <Smartphone size={18} /> : i === "puzzle" ? <Puzzle size={18} /> : <Globe size={18} />;
}

function when(iso: string, en: boolean) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const mins = Math.round((Date.now() - t) / 60_000);
  if (mins < 2) return en ? "active now" : "şimdi aktif";
  if (mins < 60) return en ? `${mins} min ago` : `${mins} dk önce`;
  return new Date(t).toLocaleString(en ? "en-GB" : "tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function DevicesView() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const account = v.accounts.find((a) => a.accountId === v.active && !a.locked && a.token) || liveAccounts(v.accounts)[0];
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const me = typeof window !== "undefined" ? deviceId() : "";
  async function load() {
    if (!account?.token) return;
    setBusy(true);
    try {
      const [d, e] = await Promise.all([
        api<{ devices: DeviceRow[] }>("devices", { token: account.token || undefined }),
        api<{ events: SecurityEvent[] }>("events", { token: account.token || undefined }),
      ]);
      setDevices(d.devices.sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : b.lastSeen.localeCompare(a.lastSeen))));
      setEvents(e.events.sort((a, b) => b.at.localeCompare(a.at)));
    } catch {
      v.setToast({ tone: "error", text: en ? "Could not load the list (offline?)." : "Liste yüklenemedi (internet yok mu?)." });
    } finally { setBusy(false); }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [account?.accountId]);
  async function revoke(d: DeviceRow) {
    if (!account?.token) return;
    await api("devices/revoke", { method: "POST", token: account.token || undefined, body: { id: d.id } });
    await logSecurityEvent(account, "device_revoked", d.name);
    v.setToast({ text: en ? "That device will be signed out within a minute (when it is online)." : "O cihazın oturumu, internete bağlıysa bir dakika içinde kapanacak." });
    void load();
  }
  async function forget(d: DeviceRow) {
    if (!account?.token) return;
    await api("devices", { method: "DELETE", token: account.token || undefined, body: { id: d.id } });
    void load();
  }
  if (!account) {
    return <div className="stack"><h2>{en ? "Devices & security log" : "Cihazlar ve Güvenlik Günlüğü"}</h2><p className="muted">{en ? "Unlock a 169 PM vault to see its devices." : "Cihazlarını görmek için bir 169 PM kasası aç."}</p></div>;
  }
  return (
    <div className="stack devices-view" data-testid="devices-view">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <h2 style={{ margin: 0 }}>{en ? "Devices & security log" : "Cihazlar ve Güvenlik Günlüğü"}</h2>
          <p className="muted small" style={{ margin: "4px 0 0" }}>{account.user.email} · {en ? `log kept for ${LOG_DAYS} days` : `günlük ${LOG_DAYS} gün tutulur`}</p>
        </div>
        <button type="button" className="ghost small" onClick={() => void load()} disabled={busy}><RefreshCw size={14} className={busy ? "spin" : ""} />{en ? "Refresh" : "Yenile"}</button>
      </div>

      <section className="set-card">
        <h3 style={{ marginTop: 0 }}>{en ? "Devices" : "Cihazlar"}</h3>
        {devices.length === 0 && <p className="muted small">{busy ? "…" : (en ? "No devices yet — this list fills from v1.2.18 on." : "Henüz cihaz yok — liste v1.2.18'den itibaren dolar.")}</p>}
        <div className="device-list">
          {devices.map((d) => (
            <div key={d.id} className={`device-row ${d.revoked ? "revoked" : ""}`} data-testid="device-row">
              <span className="device-ico"><DeviceGlyph kind={d.kind} /></span>
              <div className="device-meta">
                <strong>{d.name}{d.id === me && <span className="pill open">{en ? "this device" : "bu cihaz"}</span>}{d.public && <span className="pill">{en ? "shared computer" : "ortak bilgisayar"}</span>}</strong>
                <span className="muted small">
                  {d.revoked ? (en ? "signed out" : "oturumu kapatıldı") : isStale(d.lastSeen) ? (en ? "old — not seen for 2 weeks" : "eski — 2 haftadır görünmedi") : when(d.lastSeen, en)}
                  {d.conn && ` · ${d.conn === "mobil" ? (en ? "mobile data" : "mobil veri") : d.conn === "wifi" ? "Wi-Fi" : d.conn}`}
                  {` · ${en ? "first" : "ilk"} ${new Date(d.firstSeen).toLocaleDateString(en ? "en-GB" : "tr-TR")}`}
                </span>
              </div>
              {d.id !== me && !d.revoked && <button type="button" className="ghost small danger" data-testid="device-revoke" onClick={() => void revoke(d)}><LogOut size={14} />{en ? "Sign out" : "Oturumu kapat"}</button>}
              {d.id !== me && (d.revoked || isStale(d.lastSeen)) && <button type="button" className="ghost small" onClick={() => void forget(d)}>{en ? "Remove from list" : "Listeden kaldır"}</button>}
            </div>
          ))}
        </div>
        <p className="muted small"><ShieldAlert size={13} /> {en ? "Signing out works at once if that device is online; otherwise when it next connects." : "Oturumu kapatma, o cihaz internete bağlıysa hemen; değilse bağlandığı an çalışır."}</p>
      </section>

      <section className="set-card">
        <h3 style={{ marginTop: 0 }}>{en ? `Security log (last ${LOG_DAYS} days)` : `Güvenlik günlüğü (son ${LOG_DAYS} gün)`}</h3>
        {events.length === 0 && <p className="muted small">{en ? "Nothing yet." : "Henüz kayıt yok."}</p>}
        <div className="event-list">
          {events.map((e) => (
            <div key={e.id} className={`event-row ev-${e.type}`} data-testid="event-row">
              <span className="event-time">{new Date(e.at).toLocaleString(en ? "en-GB" : "tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              <span className="event-type">{eventLabel(e.type, en)}{e.detail && <span className="muted"> · {e.detail}</span>}</span>
              <span className="muted small event-dev">{e.device}{e.deviceId === me ? (en ? " (this device)" : " (bu cihaz)") : ""}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
