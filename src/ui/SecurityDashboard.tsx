"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Copy, ExternalLink, KeyRound, LifeBuoy, MonitorSmartphone, RefreshCw, ScanSearch, Share2, ShieldAlert, ShieldCheck, ShieldOff, User, X } from "lucide-react";
import {
  BREACH_EVENT,
  breachDue,
  buildDashboard,
  changedItems,
  liveKeys,
  loadBreachStore,
  mergeScan,
  resultsFor,
  saveBreachStore,
  scannedRows,
  scanTargets,
  type BreachResults,
  type BreachStore,
  type DashRow,
} from "@/client/dashboard";
import { scanPasswords } from "@/client/hibp";
import { DEFAULT_GEN, entropyOf, generatePassword, passwordChangeUrl, strengthLabel } from "@/client/passwords";
import { entryPassword, normalizeEntry, type OpenItem } from "@/client/types";
import { useVault } from "@/ui/state";
import { ItemGlyph } from "@/ui/marks";
import { AccountTag, scopeAccounts } from "@/ui/accountScope";

type Tab = "summary" | "top" | "breached" | "weak" | "reused" | "expired" | "safe";

function useBreachStore() {
  const [store, setStore] = useState<BreachStore>({ enabled: false, accounts: {} });
  useEffect(() => {
    const sync = () => setStore(loadBreachStore());
    sync();
    window.addEventListener(BREACH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(BREACH_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return store;
}

function ownerMap(accounts: { accountId: string; locked: boolean; items: OpenItem[] }[]) {
  const map = new Map<string, string>();
  for (const account of accounts) if (!account.locked) for (const item of account.items) map.set(item.id, account.accountId);
  return map;
}

/**
 * Background breach monitoring: when enabled and the vault is unlocked, re-scans every 24h and
 * checks new/edited passwords right away. Silent; warns with a toast when new breaches appear.
 */
export function BreachMonitor() {
  const v = useVault();
  const store = useBreachStore();
  const running = useRef(false);
  const unlocked = v.accounts.filter((a) => !a.locked);
  const signature = unlocked.map((a) => `${a.accountId}:${a.items.map((i) => `${i.id}.${i.revision}.${i.deletedAt ? 1 : 0}`).join(",")}`).join("|");

  const run = useCallback(async () => {
    if (running.current) return;
    const current = loadBreachStore();
    if (!current.enabled) return;
    running.current = true;
    try {
      let newTotal = 0;
      for (const account of v.accounts.filter((a) => !a.locked)) {
        const live = account.items.filter((item) => !item.deletedAt && entryPassword(item.data));
        const state = current.accounts[account.accountId];
        const full = breachDue(state);
        const targets = full ? live : changedItems(live, state);
        if (!full && !targets.length) continue;
        // v1.2.22: every login of a record is checked, not only the first one.
        const { units, passwords } = scanTargets(targets);
        const scan = await scanPasswords(passwords, { concurrency: 4 });
        const scanned = scannedRows(units, scan.counts);
        if (!scanned.length && scan.failed) continue;
        const fresh = loadBreachStore();
        const merged = mergeScan(fresh.accounts[account.accountId], scanned, liveKeys(live), full && scan.failed === 0);
        fresh.accounts[account.accountId] = merged.state;
        saveBreachStore(fresh);
        newTotal += merged.newlyBreached.length;
      }
      if (newTotal > 0) {
        v.setToast({ text: v.settings.lang === "en" ? `Breach monitoring: ${newTotal} password(s) newly found in data breaches. Open Security to review.` : `Sızıntı izleme: ${newTotal} şifren yeni veri sızıntılarında bulundu. İncelemek için Güvenlik bölümünü aç.`, tone: "error" });
      }
    } catch {
      /* offline: retry on next change/interval */
    } finally {
      running.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, v.accounts]);

  useEffect(() => {
    if (!store.enabled || !unlocked.length) return;
    const timer = window.setTimeout(() => void run(), 2500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.enabled, signature, run]);

  useEffect(() => {
    if (!store.enabled) return;
    const timer = window.setInterval(() => void run(), 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [store.enabled, run]);
  return null;
}

export function useSecurityBadge() {
  const store = useBreachStore();
  if (!store.enabled) return 0;
  return Object.values(store.accounts).reduce((sum, state) => sum + (state.newBreaches?.length || 0), 0);
}

function Donut({ good, bad, safe, total, labels }: { good: number; bad: number; safe: number; total: number; labels: { good: string; bad: string; safe: string; total: string } }) {
  const r = 62;
  const c = 2 * Math.PI * r;
  const parts = [
    { key: "good", value: good, color: "#10b981", label: labels.good },
    { key: "bad", value: bad, color: "#ef4444", label: labels.bad },
    { key: "safe", value: safe, color: "#64748b", label: labels.safe },
  ];
  let offset = 0;
  return (
    <div className="sec-donut-wrap">
      <svg className="sec-donut" viewBox="0 0 160 160" role="img" aria-label={labels.total}>
        <circle cx="80" cy="80" r={r} fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="16" />
        {total > 0 &&
          parts.map((part) => {
            const len = (part.value / total) * c;
            const el = (
              <circle
                key={part.key}
                cx="80"
                cy="80"
                r={r}
                fill="none"
                stroke={part.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(0, len - (part.value && part.value < total ? 2 : 0))} ${c}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 80 80)"
              />
            );
            offset += len;
            return el;
          })}
        <text x="80" y="76" textAnchor="middle" className="sec-donut-num">{total}</text>
        <text x="80" y="96" textAnchor="middle" className="sec-donut-sub">{labels.total}</text>
      </svg>
      <ul className="sec-legend">
        {parts.map((part) => (
          <li key={part.key}>
            <i style={{ background: part.color }} />
            <span>{part.label}</span>
            <b>{part.value}</b>
            <em>{total ? Math.round((part.value / total) * 100) : 0}%</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** v1.2.13: the standard address big sites use for «change password» (/.well-known/change-password); the browser lands on the right page. */
function changePageOf(raw?: string) {
  const u = String(raw || "").trim();
  if (!u) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
    if (!/\./.test(url.hostname)) return "";
    return `${url.protocol}//${url.hostname}/.well-known/change-password`;
  } catch { return ""; }
}

export function SecurityDashboard() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const L = (tr: string, eng: string) => (en ? eng : tr);
  const store = useBreachStore();
  const [tab, setTab] = useState<Tab>("summary");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanError, setScanError] = useState("");
  const [rotating, setRotating] = useState<DashRow | null>(null);
  // v1.2.22: the dashboard is per account — the one picked in the account bar (Kişisel, Ofis, Ekip Merkezi),
  // or every account with a label on each row when «Tüm hesaplar» is picked.
  const accounts = scopeAccounts(v.accounts, v.active);
  const multi = accounts.length > 1;
  const items = accounts.flatMap((a) => a.items);
  const owners = ownerMap(v.accounts);
  const accountOf = (item: OpenItem) => v.accounts.find((a) => a.accountId === (owners.get(item.id) || item.ownerEmail));
  const perAccount = useMemo(() => accounts.map((a) => {
    const d = buildDashboard(a.items, store.enabled ? resultsFor(store.accounts[a.accountId]) : null);
    return { account: a, score: d.score, problems: new Set([...d.breached, ...d.reused, ...d.weak, ...d.expired].map((r) => r.key || r.item.id)).size, breached: d.breached.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [accounts.map((a) => `${a.accountId}:${a.items.length}`).join("|"), store]);

  const breaches = useMemo<BreachResults | null>(() => {
    if (!store.enabled) return null;
    const out: BreachResults = {};
    let any = false;
    for (const account of accounts) {
      const state = store.accounts[account.accountId];
      if (state && Object.keys(state.results).length) any = true;
      Object.assign(out, resultsFor(state));
    }
    return any ? out : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, items.length, v.active]);

  const dash = useMemo(() => buildDashboard(items, breaches), [items, breaches]);

  const lastScan = accounts
    .map((a) => store.accounts[a.accountId]?.lastBreachScanAt || "")
    .filter(Boolean)
    .sort()[0] || "";
  const newCount = accounts.reduce((sum, a) => sum + (store.accounts[a.accountId]?.newBreaches?.length || 0), 0);

  // Opening the dashboard marks newly discovered breaches as seen.
  useEffect(() => {
    if (!newCount) return;
    const fresh = loadBreachStore();
    for (const state of Object.values(fresh.accounts)) state.newBreaches = [];
    saveBreachStore(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setEnabled(next: boolean) {
    const fresh = loadBreachStore();
    fresh.enabled = next;
    saveBreachStore(fresh);
    if (!next) setScanError("");
  }

  async function scanNow() {
    if (progress) return;
    setScanError("");
    const fresh = loadBreachStore();
    if (!fresh.enabled) {
      fresh.enabled = true;
      saveBreachStore(fresh);
    }
    // v1.2.22: every login of every record (a record can hold several logins).
    const targetsByAccount = accounts.map((a) => {
      const live = a.items.filter((i) => !i.deletedAt && entryPassword(i.data));
      return { account: a, live, ...scanTargets(live) };
    });
    const uniqueTotal = new Set(targetsByAccount.flatMap((row) => row.passwords)).size;
    setProgress({ done: 0, total: uniqueTotal });
    try {
      let newly = 0;
      let failed = 0;
      let doneBefore = 0;
      for (const row of targetsByAccount) {
        const scan = await scanPasswords(row.passwords, {
          concurrency: 4,
          onProgress: (done) => setProgress({ done: Math.min(uniqueTotal, doneBefore + done), total: uniqueTotal }),
        });
        doneBefore += new Set(row.passwords).size;
        failed += scan.failed;
        const scanned = scannedRows(row.units, scan.counts);
        const latest = loadBreachStore();
        const merged = mergeScan(latest.accounts[row.account.accountId], scanned, liveKeys(row.live), scan.failed === 0);
        latest.accounts[row.account.accountId] = merged.state;
        saveBreachStore(latest);
        newly += merged.newlyBreached.length;
      }
      if (failed) setScanError(L(`${failed} şifre kontrol edilemedi (bağlantı sorunu). Lütfen tekrar dene.`, `${failed} password(s) could not be checked (connection problem). Please try again.`));
      else v.setToast({ text: newly ? L(`Tarama bitti: ${newly} yeni sızdırılmış şifre bulundu.`, `Scan finished: ${newly} newly breached password(s).`) : L("Sızıntı taraması tamamlandı.", "Breach scan completed."), tone: newly ? "error" : "ok" });
    } catch {
      setScanError(L("HIBP servisine ulaşılamadı. İnternet bağlantını kontrol et.", "Could not reach the HIBP service. Check your internet connection."));
    } finally {
      setProgress(null);
    }
  }

  async function toggleSafe(item: OpenItem) {
    const owner = owners.get(item.id) || item.ownerEmail;
    try {
      await v.saveItem(owner, { ...item.data, safe: !item.data.safe }, item);
    } catch {
      v.setToast({ text: L("Güvenli liste güncellenemedi.", "Could not update the safelist."), tone: "error" });
    }
  }

  // v1.2.22: open the record on the very login that has the problem — framed and explained in the editor.
  function openItem(row: DashRow) {
    const item = row.item;
    const owner = owners.get(item.id) || item.ownerEmail;
    v.setEditor({ email: owner, item, draft: item.data, focus: { loginId: row.loginId || item.data.logins[0]?.id || "", user: row.user || "", reason: reasonText(row) } });
  }

  // v1.2.11: one short to-do list — breached first, then re-used, weak, old; each record once.
  const topRisks: DashRow[] = (() => {
    const seen = new Set<string>();
    const out: DashRow[] = [];
    for (const list of [dash.breached, dash.reused, dash.weak, dash.expired]) {
      for (const row of list) { const k = row.key || row.item.id; if (out.length >= 20) break; if (seen.has(k)) continue; seen.add(k); out.push(row); }
    }
    return out;
  })();
  const tabs: [Tab, string, number | null][] = [
    ["summary", L("Özet", "Summary"), null],
    ["top", L("En riskli 20", "Top 20 risks"), topRisks.length],
    ["breached", L("Sızdırılmış", "Breached"), breaches ? dash.breached.length : null],
    ["weak", L("Zayıf", "Weak"), dash.weak.length],
    ["reused", L("Tekrar Kullanılan", "Re-used"), dash.reused.length],
    ["expired", L("Süresi Dolan", "Expired"), dash.expired.length],
    ["safe", L("Yoksayılanlar", "Ignored"), dash.safe.length],
  ];

  const rows: DashRow[] = tab === "top" ? topRisks : tab === "breached" ? dash.breached : tab === "weak" ? dash.weak : tab === "reused" ? dash.reused : tab === "expired" ? dash.expired : tab === "safe" ? dash.safe : [];

  function reasonText(row: DashRow): string {
    if (row.reason === "breached") return L(`Sızıntılarda ${row.detail} kez görüldü`, `Seen ${row.detail} times in breaches`);
    if (row.reason === "weak") return L(`Zayıf şifre (${row.detail} bit)`, `Weak password (${row.detail} bits)`);
    if (row.reason === "reused") return L(`${row.detail} kayıtta aynı şifre`, `Same password in ${row.detail} entries`);
    if (row.reason === "expired") return row.detail === "date" ? L("Son kullanma tarihi geçti", "Expiry date passed") : L(`${row.detail} gündür değiştirilmedi`, `Not changed for ${row.detail} days`);
    if (row.reason === "safe") return L("Güvenli listede", "Safelisted");
    return row.reason;
  }

  const criticalValue = !store.enabled
    ? L("Kapalı", "Off")
    : breaches
      ? String(dash.breached.length)
      : L("Taranmadı", "Not scanned");

  const insights = [
    {
      id: "critical" as Tab,
      sev: L("Kritik", "Critical"),
      tone: "critical",
      title: L("Sızdırılmış şifreler", "Breached passwords"),
      desc: L("Have I Been Pwned veri sızıntılarında bulunan şifreler", "Passwords found in Have I Been Pwned data breaches"),
      value: criticalValue,
    },
    {
      id: "reused" as Tab,
      sev: L("Yüksek", "High"),
      tone: "high",
      title: L("Tekrar kullanılan + çok zayıf", "Re-used + very weak"),
      desc: L("Aynı şifreyi birden çok yerde kullanan veya çok zayıf kayıtlar", "Entries reusing a password or using a very weak one"),
      value: String(dash.high.length),
    },
    {
      id: "expired" as Tab,
      sev: L("Orta", "Medium"),
      tone: "medium",
      title: L("Zayıf veya süresi dolan", "Weak or expired"),
      desc: L("Zayıf şifreler ve 1 yıldan uzun süredir değiştirilmeyenler", "Weak passwords and ones unchanged for over a year"),
      value: String(dash.medium.length),
    },
  ];

  const sharedCount = dash.shared;
  const deviceCount = accounts.length ? 1 : 0;

  const fmt = (iso: string) => {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "";
    return new Date(t).toLocaleString(en ? "en-GB" : "tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="sec">
      <div className="sec-head">
        <span className="badge-icon personal"><ShieldCheck size={18} strokeWidth={1.75} /></span>
        <div>
          <h2>{L("Güvenlik Paneli", "Security Dashboard")}</h2>
          <p className="muted">{L(`${dash.total} şifre incelendi · güvenlik puanı ${dash.score}/100`, `${dash.total} passwords analysed · security score ${dash.score}/100`)}{!multi && accounts[0] ? L(` · yalnız bu hesap`, ` · this account only`) : ""}</p>
        </div>
      </div>
      {/* v1.2.22: «Tüm hesaplar» — one score card per account; tap to look at that account alone */}
      {multi && (
        <div className="sec-accounts" data-testid="sec-accounts">
          {perAccount.map((row) => (
            <button key={row.account.accountId} type="button" className="sec-account" data-testid="sec-account" onClick={() => v.setActive(row.account.accountId)}
              title={L("Yalnız bu hesabın güvenliğini göster", "Show only this account's security")}>
              <AccountTag account={row.account} />
              <span className="sec-account-score"><b>{row.score}</b>/100</span>
              <span className={`sec-account-probs ${row.breached ? "critical" : row.problems ? "warn" : "ok"}`}>
                {row.breached ? L(`${row.breached} sızdırılmış`, `${row.breached} breached`) : row.problems ? L(`${row.problems} sorun`, `${row.problems} issues`) : L("Sorun yok", "All good")}
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      )}
      <div className="tabs sec-tabs" role="tablist">
        {tabs.map(([id, label, count]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`ghost ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
            {label}{count !== null && <span className="sec-tab-count">{count}</span>}
          </button>
        ))}
      </div>

      {tab === "summary" ? (
        <>
          <div className="sec-grid">
            <section className="sec-card">
              <h3>{L("Şifre Sağlığı", "Password Health")}</h3>
              <Donut
                good={dash.good}
                bad={dash.bad}
                safe={dash.safe.length}
                total={dash.total}
                labels={{ good: L("İyi", "Good"), bad: L("Sorunlu", "Bad"), safe: L("Güvenli Liste", "Safelisted"), total: L("şifre", "passwords") }}
              />
            </section>
            <section className="sec-card">
              <h3>{L("Güvenlik Bulguları", "Security Insights")}</h3>
              <div className="sec-insights">
                {insights.map((card) => (
                  <button key={card.sev} className={`sec-insight ${card.tone}`} onClick={() => setTab(card.id)}>
                    <span className="sec-sev">{card.sev}</span>
                    <span className="sec-insight-text"><strong>{card.title}</strong><small>{card.desc}</small></span>
                    <b className="sec-insight-num">{card.value}</b>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            </section>
          </div>

          <section className="sec-card sec-monitor">
            <div className="sec-monitor-head">
              <span className="badge-icon personal"><ScanSearch size={18} strokeWidth={1.75} /></span>
              <div className="sec-monitor-title">
                <h3>{L("Ücretsiz Veri Sızıntısı Taraması", "Free Data Breach Scan")}</h3>
                <p className="muted">{L("Dark Web ve veri sızıntısı izleme · Have I Been Pwned (k-Anonymity)", "Dark web & breach monitoring · Have I Been Pwned (k-Anonymity)")}</p>
              </div>
              <label className="sec-toggle">
                <span>{store.enabled ? L("İzleme açık", "Monitoring on") : L("İzleme kapalı", "Monitoring off")}</span>
                <button type="button" role="switch" aria-checked={store.enabled} aria-label={L("Veri Sızıntısı İzleme (HIBP)", "Breach monitoring (HIBP)")} className="switch" onClick={() => setEnabled(!store.enabled)} />
              </label>
              <button className="primary" disabled={Boolean(progress)} onClick={() => void scanNow()}>
                <ScanSearch size={15} />{progress ? L("Taranıyor…", "Scanning…") : L("Şimdi Tara", "Scan Now")}
              </button>
            </div>
            {progress && (
              <div className="sec-progress" aria-live="polite">
                <div className="bar"><i style={{ width: `${pct}%` }} /></div>
                <span>{progress.done} / {progress.total} · %{pct}</span>
              </div>
            )}
            {scanError && <p className="sec-error">{scanError}</p>}
            <p className="sec-note">
              <ShieldCheck size={14} />
              {L("Şifreler cihazdan çıkmaz, yalnızca özetin ilk 5 karakteri ücretsiz HIBP servisiyle karşılaştırılır.", "Passwords never leave your device; only the first 5 characters of the hash are compared with the free HIBP service.")}
            </p>
            <p className="muted sec-auto">
              {store.enabled
                ? L(`Otomatik izleme açık: kasa açıkken 24 saatte bir yeniden taranır, yeni veya değiştirilen şifreler hemen kontrol edilir. Son tarama: ${lastScan ? fmt(lastScan) : "henüz yapılmadı"}`, `Automatic monitoring on: re-scans every 24 hours while the vault is unlocked and checks new or edited passwords immediately. Last scan: ${lastScan ? fmt(lastScan) : "not yet"}`)
                : L("İzlemeyi açarsan kasa açıkken 24 saatte bir otomatik yeniden tarama yapılır ve yeni sızıntılar sana bildirilir.", "Turn monitoring on to re-scan automatically every 24 hours while the vault is unlocked and get notified about new breaches.")}
            </p>
          </section>

          <section className="sec-card sec-rows">
            {[
              { icon: MonitorSmartphone, label: L("Aktif cihazlar (son 24 saat)", "Active devices (last 24 hours)"), value: deviceCount, view: "connect" },
              { icon: Share2, label: L("Paylaşılan şifreler", "Shared passwords"), value: sharedCount, view: "share" },
              { icon: LifeBuoy, label: L("Acil durum kişileri", "Emergency contacts"), value: 0, view: "emergency" },
            ].map((row) => {
              const Icon = row.icon;
              return (
                <button key={row.view} className="sec-row" onClick={() => v.setView(row.view)}>
                  <Icon size={17} strokeWidth={1.75} />
                  <span>{row.label}</span>
                  <b>{row.value}</b>
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </section>
        </>
      ) : (
        <div className="sec-card">
          {tab === "breached" && !breaches ? (
            <div className="sec-empty">
              <ShieldOff size={26} />
              <p>{store.enabled ? L("Henüz sızıntı taraması yapılmadı.", "No breach scan has run yet.") : L("Sızıntı izleme kapalı. Taramak için izlemeyi aç veya Şimdi Tara'ya bas.", "Breach monitoring is off. Turn it on or press Scan Now.")}</p>
              <button className="primary" onClick={() => void scanNow()} disabled={Boolean(progress)}><ScanSearch size={15} />{L("Şimdi Tara", "Scan Now")}</button>
              {progress && <div className="sec-progress"><div className="bar"><i style={{ width: `${pct}%` }} /></div><span>{progress.done} / {progress.total}</span></div>}
            </div>
          ) : rows.length === 0 ? (
            <div className="sec-empty"><ShieldCheck size={26} /><p>{L("Bu listede kayıt yok. Harika!", "Nothing here. Great!")}</p></div>
          ) : (
            <div className="sec-list">
              <p className="muted sec-list-hint">{L("Kaydı açıp düzenlemek için üzerine tıkla.", "Click an entry to open and edit it.")}</p>
              {rows.map((row) => (
                <div key={row.key || row.item.id} className="sec-item">
                  <button className="sec-item-main" data-testid="sec-item-open" onClick={() => openItem(row)}>
                    <ItemGlyph item={row.item} />
                    <span className="sec-item-text">
                      <strong>{row.item.data.name || L("(adsız)", "(untitled)")}</strong>
                      <small className={`sec-reason ${row.severity}`}>{tab === "breached" && row.reason !== "breached" ? reasonText(row) : reasonText(row)}</small>
                      {/* v1.2.11: which account (username / e-mail) — visible without opening the record */}
                      {/* v1.2.22: the exact login with the problem; a record with several logins says so */}
                      {(row.user || row.item.data.logins[0]?.user || row.item.data.fields.email) && (
                        <small className="sec-item-user" data-testid="sec-item-user"><User size={12} />{row.user || row.item.data.logins[0]?.user || row.item.data.fields.email}
                          {row.extra ? <span className="sec-item-more" data-testid="sec-item-more">{L(` · bu kayıttaki ${row.extra + 1} girişten biri`, ` · one of ${row.extra + 1} logins in this record`)}</span> : null}
                        </small>
                      )}
                      {multi && <AccountTag account={accountOf(row.item)} compact />}
                      {row.item.data.url && <small className="muted sec-item-url">{row.item.data.url}</small>}
                    </span>
                    {tab !== "safe" && row.severity === "critical" && <ShieldAlert size={16} className="sec-crit-icon" />}
                  </button>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    {tab !== "safe" && changePageOf(row.item.data.url) && (
                      <a className="ghost sec-change-btn" data-testid="sec-change-page" href={changePageOf(row.item.data.url)} target="_blank" rel="noopener noreferrer"
                        title={L(`Sitenin şifre değiştirme sayfasını açar: ${changePageOf(row.item.data.url)}`, `Opens the change-password page: ${changePageOf(row.item.data.url)}`)}>
                        <ExternalLink size={13} />{L("Sitede değiştir", "Change on site")}
                      </a>
                    )}
                    {tab !== "safe" && (
                      <button className="primary" style={{ padding: "6px 10px", fontSize: 12.5 }} onClick={() => setRotating(row)}>
                        <KeyRound size={13} />{L("Şifreyi Yenile", "Rotate Password")}
                      </button>
                    )}
                    <button className="ghost sec-safe-btn" data-testid="sec-ignore-btn" onClick={() => void toggleSafe(row.item)}>
                      {row.item.data.safe ? L("Tekrar İzle", "Unignore") : L("Yoksay", "Ignore")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {rotating && (
        <RotatePasswordModal
          item={rotating.item}
          loginId={rotating.loginId}
          rowKey={rotating.key}
          owner={owners.get(rotating.item.id) || rotating.item.ownerEmail}
          onClose={() => setRotating(null)}
        />
      )}
    </div>
  );
}

function RotatePasswordModal({ item, owner, loginId = "", rowKey = "", onClose }: { item: OpenItem; owner: string; loginId?: string; rowKey?: string; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const L = (tr: string, eng: string) => (en ? eng : tr);

  const [length, setLength] = useState(20);
  const [symbols, setSymbols] = useState(true);
  const [nextPass, setNextPass] = useState(() => generatePassword({ ...DEFAULT_GEN, length: 20, symbols: true }).password);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const changeUrl = passwordChangeUrl(item.data.url);
  const bits = Math.round(entropyOf(nextPass));
  const strength = strengthLabel(bits);

  useEffect(() => {
    void navigator.clipboard.writeText(nextPass).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => undefined);
  }, [nextPass]);

  function regen(nextLen = length, nextSym = symbols) {
    setNextPass(generatePassword({ ...DEFAULT_GEN, length: nextLen, symbols: nextSym }).password);
  }

  async function saveNewPassword() {
    if (saving || !nextPass) return;
    setSaving(true);
    try {
      const nextData = normalizeEntry(item.data);
      if (nextData.logins.length > 0) {
        nextData.logins = nextData.logins.map((row, idx) =>
          (loginId ? row.id === loginId : idx === 0) ? { ...row, pass: nextPass, passwordChangedAt: new Date().toISOString() } : row,
        );
      } else {
        nextData.fields = { ...nextData.fields, pass: nextPass };
      }
      await v.saveItem(owner, nextData, item);
      // Clear previous breach count for this item immediately since the password just changed
      const fresh = loadBreachStore();
      const accState = fresh.accounts[owner];
      const key = rowKey || item.id;
      if (accState?.results?.[key]) {
        delete accState.results[key];
        accState.newBreaches = (accState.newBreaches || []).filter((id) => id !== key);
        saveBreachStore(fresh);
      }
      v.setToast({
        text: L("Yeni güçlü şifre kasaya kaydedildi, eski şifre geçmişe eklendi.", "New strong password saved to vault; previous password archived in history."),
        tone: "ok",
      });
      onClose();
    } catch {
      v.setToast({ text: L("Yeni şifre kaydedilemedi.", "Could not save new password."), tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-back" onClick={() => !saving && onClose()}>
      <div className="modal stack" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div className="row" style={{ gap: 10, alignItems: "center" }}>
            <span className="badge-icon personal"><KeyRound size={16} /></span>
            <div>
              <h3 style={{ margin: 0 }}>{L("Tek Tıkla Şifre Yenile", "One-Click Password Rotation")}</h3>
              <small className="muted">{item.data.name}</small>
            </div>
          </div>
          <button className="iconbtn" onClick={() => !saving && onClose()}><X size={16} /></button>
        </div>

        <div style={{ padding: "12px 14px", borderRadius: 10, background: "#161b22", border: "1px solid rgba(16,185,129,0.28)", display: "grid", gap: 8 }}>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <small className="muted">{L("Yeni Güçlü Şifre (otomatik panoya kopyalandı)", "New Strong Password (auto-copied)")}</small>
            <span className="pill" style={{ background: "rgba(16,185,129,0.14)", color: "#6ee7b7" }}>{bits} bit · {strength}</span>
          </div>
          <div className="row" style={{ gap: 6, alignItems: "center" }}>
            <input
              value={nextPass}
              onChange={(e) => setNextPass(e.target.value)}
              style={{ flex: 1, fontFamily: "ui-monospace, monospace", fontSize: 13.5 }}
            />
            <button type="button" className="iconbtn" onClick={() => regen()} title={L("Yeni Üret", "Regenerate")}><RefreshCw size={14} /></button>
            <button
              type="button"
              className="iconbtn"
              onClick={() => {
                void navigator.clipboard.writeText(nextPass).catch(() => undefined);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }}
              title={L("Kopyala", "Copy")}
            >
              {copied ? <Check size={14} style={{ color: "#10b981" }} /> : <Copy size={14} />}
            </button>
          </div>
          <div className="row" style={{ gap: 14, alignItems: "center", fontSize: 12.5 }}>
            <label className="row" style={{ gap: 6, alignItems: "center", flex: 1 }}>
              <span className="muted">{L("Uzunluk", "Length")}: {length}</span>
              <input
                type="range"
                min={12}
                max={40}
                value={length}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setLength(n);
                  regen(n, symbols);
                }}
                style={{ flex: 1 }}
              />
            </label>
            <label className="row" style={{ gap: 6, alignItems: "center", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={symbols}
                onChange={(e) => {
                  setSymbols(e.target.checked);
                  regen(length, e.target.checked);
                }}
              />
              <span>{L("Semboller", "Symbols")}</span>
            </label>
          </div>
        </div>

        <div className="stack" style={{ gap: 8 }}>
          {changeUrl && (
            <a
              className="ghost"
              href={changeUrl}
              target="_blank"
              rel="noreferrer"
              style={{ justifyContent: "center", textDecoration: "none" }}
            >
              <ExternalLink size={14} />{L("1. Şifre Değiştirme Sayfasını Aç", "1. Open Password Change Page")}
            </a>
          )}
          <button className="primary" onClick={() => void saveNewPassword()} disabled={saving} style={{ justifyContent: "center" }}>
            <ShieldCheck size={15} />
            {saving ? L("Kaydediliyor...", "Saving...") : L("2. Kasada Yeni Şifreyi Kaydet", "2. Save New Password in Vault")}
          </button>
        </div>
      </div>
    </div>
  );
}
