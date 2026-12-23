// v1.2.15: «Aboneliklerim» — what you pay every month / year, from the optional subscription fields of a record.
export type SubFields = { subPrice?: string; subCurrency?: string; subCycle?: string; subRenew?: string };
export type Sub = { id: string; name: string; price: number; currency: string; cycle: "month" | "year"; monthly: number; renew: string | null };

/** «1.299,90» «1299.9» «149,99 TL» → number (Turkish and English writing both work). */
export function parsePrice(raw: string | undefined): number {
  let s = String(raw || "").replace(/[^\d.,]/g, "");
  if (!s) return 0;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", "."); // 1.299,90
  else s = s.replace(/,/g, ""); // 1,299.90
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** The next renewal on or after `today`, moving an old date forward by whole cycles. */
export function nextRenewal(date: string | undefined, cycle: "month" | "year", today = new Date()): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let step = 0;
  let cur = base;
  while (cur.getTime() < t && step < 600) {
    step += 1;
    cur = cycle === "year" ? new Date(Date.UTC(y + step, m - 1, d)) : new Date(Date.UTC(y, m - 1 + step, d));
  }
  return cur.toISOString().slice(0, 10);
}

export function collectSubs(items: { id: string; deletedAt?: string | null; data: { name: string; fields: Record<string, string> } }[], today = new Date()): Sub[] {
  const out: Sub[] = [];
  for (const it of items) {
    if (it.deletedAt) continue;
    const f = it.data.fields as SubFields;
    const price = parsePrice(f.subPrice);
    if (!price) continue;
    const cycle = f.subCycle === "year" ? "year" : "month";
    out.push({ id: it.id, name: it.data.name, price, currency: f.subCurrency || "TRY", cycle, monthly: cycle === "year" ? price / 12 : price, renew: nextRenewal(f.subRenew, cycle, today) });
  }
  return out.sort((a, b) => (a.renew || "9999").localeCompare(b.renew || "9999") || b.monthly - a.monthly);
}

/** Totals per currency (no exchange rates — amounts are never mixed). */
export function subTotals(subs: Sub[]) {
  const map = new Map<string, { monthly: number; yearly: number; count: number }>();
  for (const s of subs) {
    const row = map.get(s.currency) || { monthly: 0, yearly: 0, count: 0 };
    row.monthly += s.monthly;
    row.yearly += s.monthly * 12;
    row.count += 1;
    map.set(s.currency, row);
  }
  return [...map.entries()].map(([currency, v]) => ({ currency, ...v }));
}

export function daysUntil(date: string | null, today = new Date()) {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
}
