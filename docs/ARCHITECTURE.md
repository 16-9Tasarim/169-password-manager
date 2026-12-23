# Architecture

## Layers

```
┌──────────────── UI (React 19, src/ui) ─────────────────┐
│ App.tsx shell · VaultList · ItemDetail · EditorModal   │
│ SecurityDashboard · Calendar · Documents · Notes · ... │
├──────────────── State (src/ui/state.tsx) ──────────────┤
│ accounts · lock/unlock · unified unlock · sync · errors│
├──────── Client logic (src/client) ─────────────────────┤
│ cryptoV2 · secretKey · emergencyKit · offlineBackup     │
│ importers / stickyImport · match / siteMatch · ocr      │
├──────── Data (src/lib/firebaseVault.ts) ───────────────┤
│ Firebase Auth + Firestore REST/SDK; api(path) facade   │
└────────────────────────────────────────────────────────┘
        ▲ same UI, served by:
  Firebase Hosting (PWA) · Electron embedded server (127.0.0.1:16948) · Capacitor WebView
```

`src/lib/firebaseVault.ts` exposes one `api(path, { method, body })` facade. The UI calls it the same way in every mode. In local server mode, `app/api/[...path]` and `src/server/` back it instead of Firebase. The static build sets those aside.

## Crypto v2 (envelope encryption)

```
PBKDF2-SHA256( utf8(master password) || 0x00 || Secret Key (128-bit, device only), salt, 600 000 ) ─► KEK (AES-256-GCM)
(the iteration count is fixed; a lower one is rejected as a downgrade)
KEK ──AES-GCM wrap──► VaultKey (random 256-bit)
VaultKey ──AES-GCM wrap──► ItemKey (per item)
ItemKey ──AES-GCM (AAD = item id + version)──► item ciphertext
```

- A fresh 96-bit IV on every write.
- `migrationV2.ts` upgrades v1 vaults. It checks a full round trip before it removes anything old.
- The Secret Key is printed in the Emergency Kit. It is never sent to the server, and the Firestore rules reject fields that would carry it.

## Firestore data model (all values are ciphertext or wrapped keys unless noted)

| Path | Contents |
| --- | --- |
| `vaultUsers/{uid}` | wrapped VaultKey, KDF params, public key; subcollections `items`, `snapshots` (immutable), `recoveryTransfers` (≤15 min) |
| `users/{email}` | profile and role; `devices`, `events` (security log, 14 days), `blobs/*` (encrypted settings such as nav order) |
| `allowlist/{email}` | invite-only membership; `role: member|admin`, `disabled` |
| `invites/{sha256(code)}` | single-use invite codes, 7 days |
| `accessRequests/{email}`, `accessMeta/{day}` | beta requests (no sign-in) and a daily counter (≤30/day); `accessMeta` is readable by admins only |
| `officeVault`, `officeMembers`, `sharedItems`, `shares`, `publicKeys` | shared office vault and share links |

Everything else is denied (`match /{document=**}`). Deleting history needs a recent sign-in (`recentLogin()`: `auth_time` within the last 10 minutes).

## Desktop (Electron, `desktop/`)

- `main.cjs` runs the window, the tray, start at login (`--hidden`), a single-instance lock and Windows Hello. Windows Hello uses WebAuthn in the renderer plus DPAPI. The global quick-search palette is also here.
- `embeddedServer.cjs` serves the packaged `out/` on 127.0.0.1 with a strict CSP and a Host check (no `file://`).
- `autofill/bridge.cjs` and `bridgeCrypto.cjs` are the local bridge for the extensions. It is paired with a 6-digit code and uses AES-256-GCM plus HMAC, with replay protection.
- `native-host.*` is the Native Messaging host. `extensions.cjs` detects browsers and installs the extension.
- `clipboardGuard.cjs` handles the clipboard. It keeps copies out of the Windows clipboard history and clears them after 30 s if the value is still there.
- `offlineBackup.cjs` keeps 6 rotating encrypted backups: 3 daily, 2 weekly and 1 monthly.
- `updater.cjs` updates the app. It downloads over https only, follows at most 5 redirects, and gives up after 60 s idle. It checks the SHA-256 and unpacks with `tar.exe`. On Mac it uses `ditto` and checks `codesign` and the team id.

## Extensions (`extensions/chromium` → synced to firefox/safari)

- `content.js` adds the in-field icon and the login menu, which can fill, or fill and submit. The save panel runs in a Shadow DOM.
- `background.js` and `vault.js` talk to the desktop app through Native Messaging or the local bridge. They can also use Firestore REST.
- `crypto.js` uses `urlMatches`. The *domain* rule means the same host, ignoring `www.`. The *site* rule means the same registrable domain under the Public Suffix List (`siteMatch.js`, generated).

## Release flow

1. Bump `package.json` and update the release notes in `scripts/write-update-meta.mjs`.
2. Run `npx tsc --noEmit`, then `npm test`, then `npm run build:firebase`, then the e2e scripts.
3. Build the desktop app. Run `node scripts/write-update-meta.mjs` again, then `npm run build:firebase` again so the zip ends up in `out/`.
4. Check that `out/` contains no `.exe`, `.dmg` or `.appx`.
5. Deploy. Then check the live `updates/latest.json`.
