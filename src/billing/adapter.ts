import { brand } from "@/brand";
import { api } from "@/client/api";

export type StoreChannel =
  | "ios-app-store"
  | "mac-app-store"
  | "google-play"
  | "microsoft-store"
  | "direct-license"
  | "preview";

export type Offering = {
  id: string;
  titleKey: "pay.monthly" | "pay.yearly";
  price: { tr: string; en: string };
  channel: StoreChannel;
};

export interface BillingProvider {
  id: StoreChannel;
  channels(): StoreChannel[];
  offerings(): Promise<Offering[]>;
  purchase(token: string, productId: string, channel?: StoreChannel): Promise<{ plan: string; mode: string }>;
  restore(token: string): Promise<{ plan: string; mode: string }>;
  redeemLicense?(token: string, licenseKey: string): Promise<{ plan: string; mode: string }>;
}

export const STORE_CHANNELS: { id: StoreChannel; tr: string; en: string }[] = [
  { id: "ios-app-store", tr: "Apple App Store (iOS)", en: "Apple App Store (iOS)" },
  { id: "mac-app-store", tr: "Mac App Store", en: "Mac App Store" },
  { id: "google-play", tr: "Google Play Store", en: "Google Play Store" },
  { id: "microsoft-store", tr: "Microsoft Store", en: "Microsoft Store" },
  { id: "direct-license", tr: "Doğrudan lisans (.exe / .dmg / Linux)", en: "Direct license (.exe / .dmg / Linux)" },
  { id: "preview", tr: "Önizleme / web", en: "Preview / web" },
];

function detectChannel(): StoreChannel {
  if (typeof window === "undefined") return "preview";
  const platform = window.pm169Desktop?.platform || "";
  if (platform === "darwin") return "mac-app-store";
  if (platform === "win32") return "microsoft-store";
  if (platform === "linux") return "direct-license";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "ios-app-store";
  if (/Android/.test(ua)) return "google-play";
  return "preview";
}

export const previewBilling: BillingProvider = {
  id: "preview",
  channels() {
    return STORE_CHANNELS.map((row) => row.id);
  },
  async offerings() {
    const channel = detectChannel();
    return [
      { id: brand.products.monthly, titleKey: "pay.monthly", price: brand.prices.monthly, channel },
      { id: brand.products.yearly, titleKey: "pay.yearly", price: brand.prices.yearly, channel },
    ];
  },
  purchase() {
    return Promise.reject(new Error("billing_disabled"));
  },
  restore() {
    return Promise.reject(new Error("billing_disabled"));
  },
  redeemLicense() {
    return Promise.reject(new Error("billing_disabled"));
  },
};

export function billingProvider(): BillingProvider {
  return previewBilling;
}

export function activeChannel() {
  return detectChannel();
}
