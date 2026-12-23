# 169 Password Manager

A **zero-knowledge, multi-account password manager**. It runs on the web as a PWA, on Windows and macOS (Electron), in browser extensions (Chromium, Firefox, Safari) and on phones (Capacitor for iOS and Android, with native autofill).

It was designed and built by **Onaltıyadokuz Stüdyo (16:9 Studio)** for its own office and family use, and is published here so others can learn from it, audit it and keep developing it.

> 🇹🇷 Türkçe özet: [aşağıda](#türkçe-özet).

---

## Why this exists

The goal was to replace a classic desktop password manager while keeping the everyday behaviour people are used to:

- The window's **X** button minimises to the system tray.
- The app starts **silently in the tray** at sign-in.
- The tray icon is **grey when locked and emerald when unlocked**.
- One **Windows Hello / Touch ID** unlock opens **every linked account** at once: personal, office and team.
- **One click** stars an item, or copies its username or password.
- Copied passwords are cleared from the clipboard after 30 s and are excluded from the Windows clipboard history.
- It **works offline**, with an encrypted local cache and rotating encrypted offline backups.
- It **imports** Sticky Password XML (folders and groups included), browser CSV files, bookmarks and ICS calendars.

## Security model, in short

| Piece | What it does |
| --- | --- |
| **Crypto v2** (`src/client/cryptoV2.ts`) | Your master password and a 128-bit **Secret Key** that lives only on your devices go through PBKDF2-SHA256 with 600,000 iterations together. The result is the key-encryption key (KEK). The KEK wraps a random 256-bit VaultKey, and the VaultKey wraps one key per item. Everything uses AES-256-GCM with AAD and a fresh 96-bit IV on every write. Only the browser's own WebCrypto is used; there is no WASM crypto. |
| **Server** | Stores only ciphertext and wrapped keys. The server never sees plain text, the Secret Key or the VaultKey; Firestore rules refuse writes that contain them. |
| **Isolation** | Each personal vault stands alone. An admin cannot decrypt another person's vault. |
| **Recovery** | Emergency Kit, plus an optional admin-approved recovery using RSA-OAEP / SHA-256 with a *pinned* admin key fingerprint (`src/client/emergencyKit.ts`). |
| **Brute force** | 5 attempts for the PIN or master password; on desktop the counter is kept in the main process so it cannot be tampered with. |
| **Extensions ↔ desktop** | Native Messaging, or a local bridge paired with a 6-digit code: AES-256-GCM plus HMAC, with replay and tamper protection. |
| **Autofill site matching** | Uses the Public Suffix List, so a password saved for `alice.github.io` is never offered on `bob.github.io`. |
| **Breach check** | Have I Been Pwned with k-anonymity: only the first 5 characters of the SHA-1 hash leave the device. |
| **OCR (fill from a screenshot)** | Runs fully on the device (tesseract.js, LSTM). The engine and language files are served locally, never from a CDN. |

Publishing this code does not weaken anyone's vault. The security comes from the user's own keys, not from secret code. The Firebase web config in a client is public by design; access is enforced by `firestore.rules`.

Found a vulnerability? See [SECURITY.md](SECURITY.md).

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

**169 Password Manager**, Onaltıyadokuz Stüdyo'nun kendi ofisi ve ailesi için geliştirdiği **sıfır bilgili** (zero-knowledge) bir şifre yöneticisidir. Web'de, Windows ve Mac'te, tarayıcı eklentilerinde ve telefonda çalışır.

- **Şifreler yalnızca sizin cihazınızda açılır.** Ana şifre ve Gizli Anahtar cihazdan çıkmaz. Sunucu yalnızca şifreli veriyi saklar.
- **Kodun açık olması güvenliği azaltmaz.** Güvenlik gizli koddan değil, kullanıcının kendi anahtarlarından gelir.
- Gerçek e-posta adresleri, proje kimlikleri ve mağaza bilgileri bu depodan çıkarılmış, yerlerine örnek değerler konmuştur.
- Kendi kurulumunuz için [docs/SETUP.md](docs/SETUP.md) dosyasını izleyin.
- Lisans: **Apache 2.0**. Bu proje üzerine geliştirme yaparsanız NOTICE dosyasını korumanız ve Onaltıyadokuz Stüdyo'yu kaynak olarak belirtmeniz gerekir.
