"use client";
// v1.2.23: «Ekran görüntüsünden doldur» — drop, paste (Ctrl+V) or pick a screenshot; the text is read on this device,
// the app decides what it is (card, bank, identity, Wi-Fi, membership, web login) and shows every value for approval.
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Eye, EyeOff, ImageUp, Loader2, ScanText, ShieldCheck, X } from "lucide-react";
import { imageFrom, readImageText } from "@/client/ocr";
import { applyShot, fromTrDate, parseScreenshotText, SHOT_DATE_KEYS, SHOT_KIND_LABELS, shotConflicts, shotFixes, shotSame, shotScore, toTrDate, type ShotKind } from "@/client/screenshotParse";
import type { EntryData } from "@/client/types";
import { phoneKind } from "@/native/phoneBio";
import { useVault } from "@/ui/state";

/** Which kinds make sense for a record that already exists (a card stays a card). Empty = any. */
export function shotKindsFor(draft: EntryData | null): ShotKind[] {
  if (!draft) return [];
  if (draft.kind === "card") return ["card"];
  if (draft.kind === "bank") return ["bank"];
  if (draft.kind === "identity") return ["identity"];
  if (draft.kind === "memo" && draft.template === "wifi") return ["wifi"];
  if (draft.kind === "web" || draft.kind === "app") return ["web", "membership"];
  return [];
}

type Props = {
  /** The record being edited; null = make a brand-new record from the picture. */
  base: EntryData | null;
  allowed?: ShotKind[];
  onApply: (data: EntryData) => void;
  /** Listen for Ctrl+V / drag-and-drop of a picture while mounted (the editor window). */
  listen?: boolean;
  label?: string;
  testId?: string;
  className?: string;
  /** v1.2.24: which side of a document this picture is (shown in the window title). */
  side?: string;
};

export function ShotFill({ base, allowed = [], onApply, listen = false, label, testId = "shot-fill", className = "ghost shot-btn", side }: Props) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const camera = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!listen) return;
    const onPaste = (e: ClipboardEvent) => {
      if (file) return;
      const img = imageFrom(e.clipboardData);
      if (img) { e.preventDefault(); setFile(img); }
    };
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");
    const onOver = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setDragging(true); } };
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) setDragging(false); };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      const img = imageFrom(e.dataTransfer);
      if (img) setFile(img);
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [listen, file]);

  return (
    <>
      <button type="button" className={className} data-testid={testId} onClick={() => input.current?.click()}
        title={en ? "Pick, drop or paste (Ctrl+V) a screenshot — it is read on this device only" : "Ekran görüntüsü seç, sürükle bırak ya da Ctrl+V ile yapıştır — yalnız bu cihazda okunur"}>
        <ScanText size={15} />{label || (en ? "Fill from screenshot" : "Ekran görüntüsünden doldur")}
      </button>
      <input ref={input} type="file" accept="image/*" hidden data-testid={`${testId}-input`}
        onChange={(e) => { const f = imageFrom(e.target.files); e.target.value = ""; if (f) setFile(f); }} />
      {/* v1.2.51: Android's picker only lists saved pictures (iPhone offers the camera in the same menu). */}
      {phoneKind() === "android" && (
        <>
          <button type="button" className={className} data-testid={`${testId}-camera`} onClick={() => camera.current?.click()}>
            <Camera size={15} />{en ? "Take a photo" : "Fotoğraf çek"}
          </button>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden
            onChange={(e) => { const f = imageFrom(e.target.files); e.target.value = ""; if (f) setFile(f); }} />
        </>
      )}
      {dragging && !file && (
        <div className="shot-drop" data-testid="shot-drop"><ImageUp size={34} /><strong>{en ? "Drop the screenshot here" : "Ekran görüntüsünü buraya bırak"}</strong><span>{en ? "It is read on this device only" : "Yalnız bu cihazda okunur"}</span></div>
      )}
      {file && <ShotModal file={file} base={base} allowed={allowed} side={side} onClose={() => setFile(null)} onApply={(d) => { setFile(null); onApply(d); }} />}
    </>
  );
}

function ShotModal({ file, base, allowed, side, onClose, onApply }: { file: File; base: EntryData | null; allowed: ShotKind[]; side?: string; onClose: () => void; onApply: (d: EntryData) => void }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const L = (tr: string, eng: string) => (en ? eng : tr);
  const preview = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(preview), [preview]);
  const [progress, setProgress] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<ShotKind | "">("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    let live = true;
    readImageText(file, (p) => live && setProgress(p), shotScore)
      .then((t) => { if (live) setText(t); })
      .catch(() => { if (live) setError(L("Görüntü okunamadı. Başka bir görüntü dene.", "Could not read the picture. Try another one.")); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const result = useMemo(() => {
    if (text === null) return null;
    const auto = parseScreenshotText(text);
    const force = kind || (allowed.length && !allowed.includes(auto.kind) ? allowed[0] : undefined);
    return force ? parseScreenshotText(text, force) : auto;
  }, [text, kind, allowed]);

  // v1.2.24: what the record already has — the same value (nothing to do) or a different one (the user decides)
  const conflicts = useMemo(() => (result ? shotConflicts(base, result) : {}), [result, base]);
  const same = useMemo(() => (result ? shotSame(base, result) : new Set<string>()), [result, base]);
  // v1.2.25: a saved number that fails its check digit is corrected by one that passes (front vs back of an ID)
  const fixes = useMemo(() => (result ? shotFixes(base, result) : new Set<string>()), [result, base]);
  useEffect(() => {
    if (!result) return;
    const saved = (k: string) => (k === "name" ? base?.name : base?.fields[k]) || "";
    setValues(Object.fromEntries(result.found.map((f) => { const v0 = same.has(f.key) && saved(f.key) ? saved(f.key) : f.value; return [f.key, SHOT_DATE_KEYS.has(f.key) ? toTrDate(v0) : v0]; })));
    setPicked(new Set(result.found.filter((f) => !(f.key in conflicts) && !same.has(f.key)).map((f) => f.key)));
  }, [result, conflicts, same]);

  useEffect(() => {
    // Esc closes only this window, not the editor underneath
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const kinds = (allowed.length ? allowed : (Object.keys(SHOT_KIND_LABELS) as ShotKind[]));
  const count = result ? result.found.filter((f) => picked.has(f.key) && !same.has(f.key) && (values[f.key] || "").trim()).length : 0;
  const conflictCount = Object.keys(conflicts).length;
  const toggle = (set: Set<string>, key: string) => { const n = new Set(set); if (n.has(key)) n.delete(key); else n.add(key); return n; };

  function apply() {
    if (!result) return;
    const stored = Object.fromEntries(Object.entries(values).map(([k, val]) => [k, SHOT_DATE_KEYS.has(k) ? fromTrDate(val) : val]));
    onApply(applyShot(base, result, picked, stored, new Set([...Object.keys(conflicts), ...fixes].filter((k) => picked.has(k)))));
  }

  return (
    <div className="modal-back key-top-back shot-back" onClick={onClose}>
      <div className="modal modal-flex shot-modal" data-testid="shot-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head-sticky">
          <strong className="row" style={{ gap: 8 }}><ScanText size={18} />{L("Ekran görüntüsünden doldur", "Fill from screenshot")}{side ? <span className="shot-side">{side}</span> : null}</strong>
          <button type="button" className="iconbtn modal-close-btn" aria-label={L("Kapat", "Close")} onClick={onClose}><X size={17} /></button>
        </div>
        <div className="shot-body modal-body-scroll">
          <div className="shot-thumb"><img src={preview} alt="" /></div>
          <div className="shot-main">
            {text === null && !error && (
              <div className="shot-reading" data-testid="shot-reading">
                <span className="row" style={{ gap: 8 }}><Loader2 size={16} className="spin" />{progress < 0.3 ? L("Okuma motoru hazırlanıyor… (ilk kullanımda birkaç saniye)", "Preparing the reader… (a few seconds the first time)") : progress < 0.48 ? L("Yazılar okunuyor…", "Reading the text…") : L("Fotoğraf yan ya da ters olabilir, çevirip yeniden okunuyor…", "The photo may be sideways or upside down — turning and reading again…")}</span>
                <div className="shot-bar"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
              </div>
            )}
            {error && <p className="shot-error" role="alert">{error}</p>}
            {result && (
              <>
                <label className="field">
                  {L("Bu ne?", "What is it?")}
                  <select data-testid="shot-kind" value={kind || result.kind} disabled={kinds.length === 1} onChange={(e) => setKind(e.target.value as ShotKind)}>
                    {kinds.map((k) => <option key={k} value={k}>{en ? SHOT_KIND_LABELS[k].en : SHOT_KIND_LABELS[k].tr}</option>)}
                  </select>
                </label>
                {result.found.length === 0 ? (
                  <p className="muted" data-testid="shot-empty">{L("Bu görüntüde kaydedilecek bir bilgi bulamadım. Daha yakın ve net bir görüntü dene ya da türü yukarıdan değiştir.", "No usable details found. Try a closer, sharper picture or change the type above.")}</p>
                ) : (
                  <>
                    {conflictCount > 0 && <p className="shot-conflict-note" data-testid="shot-conflict-note">{L(`${conflictCount} alan kayıttakinden farklı okundu. Hangisi doğruysa onu seç; işaretlemezsen kayıttaki kalır.`, `${conflictCount} field(s) differ from the record. Pick the right one; unticked keeps what is saved.`)}</p>}
                    <p className="muted small">{base ? L("İşaretli olanlar boş alanlara yazılır; doldurduğun alanlara dokunulmaz.", "Ticked values go into empty fields; fields you already filled are left alone.") : L("Kontrol et, gerekirse düzelt; işaretli olanlar yeni kayda yazılır.", "Check and correct if needed; ticked values go into the new entry.")}</p>
                    <div className="shot-fields" data-testid="shot-fields">
                      {/* values that differ first, then new ones, then those already saved */}
                      {[...result.found].sort((a, b) => (a.key in conflicts ? 0 : same.has(a.key) ? 2 : 1) - (b.key in conflicts ? 0 : same.has(b.key) ? 2 : 1)).map((f) => (
                        <div key={f.key} className={`shot-field ${picked.has(f.key) ? "on" : ""} ${f.key in conflicts ? "conflict" : ""} ${same.has(f.key) ? "same" : ""}`} data-testid="shot-field">
                          <input type="checkbox" checked={picked.has(f.key) && !same.has(f.key)} disabled={same.has(f.key)} aria-label={f.label} onChange={() => setPicked((p) => toggle(p, f.key))} />
                          <span className="shot-label">{f.label}
                            {f.key in conflicts && <small className="shot-was" data-testid={`shot-was-${f.key}`}>{L("Kayıtta:", "Saved:")} {SHOT_DATE_KEYS.has(f.key) ? toTrDate(conflicts[f.key]) : f.secret ? "••••" : conflicts[f.key]} — {picked.has(f.key) ? L("bu okunan yazılacak", "will be replaced") : L("kayıttaki kalacak", "kept")}</small>}
                            {fixes.has(f.key) && <small className="shot-was ok" data-testid={`shot-fix-${f.key}`}>{L("Kayıttaki numara sağlamadan geçmedi; bu doğru olan, düzeltilecek", "The saved number fails its check; this one is right")}</small>}
                            {same.has(f.key) && <small className="shot-was ok">{L("Kayıtta aynısı var", "Already saved")}</small>}
                          </span>
                          <input className={f.secret ? "mono" : ""} type={f.secret && !shown.has(f.key) ? "password" : "text"} value={values[f.key] ?? ""} data-testid={`shot-val-${f.key}`}
                            onChange={(e) => { const val = e.target.value; setValues((x) => ({ ...x, [f.key]: val })); setPicked((p) => new Set(p).add(f.key)); }} />
                          {f.secret ? <button type="button" className="iconbtn" aria-label={L("Göster", "Show")} onClick={() => setShown((s) => toggle(s, f.key))}>{shown.has(f.key) ? <EyeOff size={14} /> : <Eye size={14} />}</button> : <span />}
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <button type="button" className="linkbtn small" onClick={() => setShowRaw((s) => !s)}>{showRaw ? L("Okunan metni gizle", "Hide the text read") : L("Okunan metni göster", "Show the text read")}</button>
                {showRaw && <pre className="shot-raw" data-testid="shot-raw">{text || L("(metin yok)", "(no text)")}</pre>}
              </>
            )}
          </div>
        </div>
        <div className="modal-foot-sticky shot-foot">
          <span className="shot-private"><ShieldCheck size={14} />{L("Görüntü yalnız bu cihazda okundu; hiçbir yere gönderilmedi, saklanmadı.", "Read on this device only; the picture was not sent anywhere or stored.")}</span>
          <span className="row" style={{ gap: 8 }}>
            <button type="button" className="ghost" onClick={onClose}>{L("Vazgeç", "Cancel")}</button>
            <button type="button" className="primary" data-testid="shot-apply" disabled={!count} onClick={apply}><Check size={15} />{L(`Alanlara yerleştir (${count})`, `Fill in (${count})`)}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
