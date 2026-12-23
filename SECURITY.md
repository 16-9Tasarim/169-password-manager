# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use GitHub's **"Report a vulnerability"** button instead. You will find it on this repository's **Security** tab, which opens a private advisory.

Include the steps to reproduce, which platform is affected (web, desktop, extension or phone) and what an attacker could gain. We aim to reply within 7 days.

## Scope

These are in scope:

- The crypto code: `src/client/cryptoV2.ts`, `secretKey.ts`, `emergencyKit.ts` and `offlineBackup.ts`.
- `firestore.rules`.
- The desktop bridge and native host: `desktop/autofill/*`, `desktop/bridgeCrypto.cjs` and `desktop/native-host.*`.
- The updater: `desktop/updater.cjs`.
- The extensions: `extensions/chromium/*`.
- Autofill matching: `src/client/match.ts` and `src/client/siteMatch.ts`.

## Design notes for reviewers

- The server only ever stores ciphertext and wrapped keys. The master password and the Secret Key never leave the device. See "Known trade-offs" in the README for the e-mail reset copy, which is the main exception.
- The Firebase web config is public by design. Access control is in `firestore.rules`, and anything the rules do not allow is denied.
- If you run your own instance, replace `PINNED_ADMIN_FINGERPRINT` in `src/client/emergencyKit.ts` (see `docs/SETUP.md`).
