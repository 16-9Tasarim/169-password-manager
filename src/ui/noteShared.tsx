"use client";

import { Star } from "lucide-react";
import type { OpenItem } from "@/client/types";
import { isBook } from "@/client/books";
import { useVault } from "@/ui/state";

type Accounts = ReturnType<typeof useVault>["accounts"];
export type NoteRow = { item: OpenItem; accountId: string };

export function noteRows(accounts: Accounts, books: boolean): NoteRow[] {
  return accounts.flatMap((account) =>
    account.locked
      ? []
      : account.items
          .filter((item) => !item.deletedAt && item.data.kind === "memo" && item.data.template !== "wifi" && item.data.template !== "calendar" && item.data.template !== "expiry" && isBook(item.data) === books)
          .map((item) => ({ item, accountId: account.accountId })),
  );
}

export const isFav = (item: OpenItem) => Boolean(item.data.favorite || item.data.quickAccess);

/** v1.2.60: one star for «Favoriler / Hızlı Erişim» — the note then also shows on the start screen. */
export function FavStar({ item, accountId, size = 16, label }: { item: OpenItem; accountId: string; size?: number; label?: boolean }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const on = isFav(item);
  const text = on ? (en ? "In Favourites" : "Favorilerde") : (en ? "Add to Favourites" : "Favorilere ekle");
  return (
    <button type="button" className={`note-star ${on ? "on" : ""} ${label ? "with-label" : ""}`} data-testid="note-fav" aria-pressed={on}
      title={on ? (en ? "Shown in Favourites / Quick Access — click to remove" : "Favoriler / Hızlı Erişim'de görünüyor — kaldırmak için tıkla") : (en ? "Show in Favourites / Quick Access" : "Favoriler / Hızlı Erişim'de göster")}
      onClick={(e) => {
        e.stopPropagation();
        const next = !on;
        void v.saveItem(accountId, { ...item.data, favorite: next, quickAccess: next }, item).then(() =>
          v.setToast({ text: next ? (en ? "Added to Favourites / Quick Access" : "Favoriler / Hızlı Erişim'e eklendi") : (en ? "Removed from Favourites" : "Favorilerden çıkarıldı") }));
      }}>
      <Star size={size} fill={on ? "currentColor" : "none"} />{label && <span>{text}</span>}
    </button>
  );
}

