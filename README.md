# 169 Password Manager

A **multi-account password manager with client-side encryption**: records are encrypted on the device before they are stored. E-mail reset is on by default for v1 accounts and is an exception to strict zero-knowledge; see [Known trade-offs](#known-trade-offs-read-before-you-fork). It runs on the web as a PWA, on Windows and macOS (Electron), in browser extensions (Chromium, Firefox, Safari) and on phones (Capacitor for iOS and Android, with native autofill).

It was designed and built by **Onaltıyadokuz Stüdyo (16:9 Studio)** for its own office and family use, and is published here so others can learn from it, audit it and keep developing it.

> 🇹🇷 Türkçe özet: [aşağıda](#türkçe-özet).

**Current version: 1.2.68** (December 2026).

---

## Why this exists

The goal was to replace a classic desktop password manager while keeping the everyday behaviour people are used to:

- The window's **X** button minimises to the system tray.
- The app starts **silently in the tray** at sign-in.
- The tray icon is **grey when locked and emerald when unlocked**.
- One **Windows Hello / Touch ID** unlock opens **every linked account** at once: personal, office and team.
- **One click** stars an item, or copies its username or password.
- Copied passwords are cleared from the clipboard after 30 s and are excluded from the Windows clipboard history.
- It **works offline**, with an encrypted local cache and rotating encrypted offline backups (locked with the master password + the device's Secret Key).
- It **imports** XML exports (folders and groups included), browser CSV files, bookmarks and ICS calendars.

## Security model, in short

| Piece | What it does |
| --- | --- |
| **Encryption** | **Default (v1):** the master password goes through PBKDF2-SHA256 with 600,000 iterations; the result unwraps the account's RSA private key, which unwraps one AES-256-GCM key per item. **Optional Crypto v2** (`src/client/cryptoV2.ts`, turned on per account under Settings → Security): the master password *and* a 128-bit **Secret Key** that lives only on your devices go into the same KDF; the result wraps a random 256-bit VaultKey. Everything uses AES-256-GCM with a fresh 96-bit IV; only the browser's WebCrypto is used. |
| **Server** | Stores only ciphertext and wrapped keys; it never sees plain text, the master password or the Secret Key. |
| **Isolation** | Each personal vault stands alone. An admin cannot decrypt another person's vault. |
| **Recovery** | Emergency Kit, plus an optional admin-approved recovery using RSA-OAEP / SHA-256 with a *pinned* admin key fingerprint (`src/client/emergencyKit.ts`). |
| **Brute force** | 5 attempts for the PIN or master password; on desktop the counter is kept in the main process so it cannot be tampered with. |
| **Extensions ↔ desktop** | Native Messaging, or a local bridge paired with a 6-digit code: AES-256-GCM plus HMAC, with replay and tamper protection. |
| **Autofill site matching** | Uses the Public Suffix List, so a password saved for `alice.github.io` is never offered on `bob.github.io`. |
| **Breach check** | Have I Been Pwned with k-anonymity: only the first 5 characters of the SHA-1 hash leave the device. |
| **OCR (fill from a screenshot)** | Runs fully on the device (tesseract.js, LSTM). The engine and language files are served locally, never from a CDN. |

### Known trade-offs (read before you fork)

These are deliberate choices for an easy daily workflow. Decide for your own deployment:

- **E-mail reset of the master password (v1 accounts).** To allow "I forgot my master password" by e-mail, a recovery copy of the private key and the key that opens it are stored in the user's own Firestore document (`users/{email}/private/recovery`). Whoever controls the user's e-mail / Google account (or the Firebase project) can therefore open a v1 vault without the master password. Since 1.2.55 the security rules release that copy only 1 to 25 hours after a reset request stamped with the server time; every device of the account is warned at once and can cancel the request, and for 24 hours after a reset the owner can put the old master password back. This slows down and exposes an e-mail takeover; it does not stop someone with access to the Firebase project itself. Accounts upgraded to Crypto v2 remove this copy. If you do not want this, turn the e-mail reset off and rely on the Emergency Kit.
- **Remembered devices.** In the desktop app the key of a remembered vault is sealed by the operating system (DPAPI / Keychain); in a browser it can only stay in the browser's own storage. By default a vault stays open until the device restarts, and a device that was unlocked once can reopen with Windows Hello / Touch ID / PIN. Shorten the auto-lock in Settings for shared machines.
- **Short master passwords** (6+ characters for new ones; older 4-character ones still open) are allowed so a PIN can be used; the KDF cost is the only protection against guessing for such passwords.
- **Windows updates** are checked against a SHA-256 published with the release, not an Authenticode signature; sign your installer if you distribute it widely.

Publishing this code does not weaken anyone's vault. The security comes from the user's own keys, not from secret code. The Firebase web config in a client is public by design; access is enforced by `firestore.rules`.

Found a vulnerability? See [SECURITY.md](SECURITY.md).

## Recent changes

- **1.2.68:** Favourites grouped by record type in sections that open and close, category and short-name suggestions for bookmarks, and a new Books screen for phones and narrow windows with full-screen notes that save themselves.
- **1.2.67:** the correct master password is no longer refused after a reset or after it was changed on another device.
- **1.2.66:** a Book option in the Add window, and Books listed separately under Notes in the side menu, each with its own count.
- **1.2.64:** Back and close buttons that save in every editor window; full-screen editors on phones.
- **1.2.62:** tap a book cover to open its full page (wide review box, page-numbered notes), author and category fill in from the title, bold / underline / italic in book notes, add a whole category to Favourites, and page-note saves that wait for each other so no text is lost.
- **1.2.61:** on phones the bottom «More» button lists every section, and an open note fits the screen.
- **1.2.60:** a Books tab next to Notes (`src/ui/BooksView.tsx`, `src/client/books.ts`): books are encrypted vault items; to find a cover, only the title and author are sent to Open Library. Notes take pictures and tables inside the text, fonts and favourites. The browser extension became simpler and has no password or pairing step while the desktop app is open.
- **1.2.59:** passkey provider for Windows (`desktop/passkey`, `desktop/passkeyProvider.cjs`); passkeys are kept in the vault, the native helper holds no keys.
- **1.2.58:** the save prompt suggests the vault that already holds logins for the site and lets you pick another one; a login caught while the team vault is locked waits and is saved there after unlock instead of going to the personal vault; bulk category, title and field changes are written in batches; the extension tells only the configured team site whether it is installed and unlocked.
- **1.2.57:** the desktop update list (`updates/latest.json`) is signed with Ed25519 and the app installs only what a valid signature names (`desktop/updater.cjs`, `scripts/write-update-meta.mjs`; generate your own key pair and put your public key in `UPDATE_PUBLIC_KEYS`); in a plain browser tab the remembered vault copy and the browser Hello key are locked with a key held in a session cookie, so they are forgotten when the browser closes; extensions installed from the app folder are refreshed at start-up.
- **1.2.56:** simpler security settings (plain explanations, real switches); the unfinished admin-approved recovery row and the Crypto v2 upgrade offer were removed from Settings (accounts already on v2 keep their Emergency Kit); the auto-categorize chip is icon-only.
- **1.2.55:** e-mail reset waits 1 hour (enforced by the Firestore rules) with «Cancel» on the other devices and a 24-hour undo with the old master password; the small account documents encrypted with the master-derived key (settings, folders, categories, menu order) survive a master password change or reset, because older keys are kept sealed for the account's own RSA key pair (`src/client/vaultKeyEscrow.ts`); Settings gets a password section (change the master password, new recovery code, turn on two-step sign-in with a QR code, new backup codes); a browser tab locks after 1 hour without use by default; the web CSP lists the SHA-256 of every inline script of the build (`scripts/csp-hashes.mjs`), so current browsers ignore `'unsafe-inline'` for scripts.
- **1.2.54:** after a master password change the Windows Hello record is kept and renewed silently on the next unlock with the new password, instead of being removed. On phones Face ID / fingerprint turns on again by itself after that unlock; on a Mac, Touch ID is turned on again in Settings. Turning Hello off or signing out of an account also deletes the secret kept by Windows, so it never comes back by itself. The privacy page and the sign-in texts now say plainly that, while e-mail reset is on, a copy of the recovery key is kept on the server.
- **1.2.53:** coming back from the e-mail reset page now goes straight to the temporary-password step instead of offering to send another link; the reset parameter is removed from the address. On phones, Face ID / fingerprint turns on by itself after sign-in and the lock screen asks for it on open; categorization: the most specific address wins, records that fit no rule go to «Çeşitli» (Misc), a «Fix wrong categories» review, and a category chosen by hand is never changed automatically; a category still used by records can no longer be dropped by a device that did not know it; bookmark titles start with the site name. Reading text from photos works in the Android app (the packaged language data was not found before). Lost category names come back.
- **1.2.52:** the offline backup opens only when the server cannot be reached (one sign-in path in 1.2.50 also used it after a refusal), an untrusted device must be online for an account with 2FA, weak backups from before 1.2.48 are removed once a strong one is saved, the remembered key is sealed by the OS on desktop, new master passwords need 6 characters, and an e-mail reset warns the account's other devices.
- **1.2.51:** 2FA can be turned off in Settings, the e-mail reset switch shows its real state and stays off, and document photos work on phones.
- **1.2.50:** when you are signed in but there is no internet, the vault opens from this device's encrypted backup.
- **1.2.49:** security release. Offline backups are locked with the master password and the Secret Key, CSV export asks the owner to confirm, the Secret Key is never stored as plain text on desktop, and 2FA backup codes use a secure random source.
- **1.2.47:** first open-source release.

## Repository map

```
app/            Next.js 15 App Router pages (static export for Firebase Hosting)
src/client/     crypto, import/export, autofill matching, OCR parsing, settings, helpers
src/lib/        Firebase Auth + Firestore layer (firebaseVault.ts), project config (vaultFirebase.ts)
src/ui/         React 19 UI (App.tsx is the main shell)
src/ekip/       optional bridge to a separate team app ("Ekip Merkezi"); safe to remove
src/native/     desktop / phone bridges
desktop/        Electron main process: tray, Windows Hello + DPAPI, embedded UI server, updater, native host
extensions/     browser extensions; chromium/ is the source, `npm run extensions:sync` copies it to firefox/ and safari/
android/ ios/   Capacitor shells + Android AutofillService / iOS Credential Provider
firestore.rules all server-side access rules (default deny)
scripts/        build, release metadata, e2e (headless Chrome via CDP), rules-emulator tests
tests/          unit tests (tsx)
```

The architecture, data model and release flow are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Getting started

Requirements: Node.js 20+ (developed on Node 24–26) and npm 10+. The e2e scripts need Chrome or Edge. Python 3 is used for packing zips.

```bash
npm install
npm run dev              # http://127.0.0.1:3000 (local server mode)
npx tsc --noEmit         # type check
npm test                 # unit tests + security check
npm run build:firebase   # static export to out/ (also syncs and packs extensions)
node scripts/e2e-v125.mjs  # headless UI tests against out/ (needs build:firebase first)
```

To run your own instance, follow **[docs/SETUP.md](docs/SETUP.md)**. It covers the Firebase project, config values, the allowlist and owners, rules, hosting, the desktop installer, the extensions and the phone apps. Every value tied to the original deployment has been replaced with a placeholder such as `your-firebase-project`, `owner@example.com` or `YOUR_FIREBASE_WEB_API_KEY`.

## Platforms

| Platform | How it is built |
| --- | --- |
| Web / PWA | `npm run build:firebase` → Firebase Hosting |
| Windows | `npm run desktop:build:win-exe` (NSIS + portable, x64/arm64); Microsoft Store: `desktop:build:win-store` |
| macOS (Apple Silicon) | `npm run desktop:build:mac-dmg` with signing and notarisation; Swift helpers in `desktop/mac/` |
| Chromium / Firefox / Safari | `extensions/`; `scripts/pack-extensions.mjs`; `scripts/build-safari.mjs` |
| iOS / Android | `npm run build:mobile`, then `npm run cap:ios` / `cap:android` |

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). In short: every change must keep `npx tsc --noEmit`, `npm test` and the e2e scripts green. UI work has to look right in both dark and light themes and on phones.

## Credits and licence

Created by **Onaltıyadokuz Stüdyo (16:9 Studio)**. If you build on this project, please keep the [NOTICE](NOTICE) file and credit the original project.

Licensed under the **Apache License 2.0**; see [LICENSE](LICENSE). Third-party data and libraries keep their own licences; see [NOTICE](NOTICE). For example, the Public Suffix List is MPL-2.0 and tesseract.js is Apache-2.0.

---

## Türkçe özet

**169 Password Manager**, Onaltıyadokuz Stüdyo'nun kendi ofisi ve ailesi için geliştirdiği, kayıtları cihazda şifreleyen bir şifre yöneticisidir. E-posta ile sıfırlama açıkken tam «sıfır bilgili» (zero-knowledge) değildir; ayrıntı yukarıdaki «Known trade-offs» bölümünde. Web'de, Windows ve Mac'te, tarayıcı eklentilerinde ve telefonda çalışır.

- **Şifreler yalnızca sizin cihazınızda açılır.** Ana şifre ve Gizli Anahtar cihazdan çıkmaz. Sunucu yalnızca şifreli veriyi saklar.
- **Kodun açık olması güvenliği azaltmaz.** Güvenlik gizli koddan değil, kullanıcının kendi anahtarlarından gelir.
- Gerçek e-posta adresleri, proje kimlikleri ve mağaza bilgileri bu depodan çıkarılmış, yerlerine örnek değerler konmuştur.
- Kendi kurulumunuz için [docs/SETUP.md](docs/SETUP.md) dosyasını izleyin.
- Lisans: **Apache 2.0**. Bu proje üzerine geliştirme yaparsanız NOTICE dosyasını korumanız ve Onaltıyadokuz Stüdyo'yu kaynak olarak belirtmeniz gerekir.
