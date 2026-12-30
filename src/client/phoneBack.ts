// v1.2.64: Android's own back button. The app has no page history, so the button used to leave the app even when a
// window was open. It now presses the close / back button of whatever is on top (add / edit windows save on that).
const CLOSERS = ".modal-close-btn, [data-back], .mobile-back, .wizard-back";
const LAYERS = ".modal-back, .book-page, .note-writer, .notes-editor.open";

function layerOf(el: Element): number {
  const box = el.closest(LAYERS);
  if (!box) return 0;
  return Number.parseInt(getComputedStyle(box).zIndex, 10) || 1;
}

/** Returns true when something was open, so the phone must not leave the app. */
export function pressBack(doc: Document = document): boolean {
  let top: HTMLElement | null = null;
  let best = -1;
  for (const el of doc.querySelectorAll<HTMLElement>(CLOSERS)) {
    if (!el.getClientRects().length) continue;
    const layer = layerOf(el);
    if (layer >= best) { best = layer; top = el; }
  }
  // A window without a close button (a one-time recovery code, for example) must be answered, not skipped.
  const windows = [...doc.querySelectorAll(".modal-back")].filter((w) => w.getClientRects().length);
  if (windows.some((w) => layerOf(w) > best)) return true;
  if (!top) return false;
  if (!(top as HTMLButtonElement).disabled) top.click(); // disabled = it is saving right now
  return true;
}

export function installPhoneBack() {
  (window as unknown as { pm169Back?: () => boolean }).pm169Back = () => pressBack();
}
