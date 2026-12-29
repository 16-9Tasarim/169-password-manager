"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { CATEGORY_COLORS, uid, type Category } from "@/client/types";
import { useVault } from "@/ui/state";
import { SaveHead, useTopEscape } from "@/ui/SaveHead";
import { catTree, inGroup, isChild, joinCat, leafOf, parentOf } from "@/client/catTree";
import type { OpenItem } from "@/client/types";

/** v1.2.11: every category name a record has (own category by id, Ekip categories by name). */
export function itemCatNames(item: OpenItem, cats: Category[]): string[] {
  const own = item.data.categoryId ? cats.find((c) => c.id === item.data.categoryId)?.name : "";
  const ekip = String(item.data.fields.ekipCats || "").split(",").map((x) => x.trim()).filter(Boolean);
  return own ? [own, ...ekip] : ekip;
}

export function categoryColorHex(colorId: string): string {
  return CATEGORY_COLORS.find((c) => c.id === colorId)?.hex || "#10b981";
}

export function CategorySidebarSection() {
  const v = useVault();
  const en = v.settings.lang === "en";
  const active = v.accounts.find((a) => a.accountId === v.active && !a.locked) || v.accounts.find((a) => !a.locked) || null;
  const [modal, setModal] = useState<{ mode: "new" | "edit"; cat?: Category; parent?: string } | null>(null);
  // v1.2.18: empty categories are hidden (not deleted) — «Boş kategoriler (N)» shows them for editing.
  const [showEmpty, setShowEmpty] = useState(false);

  const cats = active?.cats || [];
  // A category created while the app is open stays visible even while it is still empty.
  const seen = useRef<{ account: string; names: Set<string> } | null>(null);
  const fresh = useRef<Set<string>>(new Set());
  const accountKey = active?.accountId || "";
  if (!seen.current || seen.current.account !== accountKey) { seen.current = { account: accountKey, names: new Set(cats.map((c) => c.name)) }; fresh.current = new Set(); }
  for (const c of cats) if (!seen.current.names.has(c.name)) { seen.current.names.add(c.name); fresh.current.add(c.name); }
  const items = active ? active.items.filter((item) => !item.deletedAt) : [];
  const countOf = (name: string, child: boolean) => items.filter((item) => itemCatNames(item, cats).some((n) => (child ? n === name : inGroup(n, name)))).length;
  const emptyCount = cats.filter((c) => countOf(c.name, isChild(c.name)) === 0 && !fresh.current.has(c.name)).length;

  return (
    <div className="nav-group" data-testid="sidebar-categories">
      <div className="nav-label nav-label-row">
        <span>{en ? "CATEGORIES" : "KATEGORİLER"}</span>
        {active && (
          <button
            type="button"
            className="nav-label-add"
            data-testid="add-category-btn"
            title={en ? "New Category" : "Yeni Kategori"}
            aria-label={en ? "New Category" : "Yeni Kategori"}
            onClick={() => setModal({ mode: "new" })}
          >
            <Plus size={13} />
          </button>
        )}
      </div>
      {cats.length === 0 ? (
        <button
          type="button"
          className="navbtn cat-empty-btn"
          data-testid="empty-add-category-btn"
          disabled={!active}
          onClick={() => active && setModal({ mode: "new" })}
        >
          <Tag size={15} />
          <span>{en ? "New Category" : "Yeni Kategori"}</span>
        </button>
      ) : (
        catTree(cats.map((c) => c.name)).map(({ parent, children }) => {
          // v1.2.11: tree — main category, then its sub-categories (indented).
          const parentCat = cats.find((c) => c.name === parent) || null;
          const groupView = parentCat ? `cat:${parentCat.id}` : `catg:${parent}`;
          const rows = [{ name: parent, cat: parentCat, view: groupView, child: false }, ...children.map((n) => {
            const cat = cats.find((c) => c.name === n) || null;
            return { name: n, cat, view: cat ? `cat:${cat.id}` : `catg:${n}`, child: true };
          })];
          return rows.map((row) => {
            const isSelected = v.view === row.view;
            const count = countOf(row.name, row.child);
            if (count === 0 && !isSelected && !showEmpty && !fresh.current.has(row.name)) return null;
            const hex = categoryColorHex(row.cat?.color || "teal");
            return (
              <div key={row.view} className={`${isSelected ? "cat-nav-row active" : "cat-nav-row"} ${row.child ? "cat-sub" : ""}`}>
                <button
                  type="button"
                  className={isSelected ? "navbtn active cat-nav-main" : "navbtn cat-nav-main"}
                  data-testid={row.cat ? `cat-nav-${row.cat.id}` : "cat-nav-group"}
                  onClick={() => v.setView(row.view)}
                  onContextMenu={(e) => { if (!active || !row.cat) return; e.preventDefault(); setModal({ mode: "edit", cat: row.cat }); }}
                >
                  <span className="cat-dot" style={{ background: hex }} />
                  <span className="cat-nav-name">{row.child ? leafOf(row.name) : row.name}</span>
                  <span className="count">{count}</span>
                </button>
                {active && (
                  <span className="cat-nav-actions">
                    {!row.child && (
                      <button type="button" className="cat-act-btn" title={en ? "Add sub-category" : "Alt kategori ekle"} aria-label={en ? "Add sub-category" : "Alt kategori ekle"} data-testid="cat-add-sub"
                        onClick={(e) => { e.stopPropagation(); setModal({ mode: "new", parent }); }}>
                        <Plus size={12} />
                      </button>
                    )}
                    {row.cat && (
                      <button type="button" className="cat-act-btn" title={en ? "Rename" : "Düzenle"} aria-label={en ? "Rename category" : "Kategoriyi düzenle"}
                        onClick={(e) => { e.stopPropagation(); setModal({ mode: "edit", cat: row.cat! }); }}>
                        <Pencil size={12} />
                      </button>
                    )}
                    {row.cat && (
                      <button type="button" className="cat-act-btn danger" title={en ? "Delete" : "Sil"} aria-label={en ? "Delete category" : "Kategoriyi sil"}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (v.view === row.view) v.setView("all");
                          void v.deleteCategory(active.accountId, row.cat!.id).then(() => {
                            v.setToast({ text: en ? "Category deleted" : "Kategori silindi" });
                          });
                        }}>
                        <Trash2 size={12} />
                      </button>
                    )}
                  </span>
                )}
              </div>
            );
          });
        })
      )}
      {active && emptyCount > 0 && (
        <button type="button" className="navbtn cat-empty-toggle" data-testid="cat-empty-toggle" onClick={() => setShowEmpty(!showEmpty)}>
          <span className="cat-empty-dash" />
          <span className="cat-nav-name">{showEmpty ? (en ? "Hide empty categories" : "Boş kategorileri gizle") : (en ? `Empty categories (${emptyCount})` : `Boş kategoriler (${emptyCount})`)}</span>
        </button>
      )}
      {modal && active && (
        <CategoryModal
          accountId={active.accountId}
          existing={modal.cat || null}
          cats={cats}
          defaultParent={modal.parent}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

export function CategoryModal({
  accountId,
  existing,
  cats,
  onClose,
  defaultParent,
}: {
  accountId: string;
  existing: Category | null;
  cats: Category[];
  onClose: () => void;
  defaultParent?: string;
}) {
  const v = useVault();
  const en = v.settings.lang === "en";
  // v1.2.11: sub-categories — «Üst kategori» + name → "Parent › Name".
  const [name, setName] = useState(existing ? leafOf(existing.name) : "");
  const [parent, setParent] = useState(existing && isChild(existing.name) ? parentOf(existing.name) : (defaultParent || ""));
  const parentChoices = Array.from(new Set(cats.map((c) => parentOf(c.name)))).filter((p) => p && (!existing || p !== existing.name));
  const [color, setColor] = useState(existing?.color || "emerald");
  const [saving, setSaving] = useState(false);

  // v1.2.64: back, ×, Esc and a click outside save first; only «Vazgeç» throws the changes away.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const now = JSON.stringify([name.trim(), parent, color]);
  const [start] = useState(now);
  const dirty = existing ? now !== start && Boolean(name.trim()) : Boolean(name.trim());
  const closeSaving = () => { if (saving) return; if (dirty) void handleSave(); else onClose(); };
  useTopEscape(boxRef, closeSaving);

  async function handleSave() {
    const leaf = name.replace(/›/g, "-").trim();
    if (!leaf || saving) return;
    const clean = joinCat(existing && !isChild(existing.name) && cats.some((c) => parentOf(c.name) === existing.name && c.id !== existing.id) ? "" : parent, leaf);
    setSaving(true);
    try {
      const next = existing
        ? cats.map((c) => {
          if (c.id === existing.id) return { ...c, name: clean, color };
          // renaming a parent renames its sub-categories too
          if (!isChild(existing.name) && isChild(c.name) && parentOf(c.name) === existing.name) return { ...c, name: joinCat(clean, leafOf(c.name)) };
          return c;
        })
        : [...cats, { id: uid(), name: clean, color }];
      await v.saveCategories(accountId, next);
      v.setToast({ text: existing ? (en ? "Category updated" : "Kategori güncellendi") : (en ? "Category created" : "Kategori oluşturuldu") });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-back" ref={boxRef} onClick={(e) => { if (e.target === e.currentTarget) closeSaving(); }}>
      <div className="modal modal-flex cat-modal" data-testid="category-modal">
        <SaveHead en={en} dirty={dirty} saving={saving} onClose={closeSaving} icon={<Tag size={16} />}
          title={existing ? (en ? "Edit Category" : "Kategoriyi Düzenle") : (en ? "New Category" : "Yeni Kategori")} />
        <div className="modal-body-scroll">
          {!(existing && !isChild(existing.name) && cats.some((c) => isChild(c.name) && parentOf(c.name) === existing.name)) && (
            <label className="field">
              {en ? "Parent category (optional)" : "Üst kategori (isteğe bağlı)"}
              <select data-testid="category-parent-select" value={parent} onChange={(e) => setParent(e.target.value)}>
                <option value="">{en ? "None — main category" : "Yok — ana kategori"}</option>
                {parentChoices.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
          )}
          <label className="field">
            {parent ? (en ? `Sub-category name (under ${parent})` : `Alt kategori adı (${parent} altında)`) : (en ? "Category Name" : "Kategori Adı")}
            <input
              data-testid="category-name-input"
              autoFocus
              value={name}
              placeholder={en ? "e.g. Work, Finance, Social, Travel" : "Örn. İş, Finans, Sosyal Medya, Alışveriş"}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handleSave(); }}
            />
          </label>
          <div className="field">
            <span>{en ? "Color" : "Renk"}</span>
            <div className="cat-color-row">
              {CATEGORY_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`cat-color-${c.id}`}
                  className={color === c.id ? "cat-color-swatch active" : "cat-color-swatch"}
                  title={en ? c.en : c.tr}
                  aria-label={en ? c.en : c.tr}
                  onClick={() => setColor(c.id)}
                >
                  <span style={{ background: c.hex }} />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-foot-sticky">
          <button type="button" className="ghost" onClick={onClose}>{v.t("action.cancel")}</button>
          <button
            type="button"
            className="primary"
            data-testid="category-save-btn"
            disabled={!name.trim() || saving}
            onClick={() => void handleSave()}
          >
            <Check size={15} />{v.t("action.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
