// v1.2.7 — screenshots / images inside secure notes.
// Images are downscaled on-device and stored as data URLs in the note's encrypted fields
// (fields.noteImages = JSON array), so they stay zero-knowledge like the rest of the note.

/** Encrypted Firestore item docs must stay well under 1 MB; keep all images of one note under this. */
export const NOTE_IMAGES_MAX_TOTAL = 650_000;
const MAX_SIDE = 1600;

export function parseNoteImages(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((src) => typeof src === "string" && src.startsWith("data:image/")) : [];
  } catch {
    return [];
  }
}

export function serializeNoteImages(list: string[]): string {
  return list.length ? JSON.stringify(list) : "";
}

export function noteImagesSize(list: string[]): number {
  return list.reduce((sum, src) => sum + src.length, 0);
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image_decode_failed")); };
    img.src = url;
  });
}

/** Downscale + re-encode an image (screenshot) so it fits the encrypted-sync budget. */
export async function compressNoteImage(file: Blob, budget = 450_000): Promise<string> {
  const img = await loadImage(file);
  let side = MAX_SIDE;
  let quality = 0.85;
  for (let attempt = 0; attempt < 7; attempt += 1) {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas_unavailable");
    ctx.drawImage(img, 0, 0, w, h);
    let out = canvas.toDataURL("image/webp", quality);
    if (!out.startsWith("data:image/webp")) out = canvas.toDataURL("image/jpeg", quality);
    if (out.length <= budget) return out;
    side = Math.round(side * 0.8);
    quality = Math.max(0.5, quality - 0.08);
  }
  throw new Error("image_too_large");
}

/** Pull image files out of a paste / drop event. */
export function imageFilesFrom(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files: File[] = [];
  for (const item of Array.from(data.items || [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (!files.length) for (const file of Array.from(data.files || [])) if (file.type.startsWith("image/")) files.push(file);
  return files;
}
