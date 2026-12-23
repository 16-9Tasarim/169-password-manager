// v1.2.11 — sub-categories stored as one name "Parent › Child" (Ekip Merkezi keeps a flat list; the name shows the same there).
// "›" is used because existing names already contain "/" (e.g. "Developer / Sunucu / Posta").
export const CAT_SEP = " › ";

export const parentOf = (name: string) => (name.includes(CAT_SEP) ? name.slice(0, name.indexOf(CAT_SEP)).trim() : name.trim());
export const leafOf = (name: string) => (name.includes(CAT_SEP) ? name.slice(name.indexOf(CAT_SEP) + CAT_SEP.length).trim() : name.trim());
export const isChild = (name: string) => name.includes(CAT_SEP);
export const joinCat = (parent: string, leaf: string) => (parent.trim() ? `${parent.trim()}${CAT_SEP}${leaf.trim()}` : leaf.trim());
/** true when `name` is the group itself or one of its sub-categories. */
export const inGroup = (name: string, group: string) => name === group || name.startsWith(group + CAT_SEP);

/** Top-level groups (in order of first appearance) with their children. A child without a parent category still creates its group. */
export function catTree(names: string[]) {
  const order: string[] = [];
  const kids = new Map<string, string[]>();
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const p = parentOf(name);
    if (!kids.has(p)) { kids.set(p, []); order.push(p); }
    if (isChild(name) && !kids.get(p)!.includes(name)) kids.get(p)!.push(name);
  }
  return order.map((p) => ({ parent: p, children: kids.get(p)! }));
}
