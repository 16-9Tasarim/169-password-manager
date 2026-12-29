// v1.2.59: answers the Windows passkey manager (desktop/passkeyProvider.cjs) inside the app.
// prepare: read the request, make sure a personal vault is open, choose the passkey.
// finish:  create (saved into the personal vault) or sign. abort: forget the prepared step.
import {
  b64,
  createPasskey,
  excludedHit,
  matchingPasskeys,
  parseGetAssertion,
  parseMakeCredential,
  signAssertion,
  unb64,
  type CreatedPasskey,
  type GetAssertionRequest,
  type StoredPasskey,
} from "@/client/passkeyAuth";
import { emptyEntry, type EntryData } from "@/client/types";

export const HR_CANCELLED = "80090036";
export const HR_NOT_FOUND = "80090011";
export const HR_EXISTS = "8009000F";
export const HR_FAIL = "80004005";

type HostItem = { id: string; deletedAt?: string | null; data: EntryData };
export type HostAccount = { accountId: string; locked?: boolean; source?: string; items: HostItem[]; user: { email: string; accountKind?: string } };

export type PasskeyChoice = { id: string; title: string; user: string; vault: string };

export type HostDeps = {
  accounts: () => HostAccount[];
  activeId: () => string;
  /** Show the window and ask for unlock; resolves true once a personal vault is open (false = gave up). */
  waitForUnlock: (signal: AbortSignal) => Promise<boolean>;
  /** Several passkeys answer: the user picks one (null = cancelled). */
  pick: (choices: PasskeyChoice[], signal: AbortSignal) => Promise<string | null>;
  save: (accountId: string, data: EntryData) => Promise<void>;
  toast: (text: string, tone: "ok" | "error") => void;
  lang: () => "tr" | "en";
};

type Prepared =
  | { kind: "create"; accountId: string; created: CreatedPasskey }
  | { kind: "get"; stored: StoredPasskey; req: GetAssertionRequest };

/** Passkeys live in the user's own 169 vaults, personal first (never in the shared Ekip Merkezi vault). */
export function personalOpen(accounts: HostAccount[]): HostAccount[] {
  const own = accounts.filter((a) => !a.locked && a.source === "local");
  return [...own.filter((a) => a.user.accountKind !== "office"), ...own.filter((a) => a.user.accountKind === "office")];
}

export function passkeyRecords(accounts: HostAccount[]) {
  return personalOpen(accounts).flatMap((a) =>
    a.items
      .filter((i) => !i.deletedAt && i.data.kind === "passkey" && Boolean(i.data.passkey?.privateKey))
      .map((i) => ({ accountId: a.accountId, email: a.user.email, item: i, passkey: i.data.passkey as StoredPasskey }))
  );
}

/** What Windows lists in its own passkey picker (names only, never a key). */
export function windowsCredentialList(accounts: HostAccount[]) {
  return passkeyRecords(accounts).map((r) => ({
    credentialId: r.passkey.credentialId,
    rpId: r.passkey.rpId,
    rpName: r.passkey.rpName || r.passkey.rpId,
    userHandle: r.passkey.userHandle,
    userName: r.passkey.userName || r.item.data.logins[0]?.user || "",
    displayName: r.passkey.displayName || r.passkey.userName || "",
  }));
}

export function passkeyEntry(created: CreatedPasskey): EntryData {
  const p = created.passkey;
  const data = emptyEntry("passkey");
  data.name = p.rpName && p.rpName !== p.rpId ? p.rpName : p.rpId.replace(/^www\./, "");
  data.url = `https://${p.rpId}`;
  data.passkey = { ...p };
  if (data.logins[0]) data.logins[0].user = p.userName || p.displayName || "";
  return data;
}

export function createPasskeyHost(deps: HostDeps) {
  const prepared = new Map<string, Prepared>();
  const aborts = new Map<string, AbortController>();
  const en = () => deps.lang() === "en";

  async function ensureOpen(signal: AbortSignal): Promise<{ ok: boolean; unlockedNow: boolean }> {
    if (personalOpen(deps.accounts()).length) return { ok: true, unlockedNow: false };
    const ok = await deps.waitForUnlock(signal);
    return { ok: ok && personalOpen(deps.accounts()).length > 0, unlockedNow: true };
  }

  async function prepare(opId: string, kind: string, requestB64: string) {
    const ctrl = new AbortController();
    aborts.set(opId, ctrl);
    try {
      const raw = unb64(requestB64);
      if (kind === "create") {
        const req = parseMakeCredential(raw);
        const open = await ensureOpen(ctrl.signal);
        if (!open.ok) return { ok: false, hr: HR_CANCELLED };
        if (excludedHit(passkeyRecords(deps.accounts()), req)) return { ok: false, hr: HR_EXISTS };
        const personal = personalOpen(deps.accounts());
        const active = personal.find((a) => a.accountId === deps.activeId());
        const target = active && active.user.accountKind !== "office" ? active : personal[0];
        const created = await createPasskey(req);
        prepared.set(opId, { kind: "create", accountId: target.accountId, created });
        return { ok: true, opId, verified: open.unlockedNow, user: req.userName || req.displayName, hint: req.rpId };
      }
      if (kind === "get") {
        const req = parseGetAssertion(raw);
        const open = await ensureOpen(ctrl.signal);
        if (!open.ok) return { ok: false, hr: HR_CANCELLED };
        const hits = matchingPasskeys(passkeyRecords(deps.accounts()), req);
        if (!hits.length) return { ok: false, hr: HR_NOT_FOUND };
        let chosen = hits[0];
        if (hits.length > 1) {
          const id = await deps.pick(
            hits.map((h) => ({ id: h.item.id, title: h.item.data.name || h.passkey.rpId, user: h.passkey.userName || h.passkey.displayName || "", vault: h.email })),
            ctrl.signal
          );
          const found = hits.find((h) => h.item.id === id);
          if (!found) return { ok: false, hr: HR_CANCELLED };
          chosen = found;
        }
        prepared.set(opId, { kind: "get", stored: chosen.passkey, req });
        return { ok: true, opId, verified: open.unlockedNow, user: chosen.passkey.userName || chosen.passkey.displayName || "", hint: req.rpId };
      }
      return { ok: false, hr: HR_FAIL };
    } catch {
      return { ok: false, hr: HR_FAIL };
    } finally {
      aborts.delete(opId);
    }
  }

  async function finish(opId: string) {
    const step = prepared.get(opId);
    prepared.delete(opId);
    if (!step) return { ok: false, hr: HR_FAIL };
    try {
      if (step.kind === "create") {
        const data = passkeyEntry(step.created);
        await deps.save(step.accountId, data);
        deps.toast(en() ? `Passkey saved for ${data.name}.` : `${data.name} için geçiş anahtarı kaydedildi.`, "ok");
        return { ok: true, authData: b64(step.created.authData), credId: b64(step.created.credentialId) };
      }
      const a = await signAssertion(step.stored, step.req);
      return {
        ok: true,
        authData: b64(a.authData),
        sig: b64(a.signature),
        credId: b64(a.credentialId),
        userId: b64(a.userId),
        userName: step.stored.userName || "",
        displayName: step.stored.displayName || step.stored.userName || "",
      };
    } catch {
      if (step.kind === "create") deps.toast(en() ? "The passkey could not be saved." : "Geçiş anahtarı kaydedilemedi.", "error");
      return { ok: false, hr: HR_FAIL };
    }
  }

  function abort(opId: string) {
    prepared.delete(opId);
    aborts.get(opId)?.abort();
    aborts.delete(opId);
  }

  /** One message from desktop/passkeyProvider.cjs. */
  async function handle(msg: { id?: string; step?: string; kind?: string; request?: string; opId?: string }) {
    if (msg.step === "prepare") {
      const opId = String(msg.id || "");
      return prepare(opId, String(msg.kind || ""), String(msg.request || ""));
    }
    if (msg.step === "finish") return finish(String(msg.opId || ""));
    if (msg.step === "abort") { abort(String(msg.opId || "")); return { ok: true }; }
    return { ok: false, hr: HR_FAIL };
  }

  return { handle, abort };
}
