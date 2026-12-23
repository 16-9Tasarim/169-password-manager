"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, Download, Printer, ShieldCheck } from "lucide-react";
import {
  EMERGENCY_KIT_WARNING_EN,
  EMERGENCY_KIT_WARNING_TR,
  downloadEmergencyKitHtml,
  printEmergencyKit,
  type EmergencyKitData,
} from "@/client/emergencyKit";

export function EmergencyKitModal({
  kit,
  lang = "tr",
  busy = false,
  onConfirm,
  onCancel,
}: {
  kit: EmergencyKitData;
  lang?: "tr" | "en";
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const en = lang === "en";
  const [confirmed, setConfirmed] = useState(false);
  const [copiedField, setCopiedField] = useState<"sk" | "rc" | null>(null);

  async function copyValue(value: string, field: "sk" | "rc") {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      /* ignore clipboard error */
    }
  }

  return (
    <div className="modal-back" data-testid="emergency-kit-modal">
      <div className="modal stack" style={{ maxWidth: 600, gap: 14 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div className="row" style={{ gap: 10 }}>
            <span className="badge-icon personal"><ShieldCheck size={18} strokeWidth={1.75} /></span>
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>
                {en ? "Emergency Kit (Crypto v2)" : "Acil Durum Kiti"}
              </h2>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                {en ? "Zero-Knowledge 128-bit Secret Key & Recovery Code" : "Gizli Anahtarın ve kurtarma kodun — bunları güvenli bir yerde sakla"}
              </p>
            </div>
          </div>
          <span className="pill" style={{ fontWeight: 700 }}>CRYPTO v2</span>
        </div>

        <div
          role="alert"
          data-testid="emergency-kit-warning"
          style={{
            background: "rgba(220, 38, 38, 0.14)",
            border: "1.5px solid rgba(239, 68, 68, 0.7)",
            borderRadius: 10,
            padding: "12px 14px",
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            color: "#fca5a5",
            fontSize: 13,
            lineHeight: 1.45,
          }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2, color: "#f87171" }} />
          <strong>{en ? EMERGENCY_KIT_WARNING_EN : EMERGENCY_KIT_WARNING_TR}</strong>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line, rgba(255,255,255,0.1))", borderRadius: 8, padding: "10px 12px" }}>
            <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", marginBottom: 4 }}>
              {en ? "Account Email" : "Hesap E-postası"}
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, wordBreak: "break-all" }}>{kit.email}</div>
          </div>
          <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line, rgba(255,255,255,0.1))", borderRadius: 8, padding: "10px 12px" }}>
            <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", marginBottom: 4 }}>
              {en ? "Account UID" : "Hesap UID"}
            </div>
            <div style={{ fontSize: 12, fontFamily: "ui-monospace, monospace", wordBreak: "break-all" }}>{kit.uid}</div>
          </div>
        </div>

        <div style={{ background: "rgba(217, 119, 6, 0.1)", border: "1px solid rgba(245, 158, 11, 0.45)", borderRadius: 10, padding: "12px 14px" }}>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#fbbf24" }}>
              {en ? "Secret Key" : "Gizli Anahtar"}
            </span>
            <button type="button" className="ghost" style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => void copyValue(kit.secretKey, "sk")}>
              {copiedField === "sk" ? <Check size={13} /> : <Copy size={13} />}
              {copiedField === "sk" ? (en ? "Copied" : "Kopyalandı") : (en ? "Copy" : "Kopyala")}
            </button>
          </div>
          <code data-testid="emergency-kit-secret-key" style={{ display: "block", fontSize: 14, fontWeight: 700, letterSpacing: "0.04em", wordBreak: "break-all" }}>
            {kit.secretKey}
          </code>
        </div>

        <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line, rgba(255,255,255,0.12))", borderRadius: 10, padding: "12px 14px" }}>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
            <span className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              {en ? "Zero-Knowledge Recovery Code" : "Sıfır-Bilgi Kurtarma Kodu"}
            </span>
            <button type="button" className="ghost" style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => void copyValue(kit.recoveryCode, "rc")}>
              {copiedField === "rc" ? <Check size={13} /> : <Copy size={13} />}
              {copiedField === "rc" ? (en ? "Copied" : "Kopyalandı") : (en ? "Copy" : "Kopyala")}
            </button>
          </div>
          <code data-testid="emergency-kit-recovery-code" style={{ display: "block", fontSize: 13, fontWeight: 600, wordBreak: "break-all" }}>
            {kit.recoveryCode}
          </code>
        </div>

        {kit.adminFingerprint && (
          <div style={{ background: "rgba(16, 185, 129, 0.08)", border: "1px solid rgba(16, 185, 129, 0.35)", borderRadius: 8, padding: "10px 12px" }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "#34d399", marginBottom: 4 }}>
              {en ? "Pinned Admin Recovery Key Fingerprint (SHA-256)" : "Doğrulanmış Yönetici Kurtarma Parmak İzi (SHA-256)"}
            </div>
            <code style={{ fontSize: 11, wordBreak: "break-all" }}>{kit.adminFingerprint}</code>
          </div>
        )}

        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="ghost" onClick={() => printEmergencyKit(kit, lang)}>
            <Printer size={15} />
            {en ? "Print / Save as PDF" : "Yazdır / PDF Kaydet"}
          </button>
          <button type="button" className="ghost" onClick={() => downloadEmergencyKitHtml(kit, lang)}>
            <Download size={15} />
            {en ? "Download Offline HTML" : "Çevrimdışı HTML İndir"}
          </button>
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(255,255,255,0.04)",
            border: "1px solid var(--line, rgba(255,255,255,0.12))",
            cursor: "pointer",
            fontSize: 13,
          }}
        >
          <input
            type="checkbox"
            data-testid="emergency-kit-confirm-checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            style={{ width: 16, height: 16, flexShrink: 0 }}
          />
          <span>
            {en
              ? "I have safely printed / stored my Emergency Kit offline"
              : "Acil Durum Kitini güvenli şekilde kaydettim / yazdırdım"}
          </span>
        </label>

        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          {onCancel && (
            <button type="button" className="ghost" disabled={busy} onClick={onCancel}>
              {en ? "Cancel" : "Vazgeç"}
            </button>
          )}
          <button
            type="button"
            className="primary"
            data-testid="emergency-kit-confirm-btn"
            disabled={!confirmed || busy}
            onClick={() => void onConfirm()}
          >
            <ShieldCheck size={15} />
            {busy
              ? en ? "Verifying round-trip..." : "Doğrulanıyor..."
              : en ? "Confirm & Complete v2 Upgrade" : "Onayla ve güçlü şifrelemeye geç"}
          </button>
        </div>
      </div>
    </div>
  );
}
