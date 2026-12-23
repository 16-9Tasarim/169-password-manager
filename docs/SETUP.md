# Running your own instance

Every value tied to the original deployment has been replaced with a placeholder. Replace each placeholder with your own value before you deploy.

A quick way to find them all:

```bash
git grep -nE "your-firebase-project|YOUR_FIREBASE_WEB_API_KEY|owner@example\.com|office[12]@example\.com|member@example\.com|pm\.example\.com|YOURTEAMID|YOURSTOREID|YourPublisher|YOUR_OAUTH_CLIENT_ID|your-org/your-releases-repo|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
```

## 1. Firebase project

1. Create a Firebase project. The free Spark plan is enough.
2. Turn on these services:
   - **Authentication**: Google and Email/Password providers.
   - **Cloud Firestore**: native mode.
   - **Hosting**.
3. Add a **Web app** and copy its config into:
   - `src/lib/vaultFirebase.ts` → `VAULT_FIREBASE`. The values are `apiKey`, `projectId`, `storageBucket`, `messagingSenderId` and `appId`.
   - `extensions/chromium/firebase.js`. Then run `npm run extensions:sync` to copy it to Firefox and Safari.
4. Replace `your-firebase-project` everywhere, including `firebase.json`, and create `.firebaserc`:

   ```json
   { "projects": { "default": "your-firebase-project" } }
   ```

5. Hosting addresses:
   - `src/lib/vaultFirebase.ts` → `FIREBASE_HOSTED`, `VAULT_HOST` and `LEGACY_HOST`. Use your custom domain and `<project>.web.app`.
   - Add the same hosts to Firebase Auth → **Authorized domains**.
   - Add the same hosts to the Google OAuth web client: add each as a JavaScript origin and add `https://<host>/__/auth/handler` as a redirect URI.
   - The desktop CSP and allow-lists that use the hosts are in `desktop/main.cjs` and `desktop/embeddedServer.cjs`. The dev-server CSP is in `middleware.ts`.

The web config is not a secret. Anyone can read it from the page. Access is enforced by `firestore.rules`.

## 2. Owners, admins and the allowlist

Sign-up is **invite-only**. These lists live in **two places, and both must match**:

| Where | What |
| --- | --- |
| `src/lib/vaultFirebase.ts` | `PRESEEDED_EMAILS` (always allowed), `ALLOWLIST_ADMINS` (the fixed owners), `OFFICE_ADMINS` (optional shared office vault) |
| `firestore.rules` | `preseeded()`, `ownerAdmin()`, `isOwnerEmail()`, and the office e-mails |

- The owners are the only people who can promote a member to admin.
- Admins can then add members, create invite codes (`invites/{sha256}`, single use, 7 days) and approve beta requests.
- `ACCESS_DAILY_MAX` in `src/lib/firebaseVault.ts` must equal the daily cap in the `accessMeta` rule (30).

Deploy the rules:

```bash
npx firebase-tools deploy --only firestore:rules --project your-firebase-project
```

Rules tests run against the local emulator. They need Java 21 or later:

```bash
npx firebase-tools emulators:exec --only firestore --project demo-test "node scripts/rules-emulator/admins.mjs"
```

See `scripts/rules-emulator/README.txt`.

## 3. Admin-approved recovery key (important)

`src/client/emergencyKit.ts` pins the SPKI SHA-256 fingerprint of the **original** admin's RSA-OAEP public key in `PINNED_ADMIN_FINGERPRINT`.

**Replace it with your own admin key's fingerprint**, or remove admin-approved recovery. If you leave it, your recovery flow would trust a key you do not control.

## 4. Web build and hosting

```bash
npm run build:firebase      # out/  (also writes public/updates/latest.json via scripts/write-update-meta.mjs)
npx firebase-tools deploy --only hosting,firestore:rules --project your-firebase-project
```

- Firebase Hosting on Spark refuses executable files (`.exe` and `.dmg`). The Windows installer is published inside `out/updates/169-Password-Manager-Setup.zip`.
- `desktop/updater.cjs` downloads that zip, checks its SHA-256 and unpacks it with the Windows built-in `tar.exe`.

## 5. Desktop (Electron)

| What | Where |
| --- | --- |
| App id, NSIS, appx identity | `desktop/electron-builder.yml`. Replace `YourPublisher`, the `CN=0000…` publisher and the store ids with your Partner Center values. |
| Update feed | `desktop/updater.cjs`. It reads `https://<your host>/updates/latest.json`. |
| Mac updates from GitHub Releases | `desktop/mac-release.json` → `latest.json` → `macArm64Zip`. Use a tag URL, never `/latest/`. Replace `YOURTEAMID` in the codesign check with your Apple Team ID. |
| Icons | `desktop/build/`, produced by `scripts/render-icons.cjs`. Do not use `npm run icons`; it only makes placeholders. |

```bash
npm run desktop:build:win-exe     # NSIS + portable
npm run desktop:build:win-store   # .appx; set ELECTRON_BUILDER_CACHE to a short temp folder on Windows
npm run desktop:build:mac-dmg     # sign + notarise with your Apple Developer account
```

## 6. Browser extensions

1. Edit only `extensions/chromium/`. Then run `npm run extensions:sync`. It also regenerates `siteMatch.js` from `src/client/siteMatch.ts`; never edit that file by hand.
2. Store ids are in `desktop/extensions.cjs`:
   - `CHROME_STORE_ID` and `EDGE_STORE_ID` are the placeholders `aaaa…` and `bbbb…`.
   - `CHROME_STORE_LIVE` decides whether Chrome, Opera, Brave and Vivaldi install from the store page.
3. Firefox:
   - Set your own `browser_specific_settings.gecko.id` in `extensions/firefox/manifest.json`. It is `password-manager@example.com` here.
   - Sign the extension through AMO (unlisted).
   - Put the signed `.xpi` in `public/downloads/`.
   - List the version and its `sha256` in `public/updates/firefox-updates.json`.
4. Remove the `key` field from the Chromium manifest before you upload to a store.
5. `node scripts/pack-extensions.mjs` builds the zips. It needs Python 3.

## 7. Phones (Capacitor)

1. Change the bundle and package id (`com.onaltiyadokuz.passwordmanager`) to your own in:
   - `capacitor.config.ts`
   - `android/app/build.gradle`
   - the Java package folder
   - `ios/App/App.xcodeproj`
   - the entitlements files
2. Add your own native Google sign-in client ids in `src/native/googleSignIn.ts`. They are `YOUR_OAUTH_CLIENT_ID` here. Also add `google-services.json` and `GoogleService-Info.plist`, which are not in this repo.
3. Signing material stays outside the tree. `android/app/build.gradle` reads a properties file whose path is in the `PM169_ANDROID_SIGNING` environment variable. It holds `storeFile`, `storePassword`, `keyAlias` and `keyPassword`.
4. Build:

```bash
npm run build:mobile && npm run cap:android   # or cap:ios
```

## 8. Optional: team app bridge (`src/ekip/`)

The original install also read a shared office vault from a separate team app ("Ekip Merkezi"). That app lives in its own Firebase project, and its config here is a placeholder (`your-team-firebase-project`).

If you do not have such an app, leave the config as it is. The bridge stays inactive.
