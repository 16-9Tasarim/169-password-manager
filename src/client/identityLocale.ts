const TR_MAP: Record<string, string> = {
  ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U",
  â: "a", Â: "A", î: "i", Î: "I", û: "u", Û: "U",
};

const COUNTRY_EN: Record<string, string> = {
  turkiye: "Turkey",
  türkiye: "Turkey",
  tr: "Turkey",
};

export const IDENTITY_LOCALE_FIELDS = [
  "firstName",
  "lastName",
  "address1",
  "city",
  "state",
  "country",
  "company",
  "jobTitle",
] as const;

export type IdentityLocaleField = (typeof IDENTITY_LOCALE_FIELDS)[number];

export function transliterateTr(value: string) {
  return value.replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (ch) => TR_MAP[ch] || ch);
}

export function localeKey(field: string, lang: "tr" | "en") {
  return lang === "en" ? `${field}En` : field;
}

export function identityValue(fields: Record<string, string>, field: string, lang: "tr" | "en") {
  const tr = (fields[field] || "").trim();
  const en = (fields[`${field}En`] || "").trim();
  if (lang === "en") {
    if (en) return en;
    if (!tr) return "";
    const mapped = COUNTRY_EN[tr.toLocaleLowerCase("tr-TR")] || COUNTRY_EN[transliterateTr(tr).toLowerCase()];
    if (field === "country" && mapped) return mapped;
    return transliterateTr(tr);
  }
  return tr || en;
}

export function fillMissingEnglish(fields: Record<string, string>) {
  const next = { ...fields };
  for (const field of IDENTITY_LOCALE_FIELDS) {
    if (!(next[`${field}En`] || "").trim() && (next[field] || "").trim()) {
      next[`${field}En`] = identityValue(next, field, "en");
    }
  }
  return next;
}
