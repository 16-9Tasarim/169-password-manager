import { generatePassword } from "@/client/passwords";
import { emptyEntry, emptyLogin, nowIso, type EntryData } from "@/client/types";
import { randomBase32 } from "@/client/crypto";

function pass(length = 20) {
  return generatePassword({ length, upper: true, lower: true, digits: true, symbols: true, symbolSet: "~!@#$%^&*", excludeSimilar: true, passphrase: false, words: 5 }).password;
}

function web(name: string, url: string, extra?: Partial<EntryData>): EntryData {
  const data = emptyEntry("web");
  data.name = name;
  data.url = url;
  data.logins[0].user = extra?.logins?.[0]?.user || "ornek";
  data.logins[0].pass = extra?.logins?.[0]?.pass || pass();
  data.logins[0].totp = extra?.logins?.[0]?.totp || "";
  return { ...data, ...extra, logins: extra?.logins || data.logins, name, url };
}

export function sampleVault(which: "personal" | "work"): EntryData[] {
  const reused = pass(18);
  const old = new Date(Date.now() - 200 * 86400000).toISOString();
  const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (which === "personal") {
    const mail = web("Posta", "https://posta.example", { favorite: true, quickAccess: true });
    mail.logins[0].user = "kisisel";
    mail.logins[0].totp = randomBase32();
    const second = emptyLogin();
    second.description = "Yedek giriş";
    second.user = "kisisel.yedek";
    second.pass = pass();
    mail.logins.push(second);
    const weak = web("Kısa şifre", "https://notlar.example");
    weak.logins[0].pass = generatePassword({ length: 6, upper: false, lower: true, digits: true, symbols: false, symbolSet: "", excludeSimilar: true, passphrase: false, words: 4 }).password;
    const reuseA = web("Alışveriş", "https://magaza.example");
    reuseA.logins[0].pass = reused;
    const aged = web("Banka", "https://banka.example");
    aged.logins[0].passwordChangedAt = old;
    aged.logins[0].neverExpires = false;
    aged.logins[0].expiresOn = yesterday;
    const stream = web("Yayın", "https://yayin.example");
    stream.fields.membership = soon;
    const safe = web("Güvenli liste", "https://guvenli.example");
    safe.safe = true;
    const identity = emptyEntry("identity");
    identity.name = "Ev kimliği";
    identity.fields = {
      firstName: "Ada", lastName: "Yılmaz", email: "ada@example.com", phoneMobile: "5550001122",
      address1: "Bağdat Caddesi 10", city: "İstanbul", state: "Kadıköy", zip: "34710", country: "Türkiye",
      company: "Örnek Şirket", jobTitle: "Tasarımcı",
      firstNameEn: "Ada", lastNameEn: "Yilmaz", address1En: "Bagdat Caddesi 10", cityEn: "Istanbul",
      stateEn: "Kadikoy", countryEn: "Turkey", companyEn: "Ornek Sirket", jobTitleEn: "Designer",
    };
    const card = emptyEntry("card");
    card.name = "Günlük kart";
    card.fields = { cardType: "Visa", cardNumber: "4111111111111111", cardHolder: "ADA YILMAZ", issuingBank: "Örnek Banka", validFrom: "2024-01", cardExpiry: "2028-12", cvv: "123", cardPin: "0000" };
    const bank = emptyEntry("bank");
    bank.name = "Maaş hesabı";
    bank.fields = { bankName: "Örnek Banka", accountNo: "123456", accountType: "Vadesiz", iban: "TR000000000000000000000000", holder: "Ada Yılmaz", swift: "ORNEKTR" };
    const memo = emptyEntry("memo");
    memo.name = "Pasaport";
    memo.template = "passport";
    memo.fields = { fullName: "Ada Yılmaz", passportNo: "U00000000", nationality: "TR", expiry: "2030-01-01" };
    const wifi = emptyEntry("memo");
    wifi.name = "Ev Wi-Fi";
    wifi.template = "wifi";
    wifi.fields = { ssid: "Ev-Ag", password: pass(16), security: "WPA2" };
    const mark = emptyEntry("bookmark");
    mark.name = "Haberler";
    mark.url = "https://haber.example";
    const key = emptyEntry("passkey");
    key.name = "Passkey posta";
    key.passkey = { credentialId: "ornek-cred", rpId: "posta.example", userHandle: "kisisel", createdAt: nowIso() };
    key.logins[0].totp = randomBase32();
    return [mail, weak, reuseA, aged, stream, safe, identity, card, bank, memo, wifi, mark, key];
  }
  const git = web("Kod deposu", "https://git.example", { favorite: true });
  git.logins[0].user = "is";
  git.logins[0].totp = randomBase32();
  const reuseB = web("Bulut", "https://bulut.example");
  reuseB.logins[0].pass = reused;
  const slackWeb = web("Sohbet", "https://sohbet.example");
  const slack = emptyEntry("app");
  slack.name = "Sohbet masaüstü";
  slack.logins[0].user = "is";
  slack.logins[0].pass = slackWeb.logins[0].pass;
  slack.appBindings = { winExe: "slack.exe", winTitle: "Slack", macBundle: "com.tinyspeck.slackmacgap", linuxBin: "slack", androidPackage: "com.Slack", iosBundle: "com.tinyspeck.chatlyio", windowId: "" };
  slack.tieApp = "app";
  slack.linkedWebId = null;
  const rdp = emptyEntry("app");
  rdp.name = "Uzak masaüstü";
  rdp.logins[0].user = "is-admin";
  rdp.logins[0].pass = pass();
  rdp.appBindings.winExe = "mstsc.exe";
  rdp.appBindings.winTitle = "Remote Desktop";
  rdp.tieApp = "app-title";
  const vm = emptyEntry("app");
  vm.name = "Sanal makine";
  vm.logins[0].user = "lab";
  vm.logins[0].pass = pass();
  vm.appBindings.winExe = "vmware.exe";
  vm.tieApp = "app";
  const license = emptyEntry("memo");
  license.name = "Yazılım lisansı";
  license.template = "license";
  license.fields = { product: "Tasarım aracı", licenseKey: pass(24), seats: "5", expires: soon };
  const card = emptyEntry("card");
  card.name = "Şirket kartı";
  card.fields = { cardType: "Mastercard", cardNumber: "5555555555554444", cardHolder: "IS BIRIMI", cardExpiry: "2027-08", cvv: "321" };
  const mark = emptyEntry("bookmark");
  mark.name = "İç ağ";
  mark.url = "https://intranet.example";
  return [git, reuseB, slackWeb, slack, rdp, vm, license, card, mark];
}
