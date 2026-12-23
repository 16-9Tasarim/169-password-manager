"use client";
// v1.2.22: which account's records a screen shows — Kişisel, Ofis or Ekip Merkezi — must be clear at a glance.
// Every view uses the account picked in the account bar (an empty pick = «Tüm hesaplar»), and every row says
// which account it belongs to when more than one account is on screen.
import { Building2, Layers, UserRound, Users } from "lucide-react";
import type { Account } from "@/ui/state";
import { useVault } from "@/ui/state";

const NICK_KEY = "pm169.accountNick";

export function accountNicks(): Record<string, string> {
  try { const raw = JSON.parse(window.localStorage.getItem(NICK_KEY) || "{}"); return raw && typeof raw === "object" ? raw : {}; } catch { return {}; }
}

export function setAccountNick(accountId: string, name: string) {
  const all = accountNicks();
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (clean) all[accountId] = clean; else delete all[accountId];
  try { window.localStorage.setItem(NICK_KEY, JSON.stringify(all)); } catch { /* storage unavailable */ }
}

/** v1.2.13: the name shown for an account — office vault is «Ekip Merkezi» (its e-mail can be the same as the personal one). */
export function accountName(account: { accountId?: string; source?: string; user: { email: string; displayLabel?: string } }) {
  const nick = account.accountId && typeof window !== "undefined" ? accountNicks()[account.accountId] : "";
  if (nick) return nick;
  if (account.source === "ekip") return "Ekip Merkezi";
  return account.user.displayLabel || account.user.email;
}

export type AccountKind = "personal" | "office" | "ekip";

export function accountKind(account: Pick<Account, "source" | "user">): AccountKind {
  if (account.source === "ekip") return "ekip";
  if (account.user.accountKind === "office") return "office";
  return "personal";
}

export function kindLabelOf(kind: AccountKind, en: boolean) {
  if (kind === "ekip") return "Ekip Merkezi";
  if (kind === "office") return en ? "Office" : "Ofis";
  return en ? "Personal" : "Kişisel";
}

/** The unlocked accounts a screen should show: the picked one, or all when «Tüm hesaplar» is picked. */
export function scopeAccounts(accounts: Account[], active: string | null | undefined) {
  const open = accounts.filter((a) => !a.locked);
  if (!active) return open;
  const picked = open.filter((a) => a.accountId === active);
  return picked.length ? picked : accounts.some((a) => a.accountId === active) ? [] : open;
}

export function useScope() {
  const v = useVault();
  const accounts = scopeAccounts(v.accounts, v.active);
  const multi = accounts.length > 1;
  const byId = new Map(v.accounts.map((a) => [a.accountId, a]));
  const ownerOf = (itemId: string) => v.accounts.find((a) => a.items.some((it) => it.id === itemId));
  return { accounts, multi, byId, ownerOf, active: v.active };
}

const KIND_ICON = { personal: UserRound, office: Building2, ekip: Users } as const;

/** Small coloured label: green = personal, blue = office / Ekip Merkezi. */
export function AccountTag({ account, compact = false }: { account: Account | undefined | null; compact?: boolean }) {
  const v = useVault();
  if (!account) return null;
  const kind = accountKind(account);
  const Icon = KIND_ICON[kind];
  const name = accountName(account);
  const label = kindLabelOf(kind, v.settings.lang === "en");
  return (
    <span className={`acct-tag ${kind}`} data-testid="acct-tag" title={`${label} · ${account.user.email}`}>
      <Icon size={11} strokeWidth={2} />
      {compact ? name : name === label ? name : `${label} · ${name}`}
    </span>
  );
}

/** The strip at the top of a screen: «Gösterilen: Kişisel · the owner» or «Tüm hesaplar: …». */
export function ScopeBar({ what }: { what?: string }) {
  const v = useVault();
  const en = v.settings.lang === "en";
  const { accounts, multi } = useScope();
  if (!accounts.length) return null;
  return (
    <div className={`scope-bar ${multi ? "multi" : accountKind(accounts[0])}`} data-testid="scope-bar">
      {multi ? <Layers size={14} /> : null}
      <span className="scope-lead">{multi ? (en ? "All accounts" : "Tüm hesaplar") : (en ? "Showing" : "Gösterilen")}{what ? ` · ${what}` : ""}:</span>
      {accounts.map((a) => <AccountTag key={a.accountId} account={a} />)}
      <span className="scope-hint muted">{en ? "Pick another account above to switch" : "Değiştirmek için üstten hesap seç"}</span>
    </div>
  );
}
