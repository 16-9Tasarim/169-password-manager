/**
 * v1.2.44: which saved logins belong to the page being filled on the phone (Sticky Password behaviour).
 * Same site = same registrable domain: accounts.google.com, mail.google.com and google.com are one site.
 * A few well-known sign-in families count as one site too (Google ↔ Gmail ↔ YouTube…).
 * Shared hosting platforms (github.io, web.app…) are treated like public suffixes: each customer is its own site.
 * App ids (androidapp://…) only ever match themselves.
 *
 * Reference implementation. The Android (`AutofillStore.java`) and iPhone (`AutofillStore.swift`) copies use the
 * same lists; `tests/v1244.test.ts` checks that all three stay in step.
 */
import { PUBLIC_SUFFIXES } from "./publicSuffixes";

export const APP_PREFIX = "androidapp://";

export const MULTI_SUFFIXES = [
  "com.tr", "net.tr", "org.tr", "gov.tr", "edu.tr", "k12.tr", "bel.tr", "gen.tr", "av.tr", "dr.tr", "biz.tr", "info.tr",
  "web.tr", "name.tr", "tel.tr", "pol.tr", "tsk.tr", "kep.tr", "bbs.tr",
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.jp", "co.kr", "com.br", "com.cn", "co.in",
  "co.nz", "co.za", "com.mx", "com.ar",
  "github.io", "web.app", "firebaseapp.com", "appspot.com", "blogspot.com", "herokuapp.com", "vercel.app", "netlify.app",
  "pages.dev", "workers.dev", "wordpress.com", "wixsite.com", "azurewebsites.net", "cloudfront.net", "s3.amazonaws.com",
  "myshopify.com", "glitch.me", "onrender.com", "fly.dev", "ngrok.io", "ngrok-free.app",
];

export const SITE_FAMILIES = [
  ["google.com", "gmail.com", "youtube.com", "google.com.tr"],
  ["microsoft.com", "live.com", "outlook.com", "hotmail.com", "office.com", "office365.com", "microsoftonline.com", "xbox.com", "skype.com", "msn.com", "bing.com"],
  ["apple.com", "icloud.com"],
  ["amazon.com", "amazon.com.tr", "amazon.de", "amazon.co.uk"],
  ["facebook.com", "messenger.com"],
];

export function cleanHost(host: string) {
  const low = String(host || "").trim().toLowerCase().replace(/\.$/, "");
  return low.startsWith("www.") ? low.slice(4) : low;
}

/** The registrable part of a host: accounts.google.com → google.com, giris.turkiye.gov.tr → turkiye.gov.tr. */
export function siteOf(host: string) {
  const clean = cleanHost(host);
  if (!clean || clean.startsWith(APP_PREFIX) || !clean.includes(".") || /^[\d.]+$/.test(clean) || clean.includes(":")) return clean;
  const labels = clean.split(".");
  return labels.slice(-Math.min(labels.length, suffixLength(labels) + 1)).join(".");
}

/** How many labels at the end belong to a registry or a shared host, by the official list plus our own rows. */
function suffixLength(labels: string[]) {
  for (let from = 0; from < labels.length - 1; from++) {
    const tail = labels.slice(from).join(".");
    if (PUBLIC_SUFFIXES.has(`!${tail}`)) return labels.length - from - 1;
    if (PUBLIC_SUFFIXES.has(tail) || MULTI_SUFFIXES.includes(tail) || PUBLIC_SUFFIXES.has(`*.${labels.slice(from + 1).join(".")}`)) return labels.length - from;
  }
  return 1;
}

/** com.tr, co.il, github.io: nobody's own site. */
function isSuffix(site: string) {
  const labels = site.split(".");
  return suffixLength(labels) >= labels.length;
}

function family(site: string) {
  return SITE_FAMILIES.findIndex((row) => row.includes(site));
}

/** True when a login saved for `saved` may be offered on `page` without asking. */
export function sameSite(page: string, saved: string) {
  const a = cleanHost(page);
  const b = cleanHost(saved);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.startsWith(APP_PREFIX) || b.startsWith(APP_PREFIX)) return false;
  const siteA = siteOf(a);
  const siteB = siteOf(b);
  if (!siteA.includes(".") || !siteB.includes(".") || isSuffix(siteA) || isSuffix(siteB)) return false;
  if (siteA === siteB) return true;
  const fam = family(siteA);
  return fam >= 0 && fam === family(siteB);
}
