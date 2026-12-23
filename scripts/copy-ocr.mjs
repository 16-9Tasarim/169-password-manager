// v1.2.23: on-device text reading (OCR) files → public/ocr/. Nothing is fetched from a CDN at run time:
// the worker, the WASM engine (LSTM-only builds) and the Turkish + English language data are served by the app itself.
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const out = path.join(root, "public", "ocr");
const nm = (...p) => path.join(root, "node_modules", ...p);
const files = [
  [nm("tesseract.js", "dist", "worker.min.js"), "worker.min.js"],
  [nm("tesseract.js-core", "tesseract-core-lstm.wasm.js"), "core/tesseract-core-lstm.wasm.js"],
  [nm("tesseract.js-core", "tesseract-core-simd-lstm.wasm.js"), "core/tesseract-core-simd-lstm.wasm.js"],
  [nm("tesseract.js-core", "tesseract-core-relaxedsimd-lstm.wasm.js"), "core/tesseract-core-relaxedsimd-lstm.wasm.js"],
  [nm("@tesseract.js-data", "tur", "4.0.0_best_int", "tur.traineddata.gz"), "lang/tur.traineddata.gz"],
  [nm("@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"), "lang/eng.traineddata.gz"],
];
await mkdir(path.join(out, "core"), { recursive: true });
await mkdir(path.join(out, "lang"), { recursive: true });
for (const [from, to] of files) {
  await stat(from).catch(() => { console.error(`OCR file missing: ${from} — run npm install`); process.exit(1); });
  await copyFile(from, path.join(out, to));
}
console.log(`OCR files copied to public/ocr (${files.length})`);
