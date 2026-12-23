/**
 * Turkish phone input helpers (v1.2.4).
 * Empty field on focus -> "+90 "; typing/pasting -> "+90 5XX XXX XX XX".
 * Foreign numbers (other + country codes) are preserved untouched, and the user can
 * delete the "+90" prefix to type another country code without the field fighting back.
 */

export const TR_PHONE_PREFIX = "+90 ";

function groupNational(digits: string): string {
  const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)].filter(Boolean);
  let out = parts.join(" ");
  if (digits.length > 10) out += " " + digits.slice(10);
  return out;
}

/** True when the raw text is clearly a non-Turkish international number. */
export function isForeignPhoneInput(raw: string): boolean {
  const value = String(raw || "").trim();
  if (value.startsWith("+")) {
    const rest = value.slice(1).replace(/[^\d]/g, "");
    if (!rest) return false;
    if (rest.startsWith("90")) return false;
    if (rest === "9") return false;
    return true;
  }
  if (value.startsWith("00")) {
    const rest = value.slice(2).replace(/[^\d]/g, "");
    return Boolean(rest) && !rest.startsWith("90");
  }
  return false;
}

function hadTurkishPrefix(previous: string): boolean {
  const p = String(previous || "").trim();
  return p.startsWith("+") || p.startsWith("0") || p.startsWith("90");
}

/**
 * Format while typing. `previous` is the value before this edit.
 */
export function formatTurkishPhoneInput(raw: string, previous = ""): string {
  const value = String(raw ?? "");
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (isForeignPhoneInput(trimmed)) return value;
  const deleting = String(previous || "").length > value.length;
  const compact = trimmed.replace(/[\s()-]/g, "");

  // Partial prefixes: keep exactly what the user has (lets them delete +90 and type +1).
  if (["+", "+9", "+90", "0", "9", "90", "00", "009", "0090"].includes(compact)) {
    if (!deleting && (compact === "+90" || compact === "0090")) return "+90 ";
    return trimmed;
  }

  let digits = trimmed.replace(/[^\d]/g, "");
  if (trimmed.startsWith("+")) {
    digits = digits.slice(2); // "+90" guaranteed by isForeignPhoneInput
  } else if (trimmed.startsWith("00")) {
    digits = digits.slice(2);
    if (digits.startsWith("90")) digits = digits.slice(2);
  } else if (digits.startsWith("90") && digits.length >= 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = digits.replace(/^0+/, "");
  } else {
    // Plain digits without prefix. If the user previously removed the +90 prefix by hand
    // (previous had no prefix either), keep what they typed.
    if (previous && !hadTurkishPrefix(previous)) return value;
    if (deleting && previous && !hadTurkishPrefix(previous)) return value;
  }
  if (!digits) return "+90 ";
  return TR_PHONE_PREFIX + groupNational(digits);
}

/** On focusing an empty phone field, prefill "+90 ". */
export function prefillPhoneOnFocus(value: string): string {
  return String(value || "").trim() ? value : TR_PHONE_PREFIX;
}

/** Before saving / on blur: a bare "+90" (no digits after it) is treated as empty. */
export function cleanPhoneOnSave(value: string): string {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const compact = trimmed.replace(/[\s()-]/g, "");
  if (["+90", "0090", "+", "90", "+9", "0"].includes(compact)) return "";
  return trimmed;
}

/** Clean identity phone fields in a draft before saving. */
export function cleanIdentityPhones<T extends Record<string, string>>(fields: T): T {
  const next: Record<string, string> = { ...fields };
  for (const key of ["phoneMobile", "phoneHome"]) {
    if (key in next) next[key] = cleanPhoneOnSave(next[key]);
  }
  return next as T;
}
