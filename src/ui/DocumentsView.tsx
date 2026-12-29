"use client";
import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, Download, Edit3, Eye, FileCheck2, FileText, Plus, Shield, Trash2, Upload, X } from "lucide-react";
import { documentExpiryStatus } from "@/client/calendar";
import { b64, b64d } from "@/client/crypto";
import { emptyEntry, type EntryData, type OpenItem } from "@/client/types";
import { useVault } from "@/ui/state";
import { SaveHead, useTopEscape } from "@/ui/SaveHead";
import { draftNeedsSave, nameOrFallback } from "@/client/editorDraft";
import { AccountTag, scopeAccounts } from "@/ui/accountScope";

const MAX_FILE_BYTES = 700 * 1024;

const DOC_CATEGORIES = [
  { id: "passport", tr: "Pasaport", en: "Passport" },
  { id: "tax", tr: "Vergi Levhası", en: "Tax Certificate" },
  { id: "signature", tr: "İmza Sirküleri", en: "Signature Circular" },
  { id: "license", tr: "Yazılım Lisansı", en: "Software License" },
  { id: "domain", tr: "Domain / SSL", en: "Domain / SSL" },
  { id: "contract", tr: "Kart / Sözleşme", en: "Card / Contract" },
  { id: "other", tr: "Diğer", en: "Other" },
] as const;

type DocCategory = (typeof DOC_CATEGORIES)[number]["id"];

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function DocumentsView() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const L = (tr: string, eng: string) => (en ? eng : tr);

  const activeAccount = v.accounts.find((a) => a.accountId === v.active && !a.locked) || v.accounts.find((a) => !a.locked) || null;
  const docs = useMemo(() => {
    const out: { item: OpenItem; accountId: string }[] = [];
    // v1.2.22: only the selected account's documents («Tüm hesaplar» shows all, each with its account label).
    for (const acc of scopeAccounts(v.accounts, v.active)) {
      for (const item of acc.items) {
        if (!item.deletedAt && item.data.kind === "document") out.push({ item, accountId: acc.accountId });
      }
    }
    return out.sort((a, b) => (a.item.data.fields.expiresOn || "9999-99-99").localeCompare(b.item.data.fields.expiresOn || "9999-99-99"));
  }, [v.accounts, v.active]);

  const [filter, setFilter] = useState<"all" | DocCategory>("all");
  const [editing, setEditing] = useState<{ item: OpenItem | null; accountId: string; draft: EntryData } | null>(null);
  const [fileError, setFileError] = useState("");
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ name: string; mime: string; url: string; text?: string } | null>(null);

  const urgentCount = useMemo(
    () => docs.filter(({ item }) => {
      const st = documentExpiryStatus(item.data.fields.expiresOn);
      return st.status === "expired" || st.status === "soon";
    }).length,
    [docs],
  );

  const visible = useMemo(() => {
    const q = v.query.trim().toLowerCase();
    return docs.filter(({ item }) => {
      if (filter !== "all" && (item.data.fields.docType || "other") !== filter) return false;
      if (!q) return true;
      return [item.data.name, item.data.fields.docNumber, item.data.fields.issuer, item.data.fields.fileName, item.data.note]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [docs, filter, v.query]);

  function startNew() {
    if (!activeAccount) return;
    const draft = emptyEntry("document");
    // v1.2.17: open with the tab you are on (Diğer → Diğer), not always «Pasaport».
    draft.fields = { docType: filter === "all" ? "other" : filter, docNumber: "", issuer: "", expiresOn: "" };
    setFileError("");
    start.current = draft;
    setEditing({ item: null, accountId: activeAccount.accountId, draft });
  }

  function startEdit(item: OpenItem, accountId: string) {
    setFileError("");
    start.current = item.data;
    setEditing({ item, accountId, draft: { ...item.data, fields: { ...item.data.fields } } });
  }

  async function onFileSelect(file: File | null) {
    if (!file || !editing) return;
    setFileError("");
    if (file.size > MAX_FILE_BYTES) {
      setFileError(
        L(
          `Dosya boyutu çok büyük (${formatBytes(file.size)}). Şifreli bulut senkronizasyonu için en fazla 700 KB dosya eklenebilir.`,
          `File too large (${formatBytes(file.size)}). Maximum attachment size is 700 KB for encrypted cloud sync.`,
        ),
      );
      return;
    }
    const buf = await file.arrayBuffer();
    const encoded = b64(new Uint8Array(buf));
    setEditing({
      ...editing,
      draft: {
        ...editing.draft,
        name: editing.draft.name || file.name.replace(/\.[^.]+$/, ""),
        fields: {
          ...editing.draft.fields,
          fileName: file.name,
          fileMime: file.type || "application/octet-stream",
          fileSize: String(file.size),
          fileDataB64: encoded,
        },
      },
    });
  }

  async function saveDoc() {
    if (!editing || saving) return;
    const typeName = categoryLabel(editing.draft.fields.docType || "other", editing.draft.fields.docTypeName);
    const name = editing.draft.name.trim() || editing.draft.fields.fileName?.trim() ? nameOrFallback(editing.draft, en) : typeName;
    setSaving(true);
    try {
      if (!(await v.saveItem(editing.accountId, { ...editing.draft, name }, editing.item))) return;
      setEditing(null);
      v.setToast({ text: L("Şifreli belge kaydedildi.", "Encrypted document saved."), tone: "ok" });
    } catch {
      v.setToast({ text: L("Kaydedilemedi.", "Could not be saved."), tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  // v1.2.64: back, ×, Esc and a click outside save first; only «Vazgeç» throws the changes away.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const start = useRef<EntryData | null>(null);
  const dirty = Boolean(editing && start.current && draftNeedsSave(start.current, editing.draft, !editing.item));
  const closeSaving = () => { if (!editing || saving) return; if (dirty) void saveDoc(); else setEditing(null); };
  useTopEscape(boxRef, closeSaving);

  function downloadFile(item: OpenItem) {
    const dataB64 = item.data.fields.fileDataB64;
    if (!dataB64) return;
    const bytes = b64d(dataB64);
    const blob = new Blob([bytes], { type: item.data.fields.fileMime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = item.data.fields.fileName || `${item.data.name || "belge"}.bin`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function previewFile(item: OpenItem) {
    const dataB64 = item.data.fields.fileDataB64;
    if (!dataB64) return;
    const mime = item.data.fields.fileMime || "application/octet-stream";
    const bytes = b64d(dataB64);
    if (mime.startsWith("text/")) {
      const text = new TextDecoder().decode(bytes);
      setPreview({ name: item.data.fields.fileName || item.data.name, mime, url: "", text });
      return;
    }
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    setPreview({ name: item.data.fields.fileName || item.data.name, mime, url });
  }

  function closePreview() {
    if (preview?.url) URL.revokeObjectURL(preview.url);
    setPreview(null);
  }

  function categoryLabel(id: string, custom?: string) {
    if (id === "other" && custom && custom.trim()) return custom.trim();
    const found = DOC_CATEGORIES.find((c) => c.id === id) || DOC_CATEGORIES[DOC_CATEGORIES.length - 1];
    return en ? found.en : found.tr;
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <FileCheck2 size={20} style={{ color: "#10b981" }} />
            {L("Şifreli Belge Kasası", "Encrypted Document Vault")}
          </h2>
          <small className="muted">
            {L(
              "Pasaport, vergi levhası, lisans gibi evrakların cihazında şifrelenerek saklanır; son kullanma tarihleri Takvim'e kendiliğinden eklenir.",
              "Passports, tax records, licenses & contracts encrypted client-side with AES-GCM; expiry dates sync automatically to Calendar.",
            )}
          </small>
        </div>
        <button className="primary" onClick={startNew} disabled={!activeAccount}>
          <Plus size={15} />{L("Yeni Belge Ekle", "Add Document")}
        </button>
      </div>

      {urgentCount > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "12px 14px",
            borderRadius: 12,
            background: "rgba(245,158,11,0.1)",
            border: "1px solid rgba(245,158,11,0.3)",
            color: "#fcd34d",
            fontSize: 13,
          }}
        >
          <AlertTriangle size={16} />
          <span>
            {L(
              `${urgentCount} belgenin süresi dolmuş veya 30 gün içinde dolacak. Takvim bölümünden de takip edebilirsin.`,
              `${urgentCount} document(s) expired or expiring within 30 days. Also visible in Calendar.`,
            )}
          </span>
        </div>
      )}

      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <button className={filter === "all" ? "primary" : "ghost"} onClick={() => setFilter("all")}>
          {L("Tümü", "All")} ({docs.length})
        </button>
        {DOC_CATEGORIES.map((cat) => (
          <button key={cat.id} className={filter === cat.id ? "primary" : "ghost"} onClick={() => setFilter(cat.id)}>
            {en ? cat.en : cat.tr}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div style={{ padding: 32, borderRadius: 14, background: "#111419", border: "1px solid rgba(148,163,184,0.14)", textAlign: "center" }}>
          <Shield size={28} style={{ color: "#10b981", marginBottom: 8 }} />
          <p style={{ margin: "0 0 12px" }}>{L("Henüz kayıtlı şifreli belge yok.", "No encrypted documents yet.")}</p>
          <button className="primary" onClick={startNew} disabled={!activeAccount}><Plus size={14} />{L("İlk Belgeyi Ekle", "Add First Document")}</button>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
          {visible.map(({ item, accountId }) => {
            const exp = documentExpiryStatus(item.data.fields.expiresOn);
            const hasFile = Boolean(item.data.fields.fileDataB64);
            return (
              <div
                key={item.id}
                style={{
                  background: "#111419",
                  border: "1px solid rgba(148,163,184,0.15)",
                  borderRadius: 12,
                  padding: 16,
                  display: "grid",
                  gap: 10,
                }}
              >
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div>
                    <span className="row" style={{ gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
                      <span className="pill">{categoryLabel(item.data.fields.docType || "other", item.data.fields.docTypeName)}</span>
                      {!v.active && <AccountTag account={v.accounts.find((a) => a.accountId === accountId)} compact />}
                    </span>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{item.data.name}</div>
                    {item.data.fields.docNumber && <small className="muted">No: {item.data.fields.docNumber}</small>}
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    <button className="iconbtn" onClick={() => startEdit(item, accountId)} title={L("Düzenle", "Edit")}><Edit3 size={14} /></button>
                    <button className="iconbtn" onClick={() => void v.trashItem(item)} title={L("Sil", "Delete")}><Trash2 size={14} /></button>
                  </div>
                </div>

                {item.data.fields.issuer && <div className="muted" style={{ fontSize: 12.5 }}>{L("Kurum / Sağlayıcı:", "Issuer:")} {item.data.fields.issuer}</div>}

                {item.data.fields.expiresOn && (
                  <div
                    className="row"
                    style={{
                      gap: 6,
                      alignItems: "center",
                      fontSize: 12.5,
                      padding: "6px 10px",
                      borderRadius: 8,
                      background: exp.status === "expired" ? "rgba(239,68,68,0.14)" : exp.status === "soon" ? "rgba(245,158,11,0.14)" : "rgba(16,185,129,0.1)",
                      color: exp.status === "expired" ? "#fca5a5" : exp.status === "soon" ? "#fcd34d" : "#6ee7b7",
                    }}
                  >
                    <CalendarClock size={14} />
                    <span>
                      {item.data.fields.expiresOn}
                      {exp.status === "expired" && ` · ${L(`${Math.abs(exp.daysLeft || 0)} gün geçti`, `Expired ${Math.abs(exp.daysLeft || 0)}d ago`)}`}
                      {exp.status === "soon" && ` · ${L(`${exp.daysLeft} gün kaldı`, `${exp.daysLeft}d left`)}`}
                    </span>
                  </div>
                )}

                {item.data.note && <div style={{ fontSize: 12.5, color: "#cbd5e1", whiteSpace: "pre-wrap" }}>{item.data.note}</div>}

                {hasFile && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "8px 10px",
                      borderRadius: 8,
                      background: "#161b22",
                      border: "1px solid rgba(148,163,184,0.12)",
                    }}
                  >
                    <div className="row" style={{ gap: 6, alignItems: "center", minWidth: 0 }}>
                      <FileText size={14} style={{ color: "#10b981", flexShrink: 0 }} />
                      <span style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {item.data.fields.fileName}
                      </span>
                      <small className="muted">{formatBytes(Number(item.data.fields.fileSize || 0))}</small>
                    </div>
                    <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                      <button className="iconbtn" onClick={() => previewFile(item)} title={L("Önizle", "Preview")}><Eye size={14} /></button>
                      <button className="iconbtn" onClick={() => downloadFile(item)} title={L("Şifresini Çöz & İndir", "Decrypt & Download")}><Download size={14} /></button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="modal-back edit-back" ref={boxRef} onClick={(e) => { if (e.target === e.currentTarget) closeSaving(); }}>
          <div className="modal modal-flex edit-window doc-modal" data-testid="doc-editor">
            <SaveHead en={en} dirty={dirty} saving={saving} onClose={closeSaving} title={editing.item ? L("Belgeyi Düzenle", "Edit Document") : L("Yeni Şifreli Belge", "New Encrypted Document")} />
            <div className="modal-body-scroll">

            <label className="field">
              {L("Kategori", "Category")}
              <select
                value={editing.draft.fields.docType || "other"}
                onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, fields: { ...editing.draft.fields, docType: e.target.value } } })}
              >
                {DOC_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{en ? c.en : c.tr}</option>)}
              </select>
            </label>

            {(editing.draft.fields.docType || "other") === "other" && (
              <label className="field">
                {L("Belge türünün adı", "Document type name")}
                <input
                  data-testid="doc-type-name"
                  value={editing.draft.fields.docTypeName || ""}
                  maxLength={40}
                  onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, fields: { ...editing.draft.fields, docTypeName: e.target.value } } })}
                  placeholder={L("Örn: Tapu, Araç ruhsatı, Diploma", "e.g. Title deed, Vehicle registration, Diploma")}
                />
              </label>
            )}

            <label className="field">
              {L("Belge Adı", "Document Title")}
              <input
                value={editing.draft.name}
                onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, name: e.target.value } })}
                placeholder={L("Örn: Şirket Vergi Levhası 2026", "e.g. Company Tax Certificate 2026")}
              />
            </label>

            <div className="row" style={{ gap: 10 }}>
              <label className="field" style={{ flex: 1 }}>
                {L("Belge / Lisans No", "Document / License No")}
                <input
                  value={editing.draft.fields.docNumber || ""}
                  onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, fields: { ...editing.draft.fields, docNumber: e.target.value } } })}
                />
              </label>
              <label className="field" style={{ flex: 1 }}>
                {L("Son Kullanma Tarihi", "Expiry Date")}
                <input
                  type="date"
                  value={editing.draft.fields.expiresOn || ""}
                  onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, fields: { ...editing.draft.fields, expiresOn: e.target.value } } })}
                />
              </label>
            </div>

            <label className="field">
              {L("Kurum / Sağlayıcı", "Issuer / Vendor")}
              <input
                value={editing.draft.fields.issuer || ""}
                onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, fields: { ...editing.draft.fields, issuer: e.target.value } } })}
              />
            </label>

            <label className="field">
              {L("Notlar", "Notes")}
              <textarea
                rows={3}
                value={editing.draft.note}
                onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, note: e.target.value } })}
              />
            </label>

            <div className="stack" style={{ gap: 6 }}>
              <label className="label">{L("Şifreli Dosya Eki (PDF, PNG, JPG, TXT — maks. 700 KB)", "Encrypted Attachment (PDF, PNG, JPG, TXT — max 700 KB)")}</label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px dashed rgba(16,185,129,0.4)",
                  background: "rgba(16,185,129,0.05)",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                <Upload size={15} style={{ color: "#10b981" }} />
                <span>{editing.draft.fields.fileName ? `${editing.draft.fields.fileName} (${formatBytes(Number(editing.draft.fields.fileSize || 0))})` : L("Dosya seç...", "Choose file...")}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                  style={{ display: "none" }}
                  onChange={(e) => void onFileSelect(e.target.files?.[0] || null)}
                />
              </label>
              {fileError && <small style={{ color: "#f87171" }}>{fileError}</small>}
            </div>

            </div>
            <div className="modal-foot-sticky">
              <button className="ghost" onClick={() => setEditing(null)} disabled={saving}>{L("Vazgeç", "Cancel")}</button>
              <button className="primary" onClick={() => void saveDoc()} disabled={saving}>
                {saving ? L("Kaydediliyor...", "Saving...") : L("Şifrele & Kaydet", "Encrypt & Save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div className="modal-back" onClick={closePreview}>
          <div className="modal stack" style={{ maxWidth: 720, maxHeight: "88vh" }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head-sticky">
              <strong>{preview.name}</strong>
              <button className="iconbtn modal-close-btn" aria-label={L("Kapat", "Close")} onClick={closePreview}><X size={16} /></button>
            </div>
            {preview.text !== undefined ? (
              <pre style={{ maxHeight: "65vh", overflow: "auto", background: "#0b0d10", padding: 14, borderRadius: 10, fontSize: 12.5, whiteSpace: "pre-wrap" }}>{preview.text}</pre>
            ) : preview.mime.startsWith("image/") ? (
              <img src={preview.url} alt={preview.name} style={{ maxWidth: "100%", maxHeight: "68vh", objectFit: "contain", borderRadius: 10 }} />
            ) : (
              <iframe src={preview.url} title={preview.name} style={{ width: "100%", height: "68vh", border: "none", borderRadius: 10, background: "#fff" }} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
