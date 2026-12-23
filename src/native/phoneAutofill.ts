import { loginHost } from "@/client/caughtLogin";
import type { OpenItem } from "@/client/types";
import { hasPhoneBio } from "@/native/phoneBio";
import { fillName } from "@/client/siteTitle";

/**
 * Fills logins into other phone apps and sites. The app hands the open vault's logins to its AutoFill extension /
 * service (encrypted, key behind the biometric check, this device only) once 169 PM is picked in the phone settings.
 */
export type PhoneAutofillState = { enabled: boolean; biometry: boolean; saves: boolean; supported?: boolean; chrome?: "on" | "off" | "" };
export type PhoneCaught = { id: string; host: string; title: string; user: string; pass: string; account: string; item: string };
type Row = { id: string; name: string; hosts: string[]; user: string; pass: string };
type AutofillPlugin = {
  state(): Promise<PhoneAutofillState>;
  sync(options: { known?: string[]; accounts: { id: string; logins: Row[] }[] }): Promise<void>;
  waiting(): Promise<{ items: PhoneCaught[] }>;
  drop(options: { ids: string[] }): Promise<void>;
  openSettings(): Promise<void>;
  openChrome(): Promise<void>;
  clear(): Promise<void>;
};

let plugin: AutofillPlugin | null = null;
async function call<T>(run: (fill: AutofillPlugin) => Promise<T>): Promise<T> {
  const { registerPlugin } = await import("@capacitor/core");
  plugin ??= registerPlugin<AutofillPlugin>("PM169Autofill");
  return run(plugin);
}

const OFF: PhoneAutofillState = { enabled: false, biometry: false, saves: false };
export async function phoneAutofillState(): Promise<PhoneAutofillState> {
  if (!hasPhoneBio()) return OFF;
  return call((fill) => fill.state()).catch(() => OFF);
}

export function autofillRows(items: OpenItem[]): Row[] {
  return items
    .filter((item) => !item.deletedAt && (item.data.kind === "web" || item.data.kind === "app"))
    .flatMap((item) => item.data.logins.map((login, index) => ({
      id: index ? `${item.id}#${index}` : item.id,
      name: fillName(item.data.name || "", item.data.url, login.user || ""),
      hosts: [loginHost(item.data.url)].filter(Boolean),
      user: login.user || "",
      pass: login.pass || "",
    })))
    .filter((row) => row.pass);
}

type SyncAccount = { accountId: string; source: string; locked: boolean; items: OpenItem[] };
let last = "";
/** Locked accounts keep their earlier copy (office accounts only appear after unlocking). Returns false while AutoFill is off. */
export async function syncPhoneAutofill(accounts: SyncAccount[]) {
  const state = await phoneAutofillState();
  if (!state.enabled || !state.biometry) {
    // Switched off in the phone settings: leave nothing behind.
    if (hasPhoneBio() && last !== "off") { await call((fill) => fill.clear()).catch(() => undefined); last = "off"; }
    return false;
  }
  const real = accounts.filter((row) => row.source !== "demo");
  if (!real.some((row) => !row.locked)) return true;
  const known = real.every((row) => !row.locked) ? real.map((row) => row.accountId) : undefined;
  const payload = { ...(known ? { known } : {}), accounts: real.filter((row) => !row.locked).map((row) => ({ id: row.accountId, logins: autofillRows(row.items) })) };
  const next = JSON.stringify(payload);
  if (next === last) return true;
  await call((fill) => fill.sync(payload));
  last = next;
  return true;
}

/** An account was removed from this phone: drop the shared copy; accounts still open are written again. */
export async function clearPhoneAutofill() {
  if (!hasPhoneBio()) return;
  last = "";
  await call((fill) => fill.clear()).catch(() => undefined);
}

export async function phoneCaughtLogins() {
  if (!hasPhoneBio()) return [];
  return call((fill) => fill.waiting()).then((result) => result.items || []).catch(() => [] as PhoneCaught[]);
}

export async function dropPhoneCaught(ids: string[]) {
  if (ids.length) await call((fill) => fill.drop({ ids })).catch(() => undefined);
}

/** Android only: Chrome has its own switch for filling from another app. */
export function openChromeAutofillSettings() {
  return call((fill) => fill.openChrome());
}

export function openPhoneAutofillSettings() {
  return call((fill) => fill.openSettings());
}
