// v1.2.11 — on-device category suggestions from a record's address / name (nothing leaves the device).
// Used by the bulk «Otomatik kategorile» tool and by the editor while a new record is typed.
import type { EntryData } from "@/client/types";

export type AutoRule = { category: string; domains: string[]; words: string[] };

/** Category names are Turkish (the owner's language); they are created on first use if missing. */
export const AUTO_RULES: AutoRule[] = [
  {
    category: "Sosyal Medya",
    domains: ["instagram.com", "facebook.com", "fb.com", "x.com", "twitter.com", "tiktok.com", "linkedin.com", "pinterest.", "snapchat.com", "reddit.com", "threads.net", "youtube.com", "twitch.tv", "discord.com", "telegram.org", "whatsapp.com", "behance.net", "dribbble.com", "vimeo.com", "tumblr.com", "bsky.app", "medium.com"],
    words: ["instagram", "facebook", "twitter", "tiktok", "linkedin", "youtube", "pinterest", "discord", "telegram", "whatsapp", "behance", "dribbble"],
  },
  {
    category: "Banka / Finans",
    domains: ["garantibbva.com.tr", "isbank.com.tr", "akbank.com", "yapikredi.com.tr", "ziraatbank.com.tr", "halkbank.com.tr", "vakifbank.com.tr", "qnb.com.tr", "denizbank.com", "enpara.com", "teb.com.tr", "ing.com.tr", "kuveytturk.com.tr", "albaraka.com.tr", "fibabanka.com.tr", "papara.com", "paypal.com", "wise.com", "revolut.com", "payoneer.com", "stripe.com", "iyzico.com", "binance.com", "btcturk.com", "paribu.com", "midas.app", "ininal.com", "param.com.tr", "colendi.com", "bonus.com.tr", "maximum.com.tr", "worldcard.com.tr"],
    words: ["banka", "bank", "kredi kart", "credit card", "papara", "paypal", "borsa", "yatırım", "fatura öde", "enpara", "ziraat", "garanti", "akbank", "yapı kredi", "iş bankası", "vakıf", "halkbank"],
  },
  {
    category: "Resmî İşler",
    domains: ["turkiye.gov.tr", "gib.gov.tr", "sgk.gov.tr", "mhrs.gov.tr", "ivd.gib.gov.tr", "hazir.gib.gov.tr", "uyap.gov.tr", "osym.gov.tr", "meb.gov.tr", "nvi.gov.tr", "eba.gov.tr", ".kep.tr", ".gov.tr", "tapu.gov.tr"],
    words: ["e-devlet", "edevlet", "vergi", "sgk", "mhrs", "e-fatura", "earşiv", "e-arşiv", "kep", "uyap", "nüfus", "tapu", "belediye", "noter"],
  },
  {
    category: "Developer / Sunucu / Posta",
    domains: ["github.com", "gitlab.com", "bitbucket.org", "firebase.google.com", "console.cloud.google.com", "cloud.google.com", "aws.amazon.com", "azure.", "vercel.com", "netlify.com", "cloudflare.com", "godaddy.com", "namecheap.com", "natro.com", "isimtescil.net", "turhost.com", "hostinger.", "digitalocean.com", "heroku.com", "cpanel", "plesk", "webmail", "mail.", "smtp", "imap", "outlook.com", "office.com", "microsoft.com", "live.com", "gmail.com", "mail.google.com", "yandex.com", "zoho.com", "proton.me", "npmjs.com", "docker.com", "supabase.com", "railway.app", "render.com", "wordpress.com", "wp-admin", "phpmyadmin", "ftp."],
    words: ["sunucu", "server", "hosting", "domain", "alan adı", "ftp", "ssh", "cpanel", "plesk", "webmail", "e-posta", "eposta", "mail", "smtp", "imap", "github", "firebase", "wordpress", "admin panel", "veritabanı", "database", "api key", "vps"],
  },
  {
    category: "AI Kod / Görsel İçerikler",
    domains: ["openai.com", "chatgpt.com", "anthropic.com", "claude.ai", "midjourney.com", "gemini.google.com", "x.ai", "grok.com", "perplexity.ai", "runwayml.com", "leonardo.ai", "huggingface.co", "elevenlabs.io", "higgsfield.ai", "klingai.com", "suno.com", "udio.com", "ideogram.ai", "krea.ai", "pika.art", "lumalabs.ai", "cursor.com", "replit.com", "adobe.com", "canva.com", "figma.com", "freepik.com", "envato.com", "shutterstock.com", "unsplash.com", "pexels.com", "artstation.com", "maxon.net", "topazlabs.com", "capcut.com"],
    words: ["chatgpt", "openai", "claude", "midjourney", "gemini", "grok", "runway", "leonardo", "elevenlabs", "adobe", "photoshop", "canva", "figma", "freepik", "envato", "shutterstock", "cinema 4d", "capcut", "yapay zeka", " ai "],
  },
  {
    category: "Alışveriş",
    domains: ["trendyol.com", "hepsiburada.com", "amazon.", "n11.com", "ciceksepeti.com", "getir.com", "yemeksepeti.com", "migros.com.tr", "a101.com.tr", "teknosa.com", "mediamarkt.com.tr", "vatanbilgisayar.com", "itopya.com", "aliexpress.com", "temu.com", "ebay.com", "etsy.com", "sahibinden.com", "letgo.com", "dolap.com", "gittigidiyor.com", "boyner.com.tr", "lcwaikiki.com", "koton.com", "decathlon.com.tr", "ikea.com", "apple.com", "shop"],
    words: ["trendyol", "hepsiburada", "amazon", "n11", "alışveriş", "sipariş", "market", "mağaza", "sahibinden", "yemeksepeti", "getir"],
  },
  {
    category: "Eğlence / Abonelik",
    domains: ["netflix.com", "spotify.com", "disneyplus.com", "primevideo.com", "exxen.com", "blutv.com", "gain.tv", "tabii.com", "mubi.com", "apple.com/tv", "music.apple.com", "deezer.com", "fizy.com", "steampowered.com", "store.steampowered.com", "epicgames.com", "playstation.com", "xbox.com", "ea.com", "battle.net", "gog.com", "ubisoft.com", "nintendo.com", "twitch.tv", "audible.", "storytel.com"],
    words: ["netflix", "spotify", "disney", "exxen", "blutv", "steam", "playstation", "xbox", "epic games", "battle.net", "oyun", "game", "abonelik", "dizi", "film", "müzik"],
  },
  {
    category: "Seyahat / Ulaşım",
    domains: ["thy.com", "turkishairlines.com", "pegasus.com", "flypgs.com", "ajet.com", "sunexpress.com", "booking.com", "airbnb.", "expedia.", "skyscanner.", "obilet.com", "enuygun.com", "tcddtasimacilik.gov.tr", "biletall.com", "uber.com", "bitaksi.com", "hertz.", "avis.", "trivago.", "tatilbudur.com", "etstur.com", "jollytur.com"],
    words: ["uçak", "otel", "hotel", "bilet", "seyahat", "tatil", "havayolu", "miles", "thy", "pegasus", "booking", "airbnb", "araç kiralama"],
  },
  {
    category: "Operatör / Fatura",
    domains: ["turkcell.com.tr", "vodafone.com.tr", "turktelekom.com.tr", "superonline.net", "turknet.com.tr", "millenicom.com.tr", "dsmart.com.tr", "digiturk.com.tr", "tivibu.com.tr", "enerjisa.com.tr", "igdas.com.tr", "iski.istanbul", "aski.gov.tr", "izsu.gov.tr"],
    words: ["turkcell", "vodafone", "türk telekom", "superonline", "türknet", "internet", "modem", "fatura", "elektrik", "doğalgaz", "su faturası", "digiturk", "operatör", "hat"],
  },
  {
    category: "Wi-Fi / Cihaz",
    domains: ["192.168.", "10.0.", "router", "tplinkwifi.net", "asusrouter.com", "routerlogin.net"],
    words: ["wifi", "wi-fi", "modem", "router", "ip kamera", "güvenlik kamerası", "nvr", "dvr", "synology", "yazıcı", "printer", "akıllı ev", "smartthings"],
  },
];

function hostOf(url: string) {
  const raw = (url || "").trim().toLowerCase();
  if (!raw) return "";
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return raw.replace(/^www\./, "");
  }
}

/** "a.com" = that site or a subdomain; ".gov.tr" = any host ending so; "amazon." / "mail." = host contains; no dot = host contains word; "/" = url contains. */
function domainHit(d: string, hosts: string[], urls: string[]) {
  if (d.includes("/")) return urls.some((u) => u.includes(d));
  if (d.startsWith(".")) return hosts.some((h) => h.endsWith(d));
  if (d.endsWith(".") || !d.includes(".")) return hosts.some((h) => h.includes(d));
  return hosts.some((h) => h === d || h.endsWith(`.${d}`));
}

function urlsOf(data: Pick<EntryData, "url" | "logins">) {
  const list = [data.url || ""];
  for (const login of data.logins || []) for (const u of (login as { urls?: string[] }).urls || []) list.push(u);
  return list.filter(Boolean);
}

/** Suggest one category for a record, or null. Domains win over words; first matching rule wins. */
const ADULT = ["cam4", "chaturbate", "stripchat", "bongacams", "myfreecams", "livejasmin", "camsoda", "onlyfans", "pornhub", "xvideos", "xhamster", "porn", "xxx", "sex ", "seks", "escort", "fansly"];

/** v1.2.12: whole words only (a short word inside another word no longer counts). Phrases ("akıllı ev") are matched as written;
 *  a word of 5+ letters may carry a short Turkish suffix ("bankası", "faturası"). */
function wordHit(w: string, text: string, tokens: string[]) {
  if (/[\s-]/.test(w)) return text.includes(` ${w}`) || text.includes(`${w} `);
  return tokens.some((t) => t === w || (w.length >= 5 && t.startsWith(w) && t.length - w.length <= 4));
}

/** "Cam4&apos;te" → "Cam4'te" (titles imported from browsers / Sticky keep HTML entities). */
export function decodeEntities(s: string) {
  return s.replace(/&(apos|quot|amp|lt|gt|nbsp|#39|#x27);/gi, (m, e: string) => ({ apos: "'", quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", "#39": "'", "#x27": "'" } as Record<string, string>)[e.toLowerCase()] ?? m);
}

export function suggestCategory(data: Pick<EntryData, "name" | "url" | "logins" | "note"> & { fields?: Record<string, string> }): string | null {
  const urls = urlsOf(data).map((u) => u.toLowerCase());
  const hosts = urls.map(hostOf);
  for (const rule of AUTO_RULES) {
    if (rule.domains.some((d) => domainHit(d, hosts, urls))) return rule.category;
  }
  const text = ` ${[decodeEntities(data.name || ""), ...hosts, data.fields?.importedFolder || ""].join(" ").toLocaleLowerCase("tr")} `;
  // v1.2.12: adult sites are never put into a category automatically.
  if (ADULT.some((a) => text.includes(a))) return null;
  const tokens = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const rule of AUTO_RULES) {
    if (rule.words.some((w) => wordHit(w.toLocaleLowerCase("tr"), text, tokens))) return rule.category;
  }
  return null;
}

/** Group suggestions for the bulk tool: category → record ids. Only uncategorized records are considered. */
export function groupSuggestions<T extends { id: string; data: Pick<EntryData, "name" | "url" | "logins" | "note"> & { fields?: Record<string, string> } }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  const unknown: T[] = [];
  for (const row of rows) {
    const cat = suggestCategory(row.data);
    if (!cat) { unknown.push(row); continue; }
    const list = groups.get(cat) || [];
    list.push(row);
    groups.set(cat, list);
  }
  return { groups: [...groups.entries()].sort((a, b) => b[1].length - a[1].length), unknown };
}
