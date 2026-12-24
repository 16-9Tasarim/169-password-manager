# 169 Password Manager

Zero-knowledge, multi-account password manager. Several email vaults can stay signed in on one screen. The master password never leaves the device.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:3000 and sign in with an invited (allow-listed) account. There is no demo mode in the app.

This is a private office install. Public self-signup is off. Allowed emails are managed by admins. Each person creates their own master password; vaults stay zero-knowledge. See `EKIP_MERKEZI_INTEGRATION.md` for the live Ekip Merkezi bridge.

See `STORE_RELEASE.md` for iOS, Google Play, Microsoft Store, Windows `.exe`, Mac App Store, macOS `.dmg`, Linux / NVIDIA DGX Spark, and browser extensions.
