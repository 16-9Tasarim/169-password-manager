// v1.2.11 — on-device category suggestions from a record's address / name (nothing leaves the device).
// Used by the bulk «Otomatik kategorile» tool and by the editor while a new record is typed.
import type { EntryData } from "@/client/types";

export type AutoRule = { category: string; domains: string[]; words: string[] };

/** Category names are Turkish (the owner's language); they are created on first use if missing. */
export const AUTO_RULES: AutoRule[] = [
  {
    category: "Sosyal Medya",
    domains: ["instagram.com", "facebook.com", "fb.com", "x.com", "twitter.com", "tiktok.com", "linkedin.com", "pinterest.", "snapchat.com", "reddit.com", "threads.net", "youtube.com", "twitch.tv", "discord.com", "telegram.org", "whatsapp.com", "behance.net", "dribbble.com", "vimeo.com", "tumblr.com", "bsky.app", "medium.com", "messenger.com", "quora.com", "mastodon.social", "vk.com", "signal.org", "line.me", "eksisozluk.com", "kick.com", "clubhouse.com", "bereal.com"],
    words: ["instagram", "facebook", "twitter", "tiktok", "linkedin", "youtube", "pinterest", "discord", "telegram", "whatsapp", "behance", "dribbble"],
  },
  {
    category: "Banka / Finans",
    domains: ["garantibbva.com.tr", "isbank.com.tr", "akbank.com", "yapikredi.com.tr", "ziraatbank.com.tr", "halkbank.com.tr", "vakifbank.com.tr", "qnb.com.tr", "denizbank.com", "enpara.com", "teb.com.tr", "ing.com.tr", "kuveytturk.com.tr", "albaraka.com.tr", "fibabanka.com.tr", "papara.com", "paypal.com", "wise.com", "revolut.com", "payoneer.com", "stripe.com", "iyzico.com", "binance.com", "btcturk.com", "paribu.com", "midas.app", "ininal.com", "param.com.tr", "colendi.com", "bonus.com.tr", "maximum.com.tr", "worldcard.com.tr", "axess.com.tr", "paraf.com.tr", "bankkart.com.tr", "cardfinans.com.tr", "odeabank.com.tr", "sekerbank.com.tr", "anadolubank.com.tr", "burgan.com.tr", "hsbc.com.tr", "alternatifbank.com.tr", "turkiyefinans.com.tr", "vakifkatilim.com.tr", "emlakkatilim.com.tr", "ziraatkatilim.com.tr", "tosla.com", "papel.com.tr", "hayhay.com", "ozan.com", "sipay.com.tr", "moka.com", "masterpass.com.tr", "coinbase.com", "kraken.com", "okx.com", "bybit.com", "icrypex.com", "bitlo.com", "isyatirim.com.tr", "garantibbvayatirim.com.tr", "yapikrediyatirim.com.tr", "gedik.com", "tefas.gov.tr", "allianz.com.tr", "axasigorta.com.tr", "anadolusigorta.com.tr", "aksigorta.com.tr", "mapfre.com.tr", "sompo.com.tr", "turkiyesigorta.com.tr", "hdisigorta.com.tr", "neova.com.tr", "bes.", "egm.org.tr", "findeks.com", "kkb.com.tr"],
    words: ["banka", "bank", "kredi kart", "credit card", "papara", "paypal", "borsa", "yatırım", "fatura öde", "enpara", "ziraat", "garanti", "akbank", "yapı kredi", "iş bankası", "vakıf", "halkbank", "bankacılık", "internet şube", "kredi", "sigorta", "kasko", "kripto", "coin", "hisse", "fon", "emeklilik"],
  },
  {
    category: "Resmî İşler",
    domains: ["turkiye.gov.tr", "gib.gov.tr", "sgk.gov.tr", "mhrs.gov.tr", "ivd.gib.gov.tr", "hazir.gib.gov.tr", "uyap.gov.tr", "osym.gov.tr", "meb.gov.tr", "nvi.gov.tr", "eba.gov.tr", ".kep.tr", ".gov.tr", "tapu.gov.tr", ".bel.tr", ".edu.tr", ".k12.tr", ".tsk.tr", ".pol.tr", "ptt.gov.tr", "e-okul.meb.gov.tr", "turmob.org.tr", "tbb.org.tr", "ito.org.tr", "tobb.org.tr", "kosgeb.gov.tr", "iskur.gov.tr", "e-imza.", "kamusm.bilgem.tubitak.gov.tr"],
    words: ["e-devlet", "edevlet", "vergi", "sgk", "mhrs", "e-fatura", "earşiv", "e-arşiv", "kep", "uyap", "nüfus", "tapu", "belediye", "noter", "e-okul", "üniversite", "okul", "öğrenci", "ptt", "iskur", "işkur", "e-imza", "mali müşavir", "muhasebe"],
  },
  {
    category: "Developer / Sunucu / Posta",
    domains: ["appstoreconnect.apple.com", "developer.apple.com", "testflight.apple.com", "developer.android.com", "play.google.com/console", "partner.microsoft.com", "partner.microsoftedge.com", "chrome.google.com/webstore/devconsole", "chromewebstore.google.com/devconsole", "addons.mozilla.org/developers", "search.google.com/search-console", "expo.dev", "github.com", "gitlab.com", "bitbucket.org", "firebase.google.com", "console.cloud.google.com", "cloud.google.com", "aws.amazon.com", "azure.", "vercel.com", "netlify.com", "cloudflare.com", "godaddy.com", "namecheap.com", "natro.com", "isimtescil.net", "turhost.com", "hostinger.", "digitalocean.com", "heroku.com", "cpanel", "plesk", "webmail", "mail.", "smtp", "imap", "outlook.com", "office.com", "microsoft.com", "live.com", "gmail.com", "mail.google.com", "yandex.com", "zoho.com", "proton.me", "npmjs.com", "docker.com", "supabase.com", "railway.app", "render.com", "wordpress.com", "wp-admin", "phpmyadmin", "ftp.", "hetzner.com", "ovh.", "linode.com", "vultr.com", "contabo.com", "ionos.", "hostgator.", "bluehost.com", "siteground.", "radore.com", "guzel.net.tr", "veridyen.com", "sunucun.com.tr", "icloud.com", "yahoo.com", "mail.ru", "gmx.", "tutanota.com", "atlassian.net", "atlassian.com", "jetbrains.com", "visualstudio.com", "dev.azure.com", "stackoverflow.com", "sentry.io", "mongodb.com", "postman.com", "unity.com", "unrealengine.com", "itch.io/dashboard", "admin.google.com", "workspace.google.com", "domains.google", "analytics.google.com", "tagmanager.google.com", "ads.google.com", "business.google.com", "console.firebase.google.com", "firebase.studio", "app.netlify.com", "dash.cloudflare.com", "shopify.com/admin", "admin.shopify.com", "ngrok.com", "fly.io", "pythonanywhere.com", "codepen.io", "codesandbox.io", "jsfiddle.net", "bitwarden.com", "1password.com", "lastpass.com", "stickypassword.com"],
    words: ["sunucu", "server", "hosting", "domain", "alan adı", "ftp", "ssh", "cpanel", "plesk", "webmail", "e-posta", "eposta", "mail", "smtp", "imap", "github", "firebase", "wordpress", "admin panel", "veritabanı", "database", "api key", "vps", "developer", "geliştirici", "console", "konsol", "deploy", "git"],
  },
  {
    category: "AI Kod / Görsel İçerikler",
    domains: ["openai.com", "chatgpt.com", "anthropic.com", "claude.ai", "midjourney.com", "gemini.google.com", "x.ai", "grok.com", "perplexity.ai", "runwayml.com", "leonardo.ai", "huggingface.co", "elevenlabs.io", "higgsfield.ai", "klingai.com", "suno.com", "udio.com", "ideogram.ai", "krea.ai", "pika.art", "lumalabs.ai", "cursor.com", "replit.com", "adobe.com", "canva.com", "figma.com", "freepik.com", "envato.com", "shutterstock.com", "unsplash.com", "pexels.com", "artstation.com", "maxon.net", "topazlabs.com", "capcut.com", "deepseek.com", "mistral.ai", "poe.com", "character.ai", "copilot.microsoft.com", "copilot.github.com", "notebooklm.google.com", "aistudio.google.com", "labs.google", "stability.ai", "dreamstudio.ai", "civitai.com", "tensor.art", "heygen.com", "synthesia.io", "descript.com", "luma.ai", "hailuoai.video", "minimax.io", "pixverse.ai", "seaart.ai", "remove.bg", "photopea.com", "picsart.com", "vectorizer.ai", "magnific.ai", "bolt.new", "lovable.dev", "v0.dev", "windsurf.com", "codeium.com", "tabnine.com", "blender.org", "autodesk.com", "spline.design", "sketchfab.com", "turbosquid.com", "cgtrader.com", "mixamo.com", "dafont.com", "fonts.google.com", "iconscout.com", "flaticon.com", "vecteezy.com", "istockphoto.com", "gettyimages.", "adobestock.com", "stock.adobe.com", "motionarray.com", "artlist.io", "epidemicsound.com"],
    words: ["chatgpt", "openai", "claude", "midjourney", "gemini", "grok", "runway", "leonardo", "elevenlabs", "adobe", "photoshop", "canva", "figma", "freepik", "envato", "shutterstock", "cinema 4d", "capcut", "yapay zeka", " ai ", "görsel", "video edit", "render", "3d", "font", "stok fotoğraf"],
  },
  {
    category: "Alışveriş",
    domains: ["trendyol.com", "hepsiburada.com", "amazon.", "n11.com", "ciceksepeti.com", "getir.com", "yemeksepeti.com", "migros.com.tr", "a101.com.tr", "teknosa.com", "mediamarkt.com.tr", "vatanbilgisayar.com", "itopya.com", "aliexpress.com", "temu.com", "ebay.com", "etsy.com", "sahibinden.com", "letgo.com", "dolap.com", "gittigidiyor.com", "boyner.com.tr", "lcwaikiki.com", "koton.com", "decathlon.com.tr", "ikea.com", "store.apple.com", "apple.com/shop", "apple.com/tr/shop", "shop", "pazarama.com", "modanisa.com", "defacto.com.tr", "mavi.com", "zara.com", "hm.com", "bershka.com", "pullandbear.com", "flo.com.tr", "trendyolgo.com", "macrocenter.com.tr", "carrefoursa.com", "sokmarket.com.tr", "bim.com.tr", "watsons.com.tr", "gratis.com", "rossmann.com.tr", "sephora.com.tr", "kitapyurdu.com", "dr.com.tr", "idefix.com", "englishhome.com", "madamecoco.com", "karaca.com", "arcelik.com.tr", "beko.com.tr", "vestel.com.tr", "akakce.com", "cimri.com", "epey.com", "istegelsin.com", "banabi.com", "mopas.com.tr", "hepsiexpress.com", "nike.com", "adidas.com", "puma.com", "samsung.com/tr/shop", "xiaomi.com", "mi.com", "casper.com.tr", "monsternotebook.com.tr", "incehesap.com", "pttavm.com", "morhipo.com", "trendyolmilla", "kigili.com", "derimod.com.tr", "network.com.tr", "beymen.com", "vakko.com", "mango.com", "uniqlo.com", "shein.com", "alibaba.com", "wish.com", "bestbuy.com", "walmart.com", "target.com", "zalando.", "asos.com"],
    words: ["trendyol", "hepsiburada", "amazon", "n11", "alışveriş", "sipariş", "market", "mağaza", "sahibinden", "yemeksepeti", "getir", "sepet", "kargo", "indirim", "kupon", "e-ticaret"],
  },
  {
    category: "Eğlence / Abonelik",
    domains: ["netflix.com", "spotify.com", "disneyplus.com", "primevideo.com", "exxen.com", "blutv.com", "gain.tv", "tabii.com", "mubi.com", "apple.com/tv", "music.apple.com", "deezer.com", "fizy.com", "steampowered.com", "store.steampowered.com", "epicgames.com", "playstation.com", "xbox.com", "ea.com", "battle.net", "gog.com", "ubisoft.com", "nintendo.com", "twitch.tv", "audible.", "storytel.com", "tv.apple.com", "hbomax.com", "max.com", "beinconnect.com.tr", "puhutv.com", "todtv.com.tr", "crunchyroll.com", "youtube.com/premium", "music.youtube.com", "soundcloud.com", "tidal.com", "roblox.com", "riotgames.com", "leagueoflegends.com", "minecraft.net", "rockstargames.com", "pubg.com", "garena.com", "itch.io", "humblebundle.com", "eneba.com", "g2a.com", "kinguin.net", "instant-gaming.com", "letterboxd.com", "imdb.com", "biletix.com", "passo.com.tr", "mobilet.com", "bubilet.com.tr", "kitapsepeti.com", "blinkist.com", "duolingo.com", "udemy.com", "coursera.org", "masterclass.com", "skillshare.com"],
    words: ["netflix", "spotify", "disney", "exxen", "blutv", "steam", "playstation", "xbox", "epic games", "battle.net", "oyun", "game", "abonelik", "dizi", "film", "müzik", "konser", "sinema", "kurs", "eğitim"],
  },
  {
    category: "Seyahat / Ulaşım",
    domains: ["thy.com", "turkishairlines.com", "pegasus.com", "flypgs.com", "ajet.com", "sunexpress.com", "booking.com", "airbnb.", "expedia.", "skyscanner.", "obilet.com", "enuygun.com", "tcddtasimacilik.gov.tr", "biletall.com", "uber.com", "bitaksi.com", "hertz.", "avis.", "trivago.", "tatilbudur.com", "etstur.com", "jollytur.com", "turna.com", "ucuzabilet.com", "marti.tech", "bolt.eu", "otelz.com", "hotels.com", "agoda.com", "trip.com", "kiwi.com", "flixbus.", "kamilkoc.com.tr", "metroturizm.com.tr", "pamukkale.com.tr", "garenta.com.tr", "yolcu360.com", "rentalcars.com", "enterprise.com", "sixt.", "europcar.", "istanbulkart.istanbul", "hgs.", "anadolujet.com", "lufthansa.com", "emirates.com", "qatarairways.com", "ryanair.com", "wizzair.com", "easyjet.com", "tripadvisor.", "google.com/travel", "flightradar24.com", "isbak.istanbul", "ispark.istanbul"],
    words: ["uçak", "otel", "hotel", "bilet", "seyahat", "tatil", "havayolu", "miles", "thy", "pegasus", "booking", "airbnb", "araç kiralama", "taksi", "otobüs", "rent a car", "otopark", "vize", "pasaport"],
  },
  {
    category: "Operatör / Fatura",
    domains: ["turkcell.com.tr", "vodafone.com.tr", "turktelekom.com.tr", "superonline.net", "turknet.com.tr", "millenicom.com.tr", "dsmart.com.tr", "digiturk.com.tr", "tivibu.com.tr", "enerjisa.com.tr", "igdas.com.tr", "iski.istanbul", "aski.gov.tr", "izsu.gov.tr", "kablonet.com.tr", "turksat.com.tr", "ckbogazici.com.tr", "ayedas.com.tr", "bedas.com.tr", "toroslar.com.tr", "uedas.com.tr", "gdzelektrik.com.tr", "ck-enerji.com", "aksaelektrik.com.tr", "baskentgaz.com.tr", "enerya.com.tr", "esgaz.com.tr", "izmirgaz.com.tr", "aksagaz.com.tr", "turkcellsuperonline", "pttcell.com.tr", "bimcell.com.tr", "teknosacell", "netgsm.com.tr", "dijitalfatura", "faturaode"],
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
/** v1.2.69: adult sites get a category too, with a discreet name; they still never mix into the other ones. */
export const ADULT_CATEGORY = "Özel";
const adultText = (text: string) => { const t = text.replace(/seksen/g, " "); return ADULT.some((a) => t.includes(a)); };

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

type CatData = Pick<EntryData, "name" | "url" | "logins" | "note"> & { fields?: Record<string, string> };

/** v1.2.53: records that fit no rule go here, so nothing is left uncategorized by the automatic tool. */
export const MISC_CATEGORY = "Çeşitli";
/** The categories the automatic tool hands out (a record in one of these may be moved by «Yanlış kategorileri düzelt»). */
export const AUTO_CATEGORY_NAMES = new Set([...AUTO_RULES.map((r) => r.category), MISC_CATEGORY]);

function textOf(data: CatData, hosts: string[]) {
  return ` ${[decodeEntities(data.name || ""), ...hosts, data.fields?.importedFolder || ""].join(" ").toLocaleLowerCase("tr")} `;
}

export function isAdultRecord(data: CatData) {
  const hosts = urlsOf(data).map((u) => hostOf(u.toLowerCase()));
  const text = textOf(data, hosts);
  return adultText(text);
}

/** v1.2.53: the MOST SPECIFIC address wins over all rules («appstoreconnect.apple.com» beats «apple.com», «copilot.microsoft.com»
 *  beats «microsoft.com»); before, the first rule in the list won. Words are used only when no address matches. */
export function matchCategory(data: CatData): { category: string; by: "domain" | "word" } | null {
  const urls = urlsOf(data).map((u) => u.toLowerCase());
  const hosts = urls.map(hostOf);
  let best = "";
  let bestLen = 0;
  for (const rule of AUTO_RULES) {
    for (const d of rule.domains) {
      const len = d.replace(/^\.|\.$/g, "").length;
      if (len > bestLen && domainHit(d, hosts, urls)) { best = rule.category; bestLen = len; }
    }
  }
  if (best) return { category: best, by: "domain" };
  const text = textOf(data, hosts);
  // v1.2.12: a word in an adult page title never puts it into an ordinary category (see fallbackCategory).
  if (adultText(text)) return null;
  const tokens = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const rule of AUTO_RULES) {
    if (rule.words.some((w) => wordHit(w.toLocaleLowerCase("tr"), text, tokens))) return { category: rule.category, by: "word" };
  }
  return null;
}

export function suggestCategory(data: CatData): string | null {
  return matchCategory(data)?.category ?? null;
}

/** Where a record goes when no rule matches: adult sites into their own discreet category, the rest into «Çeşitli». */
export function fallbackCategory(data: CatData): string {
  return isAdultRecord(data) ? ADULT_CATEGORY : MISC_CATEGORY;
}

/** Group suggestions for the bulk tool: category → record ids. Only uncategorized records are considered.
 *  v1.2.53: what fits no rule goes to «Çeşitli»; v1.2.69: adult sites to «Özel». */
export function groupSuggestions<T extends { id: string; data: CatData }>(rows: T[], misc = true) {
  const groups = new Map<string, T[]>();
  const unknown: T[] = [];
  for (const row of rows) {
    if (row.data.fields?.catBy === "user") continue; // the owner left it uncategorized on purpose
    const cat = suggestCategory(row.data) || (misc ? fallbackCategory(row.data) : null);
    if (!cat) { unknown.push(row); continue; }
    const list = groups.get(cat) || [];
    list.push(row);
    groups.set(cat, list);
  }
  const sorted = [...groups.entries()].sort((a, b) => (a[0] === MISC_CATEGORY ? 1 : b[0] === MISC_CATEGORY ? -1 : b[1].length - a[1].length));
  return { groups: sorted, unknown };
}

/** v1.2.53 «Yanlış kategorileri düzelt»: records in an automatic category whose address clearly belongs to another one.
 *  Never touches a record whose category the owner chose (fields.catBy = "user") or one in the owner's own categories.
 *  A record in «Çeşitli» may also move on a word match, because «Çeşitli» only means «nothing matched». */
export function planCategoryFixes<T extends { id: string; data: CatData }>(rows: T[], currentName: (row: T) => string) {
  const groups = new Map<string, { row: T; from: string }[]>();
  for (const row of rows) {
    if (row.data.fields?.catBy === "user") continue;
    const from = currentName(row);
    if (!from || !AUTO_CATEGORY_NAMES.has(from)) continue;
    const m = matchCategory(row.data);
    if (!m || m.category === from) continue;
    if (m.by !== "domain" && from !== MISC_CATEGORY) continue;
    const list = groups.get(m.category) || [];
    list.push({ row, from });
    groups.set(m.category, list);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
}
