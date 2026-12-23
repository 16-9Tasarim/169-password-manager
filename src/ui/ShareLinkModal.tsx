"use client";
import { useState } from "react";
import { Check, Clock, Copy, Link2, Lock, Share2, X } from "lucide-react";
import { buildShareUrl, encryptSharePayload, randomShareId } from "@/client/share";
import { entryPassword, primaryLogin, type OpenItem } from "@/client/types";
import { createShareDocument } from "@/lib/firebaseVault";
import { useVault } from "@/ui/state";

export function ShareLinkModal({ item, accountEmail, onClose }: { item: OpenItem; accountEmail: string; onClose: () => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const L = (tr: string, eng: string) => (en ? eng : tr);

  const [ttlHours, setTtlHours] = useState<1 | 24 | 168>(24);
  const [oneTime, setOneTime] = useState(true);
  const [busy, setBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const login = primaryLogin(item.data);
      const payload = {
        title: item.data.name || L("Paylaşılan Kayıt", "Shared Item"),
        kind: item.data.kind,
        username: login?.user || undefined,
        password: entryPassword(item.data) || undefined,
        url: item.data.url || undefined,
        notes: [item.data.note, item.data.body].filter(Boolean).join("\n\n") || undefined,
        createdAt: new Date().toISOString(),
      };
      const encrypted = await encryptSharePayload(payload);
      const shareId = randomShareId();
      const expIso = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
      await createShareDocument(accountEmail, shareId, {
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        expiresAt: expIso,
        maxViews: oneTime ? 1 : 20,
        createdAt: new Date().toISOString(),
      });
      const origin = typeof window !== "undefined" && window.location.origin.startsWith("https://")
        ? window.location.origin
        : "https://pm.example.com";
      const url = buildShareUrl(shareId, encrypted.keyFragment, origin);
      setShareUrl(url);
      setExpiresAt(expIso);
      await navigator.clipboard.writeText(url).catch(() => undefined);
      setCopied(true);
      v.setToast({ text: L("Süreli şifreli paylaşım bağlantısı oluşturuldu ve kopyalandı.", "Expiring encrypted share link created and copied."), tone: "ok" });
    } catch {
      setError(L("Paylaşım bağlantısı oluşturulamadı. İnternet bağlantını kontrol et.", "Could not create share link. Check your connection."));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal stack" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div className="row" style={{ gap: 10, alignItems: "center" }}>
            <span className="badge-icon personal"><Share2 size={16} /></span>
            <div>
              <h3 style={{ margin: 0 }}>{L("Süreli Şifreli Paylaşım", "Expiring Encrypted Share")}</h3>
              <small className="muted">{item.data.name}</small>
            </div>
          </div>
          <button className="iconbtn" onClick={onClose} aria-label={L("Kapat", "Close")}><X size={16} /></button>
        </div>

        <p className="muted" style={{ fontSize: 13, margin: 0 }}>
          {L(
            "Şifre çözme anahtarı yalnızca bağlantının # kısmında kalır, sunucuya asla gönderilmez.",
            "The decryption key stays only in the URL #fragment and is never sent to the server.",
          )}
        </p>

        {!shareUrl ? (
          <>
            <div className="stack" style={{ gap: 8 }}>
              <label className="label">{L("Geçerlilik Süresi", "Expiry Duration")}</label>
              <div className="row" style={{ gap: 8 }}>
                {([
                  [1, L("1 Saat", "1 Hour")],
                  [24, L("24 Saat", "24 Hours")],
                  [168, L("7 Gün", "7 Days")],
                ] as const).map(([hours, label]) => (
                  <button
                    key={hours}
                    type="button"
                    className={ttlHours === hours ? "primary" : "ghost"}
                    style={{ flex: 1, justifyContent: "center" }}
                    onClick={() => setTtlHours(hours)}
                  >
                    <Clock size={14} />{label}
                  </button>
                ))}
              </div>
            </div>

            <label className="row" style={{ gap: 10, cursor: "pointer", padding: "10px 12px", borderRadius: 10, background: "rgba(148,163,184,0.06)", border: "1px solid rgba(148,163,184,0.14)" }}>
              <input type="checkbox" checked={oneTime} onChange={(e) => setOneTime(e.target.checked)} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{L("Tek görüntülemelik (One-time view)", "One-time view")}</div>
                <small className="muted">{L("Karşı taraf açtığı anda sunucudan otomatik silinir.", "Automatically deleted from the server as soon as it is opened once.")}</small>
              </div>
            </label>

            {error && <p style={{ color: "#f87171", fontSize: 13, margin: 0 }}>{error}</p>}

            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button className="ghost" onClick={onClose}>{L("İptal", "Cancel")}</button>
              <button className="primary" onClick={() => void generate()} disabled={busy}>
                <Lock size={14} />{busy ? L("Oluşturuluyor...", "Creating...") : L("Şifreli Link Oluştur", "Create Encrypted Link")}
              </button>
            </div>
          </>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <div style={{ padding: "12px 14px", borderRadius: 10, background: "rgba(16,185,129,0.09)", border: "1px solid rgba(16,185,129,0.28)", fontSize: 12.5, color: "#6ee7b7" }}>
              {oneTime ? L("Tek görüntülemelik bağlantı hazır.", "One-time share link is ready.") : L("Süreli bağlantı hazır.", "Expiring share link is ready.")}{" "}
              {expiresAt ? `(${new Date(expiresAt).toLocaleString(en ? "en-US" : "tr-TR")})` : ""}
            </div>
            <div className="input-wrap">
              <Link2 size={14} />
              <input readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} />
            </div>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button className="ghost" onClick={onClose}>{L("Kapat", "Close")}</button>
              <button className="primary" onClick={() => void copyLink()}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? L("Kopyalandı", "Copied") : L("Linki Kopyala", "Copy Link")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
