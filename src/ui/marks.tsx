"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, FileCheck2, 
  AppWindow,
  Bookmark,
  Building2,
  CreditCard,
  Fingerprint,
  Globe,
  KeyRound,
  Landmark,
  Lock,
  NotebookPen,
  Shield,
  Star,
  User,
  Wifi,
  Clock3 } from "lucide-react";
import { faviconUrlFor } from "@/client/favicon";
import { isBook } from "@/client/books";
import { entropyOf, strengthLabel } from "@/client/passwords";
import { entryPassword, isExpiryReminderEntry, type Kind, type OpenItem } from "@/client/types";
import type { Account } from "@/ui/state";

export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <div className="mark" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 32 32" fill="none">
        <path d="M16 3.2 27 7.4v8.1c0 6.7-4.4 11.1-11 13.3C9.4 26.6 5 22.2 5 15.5V7.4L16 3.2Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <circle cx="16" cy="14.2" r="3.1" stroke="#14B8A6" strokeWidth="1.7" />
        <path d="M16 17.3v5.2M16 20.4h2.6" stroke="#14B8A6" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function isWifiItem(item: OpenItem) {
  return item.data.kind === "memo" && (item.data.template === "wifi" || Boolean(item.data.fields.ssid));
}

export function itemSecret(item: OpenItem) {
  return entryPassword(item.data) || item.data.fields.password || item.data.fields.licenseKey || "";
}

export function accountTone(account: Account): "personal" | "office" {
  if (account.source === "ekip" || account.user.accountKind === "office") return "office";
  const label = `${account.user.displayLabel} ${account.user.email}`.toLowerCase();
  if (label.includes("work") || label.includes("iş") || account.user.email.startsWith("work.")) return "office";
  return "personal";
}

export function AccountGlyph({ account }: { account: Account }) {
  const tone = accountTone(account);
  return (
    <span className={`badge-icon ${tone}`}>
      {tone === "office" ? <Building2 size={18} strokeWidth={1.75} /> : <User size={18} strokeWidth={1.75} />}
    </span>
  );
}

const KIND_ICON: Record<Kind | "wifi", typeof Globe> = {
  web: Globe,
  app: AppWindow,
  identity: User,
  card: CreditCard,
  bank: Landmark,
  memo: NotebookPen,
  bookmark: Bookmark,
  passkey: Fingerprint,
  document: FileCheck2,
  wifi: Wifi,
};

export function SiteFavicon({ url, name, fallback }: { url?: string | null; name?: string | null; fallback?: ReactNode }) {
  const src = faviconUrlFor(url);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const letter = ((name || "").trim().slice(0, 1) || "?").toUpperCase();
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) setFailed(true);
        }}
      />
    );
  }
  return <>{fallback ?? <span>{letter}</span>}</>;
}

export function ItemGlyph({ item }: { item: OpenItem }) {
  // v1.2.62: books show their cover (kept encrypted inside the record).
  if (isBook(item.data)) {
    const src = item.data.fields.bookCover || "";
    return <div className="tile book">{src.startsWith("data:image/") ? <img src={src} alt="" /> : <BookOpen />}</div>;
  }
  const wifi = isWifiItem(item);
  const expiry = isExpiryReminderEntry(item.data);
  const kind = wifi ? "wifi" : item.data.kind;
  const Icon = expiry ? Clock3 : (KIND_ICON[kind] || KeyRound);
  const letter = ((item.data.name || "").trim().slice(0, 1) || "?").toUpperCase();
  const supportsFavicon = (kind === "web" || kind === "bookmark" || kind === "passkey") && Boolean(item.data.url);
  return (
    <div className={`tile ${expiry ? "expiry" : kind}`}>
      {supportsFavicon ? (
        <SiteFavicon url={item.data.url} name={item.data.name} fallback={kind === "web" ? <span>{letter}</span> : <Icon />} />
      ) : kind === "web" ? (
        <span>{letter}</span>
      ) : (
        <Icon />
      )}
    </div>
  );
}

export function StrengthDot({ item }: { item: OpenItem }) {
  const secret = itemSecret(item);
  if (!secret) return null;
  const label = strengthLabel(entropyOf(secret));
  return <span className={`strength ${label}`} title={label} />;
}

export function FavoriteMark({ on }: { on: boolean }) {
  if (!on) return null;
  return <Star className="star" size={12} strokeWidth={1.75} fill="currentColor" />;
}

export function LockMark({ locked }: { locked: boolean }) {
  return locked ? <Lock size={14} strokeWidth={1.75} /> : <Shield size={14} strokeWidth={1.75} />;
}
