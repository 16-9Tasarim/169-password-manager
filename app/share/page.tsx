"use client";
import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, ExternalLink, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { decryptSharePayload, type SharePayload } from "@/client/share";
import { fetchAndConsumeShareDocument } from "@/lib/firebaseVault";

export default function SharePage() {
  const [shareId, setShareId] = useState("");
  const [keyFragment, setKeyFragment] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState("");
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [meta, setMeta] = useState<{ expiresAt: string; remainingViews: number; oneTime: boolean } | null>(null);
  const [errorReason, setErrorReason] = useState<"" | "missing" | "not_found" | "expired" | "consumed" | "bad_key" | "error">("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = (params.get("id") || "").trim();
    const frag = window.location.hash.replace(/^#/, "").trim();
    setShareId(id);
    setKeyFragment(frag);
    if (!id || !frag) setErrorReason("missing");
    setReady(true);
  }, []);

  async function openShare() {
    if (!shareId || !keyFragment || busy) return;
    setBusy(true);
    setErrorReason("");
    try {
      const res = await fetchAndConsumeShareDocument(shareId);
      if (!res.ok) {
        setErrorReason(res.reason);
        return;
      }
      try {
        const plain = await decryptSharePayload(res.iv, res.ciphertext, keyFragment);
        setPayload(plain);
        setMeta({ expiresAt: res.expiresAt, remainingViews: res.remainingViews, oneTime: res.oneTime });
      } catch {
        setErrorReason("bad_key");
      }
    } catch {
      setErrorReason("error");
    } finally {
      setBusy(false);
    }
  }

  async function copyVal(field: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(field);
      window.setTimeout(() => setCopied((prev) => (prev === field ? "" : prev)), 1800);
    } catch {
      /* ignore */
    }
  }

  function formatDate(iso: string) {
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return iso;
    return new Date(ts).toLocaleString("tr-TR");
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#0b0d10",
        color: "#e6edf3",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px 16px",
        fontFamily: "var(--font-sans, system-ui, -apple-system, sans-serif)",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          background: "#111419",
          border: "1px solid rgba(148,163,184,0.16)",
          borderRadius: 16,
          padding: 28,
          boxShadow: "0 24px 64px rgba(0,0,0,0.5)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: "rgba(16,185,129,0.14)",
              border: "1px solid rgba(16,185,129,0.3)",
              color: "#10b981",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Lock size={20} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em" }}>169 Password Manager</div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Sıfır Bilgi Süreli Şifreli Paylaşım</div>
          </div>
        </div>

        {!ready ? (
          <p style={{ color: "#94a3b8", fontSize: 14 }}>Yükleniyor...</p>
        ) : errorReason ? (
          <div
            style={{
              background: "rgba(239,68,68,0.08)",
              border: "1px solid rgba(239,68,68,0.28)",
              borderRadius: 12,
              padding: 18,
              display: "flex",
              gap: 12,
              alignItems: "flex-start",
            }}
          >
            <ShieldAlert size={20} style={{ color: "#f87171", flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontWeight: 600, color: "#fca5a5", marginBottom: 4 }}>Paylaşım Açılamadı</div>
              <div style={{ fontSize: 13.5, color: "#cbd5e1", lineHeight: 1.5 }}>
                {errorReason === "missing"
                  ? "Bu paylaşım bağlantısı eksik veya hatalı. Bağlantının tamamını kopyaladığından emin ol."
                  : errorReason === "bad_key"
                    ? "Şifre çözme anahtarı geçersiz. Bağlantının # sonrasındaki kısmı bozulmuş olabilir."
                    : "Bu paylaşım bağlantısının süresi dolmuş veya görüntüleme limiti dolmuş."}
              </div>
            </div>
          </div>
        ) : !payload ? (
          <div style={{ display: "grid", gap: 16 }}>
            <div
              style={{
                background: "#161b22",
                border: "1px solid rgba(148,163,184,0.14)",
                borderRadius: 12,
                padding: 16,
                fontSize: 13.5,
                color: "#cbd5e1",
                lineHeight: 1.55,
              }}
            >
              Sana uçtan uca şifreli bir kayıt paylaşıldı. Şifre çözme anahtarı yalnızca bu bağlantının içinde bulunur ve sunucuya gönderilmez.
              <br />
              <span style={{ color: "#94a3b8", fontSize: 12.5 }}>
                Tek görüntülemelik bir paylaşım ise açtığında sunucudan kalıcı olarak silinir.
              </span>
            </div>
            <button
              onClick={() => void openShare()}
              disabled={busy}
              style={{
                height: 44,
                borderRadius: 10,
                border: "none",
                background: "#10b981",
                color: "#052e16",
                fontWeight: 700,
                fontSize: 14,
                cursor: busy ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <ShieldCheck size={17} />
              {busy ? "Şifre çözülüyor..." : "Şifreli Paylaşımı Aç"}
            </button>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "10px 14px",
                borderRadius: 10,
                background: "rgba(16,185,129,0.1)",
                border: "1px solid rgba(16,185,129,0.25)",
                fontSize: 12.5,
                color: "#6ee7b7",
              }}
            >
              <span>
                {meta?.oneTime
                  ? "Tek görüntülemelik paylaşım açıldı ve sunucudan silindi."
                  : `Kalan görüntüleme: ${meta?.remainingViews ?? 0}`}
              </span>
              {meta?.expiresAt && <span style={{ color: "#94a3b8" }}>Bitiş: {formatDate(meta.expiresAt)}</span>}
            </div>

            <div style={{ fontSize: 19, fontWeight: 700, color: "#f8fafc", marginTop: 4 }}>{payload.title || "Paylaşılan Kayıt"}</div>

            {payload.username && (
              <div style={{ background: "#161b22", border: "1px solid rgba(148,163,184,0.14)", borderRadius: 10, padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 2 }}>Kullanıcı Adı / E-posta</div>
                  <div style={{ fontSize: 14, wordBreak: "break-all" }}>{payload.username}</div>
                </div>
                <button
                  onClick={() => void copyVal("username", payload.username!)}
                  style={{ background: "#0b0d10", border: "1px solid rgba(148,163,184,0.2)", color: "#e2e8f0", borderRadius: 8, padding: "6px 10px", fontSize: 12.5, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  {copied === "username" ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                  {copied === "username" ? "Kopyalandı" : "Kopyala"}
                </button>
              </div>
            )}

            {payload.password && (
              <div style={{ background: "#161b22", border: "1px solid rgba(148,163,184,0.14)", borderRadius: 10, padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 2 }}>Şifre</div>
                  <div style={{ fontSize: 14, fontFamily: "ui-monospace, monospace", wordBreak: "break-all" }}>
                    {revealed ? payload.password : "•".repeat(Math.min(18, Math.max(8, payload.password.length)))}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button
                    onClick={() => setRevealed((r) => !r)}
                    style={{ background: "#0b0d10", border: "1px solid rgba(148,163,184,0.2)", color: "#e2e8f0", borderRadius: 8, padding: "6px 8px", cursor: "pointer" }}
                    title={revealed ? "Gizle" : "Göster"}
                  >
                    {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    onClick={() => void copyVal("password", payload.password!)}
                    style={{ background: "#10b981", border: "none", color: "#052e16", fontWeight: 600, borderRadius: 8, padding: "6px 10px", fontSize: 12.5, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    {copied === "password" ? <Check size={14} /> : <Copy size={14} />}
                    {copied === "password" ? "Kopyalandı" : "Kopyala"}
                  </button>
                </div>
              </div>
            )}

            {payload.url && (
              <div style={{ background: "#161b22", border: "1px solid rgba(148,163,184,0.14)", borderRadius: 10, padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 2 }}>Web Adresi</div>
                  <div style={{ fontSize: 13.5, wordBreak: "break-all" }}>{payload.url}</div>
                </div>
                {/^https?:\/\//i.test(payload.url) && (
                  <a
                    href={payload.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ background: "#0b0d10", border: "1px solid rgba(148,163,184,0.2)", color: "#e2e8f0", borderRadius: 8, padding: "6px 10px", fontSize: 12.5, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                  >
                    <ExternalLink size={14} />Aç
                  </a>
                )}
              </div>
            )}

            {payload.notes && (
              <div style={{ background: "#161b22", border: "1px solid rgba(148,163,184,0.14)", borderRadius: 10, padding: "12px 14px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, color: "#94a3b8" }}>Notlar</span>
                  <button
                    onClick={() => void copyVal("notes", payload.notes!)}
                    style={{ background: "#0b0d10", border: "1px solid rgba(148,163,184,0.2)", color: "#e2e8f0", borderRadius: 8, padding: "4px 8px", fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                  >
                    {copied === "notes" ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
                    {copied === "notes" ? "Kopyalandı" : "Kopyala"}
                  </button>
                </div>
                <div style={{ fontSize: 13.5, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{payload.notes}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
