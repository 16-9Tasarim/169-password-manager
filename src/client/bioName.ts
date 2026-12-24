// v1.2.20: the device's own name for biometric unlock — «Windows Hello» on Windows, «Touch ID» on a Mac,
// «Face ID / Touch ID» on iPhone / iPad, «Parmak izi / yüz» on Android. Texts are written with «Windows Hello»
// and swapped here, so one wording serves every platform.
let appleKind: "face" | "touch" | "" = "";
/** v1.2.51: the iPhone app reports which one the device has, so a Face ID iPhone never says «Touch ID». */
export function setAppleBio(kind: unknown) {
  appleKind = kind === "face" || kind === "touch" ? kind : "";
}

export function bioName(ua?: string, lang: "tr" | "en" = "tr"): string {
  const s = ua ?? (typeof navigator !== "undefined" ? navigator.userAgent || "" : "");
  if (/iPhone|iPad|iPod/i.test(s)) return appleKind === "face" ? "Face ID" : appleKind === "touch" ? "Touch ID" : "Face ID / Touch ID";
  if (/Macintosh|Mac OS X/i.test(s)) return "Touch ID";
  if (/Android/i.test(s)) return lang === "en" ? "Fingerprint / face" : "Parmak izi / yüz";
  return "Windows Hello";
}

export function withBio(text: string, lang: "tr" | "en" = "tr", ua?: string): string {
  if (!text || !text.includes("Windows Hello")) return text;
  const name = bioName(ua, lang);
  if (name === "Windows Hello") return text;
  // «Windows Hello / Touch ID / …» lists must not repeat the same name.
  return text.replace(/Windows Hello( \/ Touch ID)?/g, name);
}
