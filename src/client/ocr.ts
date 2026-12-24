// v1.2.23: reads the text in a picture ON THIS DEVICE (Tesseract, WebAssembly). The picture never leaves the device:
// the worker, the engine and the Turkish + English language data are all served by the app itself from /ocr/.
// v1.2.24: phone photos are often sideways (an ID card shot on a table). If the upright reading finds little,
// the picture is turned 90° / 270° / 180° and the reading that yields the most usable details wins.
import type { Worker } from "tesseract.js";

let workerPromise: Promise<Worker> | null = null;
let idleTimer: number | undefined;
let progressSink: ((p: number) => void) | undefined;

// v1.2.54 (Mac session): the Android packager unpacks *.gz and drops the suffix, so /ocr/lang/tur.traineddata.gz gave 404
// and scanning never worked on Android. There the plain .traineddata is read; web, Windows, Mac and iOS are unchanged.
function onAndroidApp(): boolean {
  const cap = (globalThis as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
  return cap?.getPlatform?.() === "android";
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM } = await import("tesseract.js");
      return createWorker(["tur", "eng"], OEM.LSTM_ONLY, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/core",
        langPath: "/ocr/lang",
        gzip: !onAndroidApp(),
        workerBlobURL: false,
        cacheMethod: "none", // nothing about the picture or the reading is stored
        logger: (m: { status: string; progress: number }) => progressSink?.(m.status === "recognizing text" ? m.progress : -1),
      });
    })().catch((err) => { workerPromise = null; throw err; });
  }
  return workerPromise;
}

const MAX_SIDE = 2600;
export const SURE_WORD = 60;

type OcrBlock = { paragraphs: { lines: { words: { text: string; confidence: number }[] }[] }[] };
/** The text rebuilt line by line from the words read with confidence ≥ SURE_WORD (0–100). */
export function confidentText(blocks: OcrBlock[] | null | undefined): string {
  if (!blocks?.length) return "";
  const out: string[] = [];
  for (const b of blocks) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const words = (l.words || []).filter((w) => w.confidence >= SURE_WORD && w.text.trim()).map((w) => w.text.trim());
    if (words.length) out.push(words.join(" "));
  }
  return out.join("\n");
}

/** Turned, resized, grey and with stronger contrast: what OCR reads best. */
function drawTurned(bmp: ImageBitmap, angle: 0 | 90 | 180 | 270): HTMLCanvasElement {
  const long = Math.max(bmp.width, bmp.height);
  const scale = long > MAX_SIDE ? MAX_SIDE / long : bmp.width < 900 && bmp.height < 900 ? Math.min(2.5, 1200 / Math.max(bmp.width, 1)) : 1;
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const side = angle === 90 || angle === 270;
  const canvas = document.createElement("canvas");
  canvas.width = side ? h : w;
  canvas.height = side ? w : h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "grayscale(1) contrast(1.35)";
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  return canvas;
}

/**
 * Reads the picture; `judge` scores a reading (how many usable details it gave). Stops early once a reading is good
 * enough (`goodEnough`), otherwise tries the other three orientations and returns the best text.
 */
export async function readImageText(file: Blob, onProgress?: (p: number) => void, judge?: (text: string) => number, goodEnough = 3): Promise<string> {
  window.clearTimeout(idleTimer);
  onProgress?.(0.02);
  const worker = await getWorker();
  let bmp: ImageBitmap | null = null;
  try { bmp = await createImageBitmap(file); } catch { bmp = null; }
  const angles: (0 | 90 | 180 | 270)[] = judge && bmp ? [0, 270, 90, 180] : [0];
  let best = { text: "", score: -1 };
  for (let i = 0; i < angles.length; i++) {
    // engine loading = first 30 %; each orientation tried shares the rest
    const base = 0.3 + (0.7 * i) / angles.length, span = 0.7 / angles.length;
    progressSink = (p) => onProgress?.(p < 0 ? Math.min(0.3, base) : base + span * p);
    const input = bmp ? drawTurned(bmp, angles[i]) : file;
    const { data } = await worker.recognize(input as never, {}, { text: true, blocks: true });
    // v1.2.24: a photo's background (leather, keyboard, wood) is read as random letters. Keep only the words the
    // engine itself is sure of; the full text stays as a second candidate in case that drops too much.
    const sure = confidentText(data.blocks);
    for (const text of sure ? [sure, data.text || ""] : [data.text || ""]) {
      const score = judge ? judge(text) : 0;
      if (score > best.score) best = { text, score };
    }
    if (!judge || best.score >= goodEnough) break;
  }
  progressSink = undefined;
  bmp?.close();
  onProgress?.(1);
  // free the memory a while after the last use
  idleTimer = window.setTimeout(() => { void workerPromise?.then((w) => w.terminate()); workerPromise = null; }, 120_000);
  return best.text;
}

/** The first picture in a paste / drop / file input. */
export function imageFrom(list: DataTransfer | FileList | null | undefined): File | null {
  if (!list) return null;
  const files = "files" in list ? Array.from(list.files) : Array.from(list as FileList);
  const fromItems = "items" in list ? Array.from(list.items).filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean) as File[] : [];
  return [...files, ...fromItems].find((f) => f.type.startsWith("image/")) || null;
}
