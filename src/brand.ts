export const brand = {
  name: "169 Password Manager",
  shortName: "169",
  appId: "com.onaltiyadokuz.passwordmanager",
  company: "169",
  products: {
    monthly: "com.onaltiyadokuz.passwordmanager.pro.monthly",
    yearly: "com.onaltiyadokuz.passwordmanager.pro.yearly",
  },
  prices: {
    monthly: { tr: "₺79 / ay", en: "$4.99 / month" },
    yearly: { tr: "₺699 / yıl", en: "$39.99 / year" },
  },
  colors: ["emerald", "cyan", "amber", "teal", "rose", "lime", "orange", "steel"] as const,
};

export type AvatarColor = (typeof brand.colors)[number];
