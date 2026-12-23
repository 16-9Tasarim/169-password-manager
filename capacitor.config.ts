import type { CapacitorConfig } from "@capacitor/cli";

/**
 * 169 Password Manager — native shell.
 * Point the packaged app at the live cloud API with VITE_API_BASE_URL
 * (see mobile/main.tsx and src/client/config.ts).
 */
const config: CapacitorConfig = {
  appId: "com.onaltiyadokuz.passwordmanager",
  appName: "169 Password Manager",
  webDir: "mobile/www",
  server: {
    androidScheme: "https",
    hostname: "localhost",
    iosScheme: "https",
  },
  ios: {
    contentInset: "never",
    backgroundColor: "#121418",
  },
  android: {
    allowMixedContent: false,
    adjustMarginsForEdgeToEdge: "auto",
    backgroundColor: "#121418",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 700,
      launchAutoHide: true,
      backgroundColor: "#121418",
      androidSplashResourceName: "splash",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#121418",
      overlaysWebView: false,
    },
    Keyboard: {
      resize: "body",
      resizeOnFullScreen: true,
    },
  },
};

export default config;
