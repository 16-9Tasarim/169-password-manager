import { computeSnapshotDiff, decryptSnapshot, encryptSnapshot } from "../src/client/snapshots";
import { buildShareUrl, decryptSharePayload, encryptSharePayload, isShareExpired } from "../src/client/share";
import { appendPasswordHistory, passwordChangeUrl } from "../src/client/passwords";
import { documentExpiryStatus, vaultCalendarEvents } from "../src/client/calendar";
import { readFileSync } from "node:fs";
import { addedBesideExisting, appendVaultAccount, vaultSurface } from "../src/client/accountShell";
import { forgetAccount, lockedStartupScreen, readRememberedAccounts, rememberAccount } from "../src/client/rememberedAccounts";
import { sanitizeOpenItem, type OpenItem } from "../src/client/types";
import { translate } from "../src/i18n";
import { generatePassword, entropyOf, masterAllowed } from "../src/client/passwords";
import { urlMatches, appMatches, formIsRisky } from "../src/client/match";
import { parseImport } from "../src/client/importers";
import { emptyEntry } from "../src/client/types";
import { deriveKeys, generateRsa, exportPublic, sealItem, openItem, wrapPrivate, unwrapPrivate, randomB64 } from "../src/client/crypto";
import { chooseUnlockRoute, isProviderMismatchCode, isSessionMissingCode } from "../src/client/unlockPlan";

function assert(cond: unknown, message: string) {
  if (!cond) throw new Error(message);
}

async function main() {
  const gen = generatePassword({ length: 24, upper: true, lower: true, digits: true, symbols: true, symbolSet: "~!@#$%", excludeSimilar: true, passphrase: false, words: 5 });
  assert(gen.password.length === 24, "generator length");
  assert(entropyOf(gen.password) > 60, "entropy");
  assert(await masterAllowed("correct horse battery staple"), "master length");
  assert(await masterAllowed("123456"), "six digit pin accepted");
  assert(await masterAllowed("  abcdef  "), "trimmed six chars accepted");
  assert(!(await masterAllowed("12345")), "short master rejected");
  assert(!(await masterAllowed("   ")), "blank master rejected");

  const web = emptyEntry("web");
  web.url = "https://posta.example/login";
  web.tieWeb = "domain";
  assert(urlMatches(web, "https://posta.example/other"), "domain match");
  assert(!urlMatches(web, "https://other.example/login"), "domain mismatch");

  const app = emptyEntry("app");
  app.appBindings.linuxBin = "slack";
  app.tieApp = "app";
  assert(appMatches(app, { title: "Slack", process: "slack", bundleId: "slack", windowId: "1" }), "linux app match");

  const risk = formIsRisky("https://bank.example/login", "https://evil.example/steal", []);
  assert(risk.cross, "cross domain form");

  const imported = parseImport("chrome", "name,url,username,password\nMail,https://mail.example,ada,secret-pass");
  assert(imported.entries[0]?.logins[0]?.user === "ada", "chrome import");

  const stickyXml = `<?xml version="1.0"?><Root>
    <Group><Name>Work</Name>
      <Account><Name>Mail</Name><Link>https://mail.example</Link><Comment>office</Comment>
        <Login>ada</Login><Password>one</Password>
        <LoginItem><Login>ada2</Login><Password>two</Password><Description>alt</Description></LoginItem>
      </Account>
      <AppAccount><Name>Slack</Name><Login>ada</Login><Password>app-pass</Password><App>slack.exe</App></AppAccount>
    </Group>
    <Identity><Name>Ada</Name><FirstName>Ada</FirstName><LastName>Lovelace</LastName><Email>ada@example.com</Email></Identity>
    <CreditCard><Name>Visa</Name><CardNumber>4111111111111111</CardNumber><CardHolder>ADA</CardHolder><CVV>123</CVV></CreditCard>
    <SecureMemo><Name>Wifi</Name><Text>router-secret</Text></SecureMemo>
    <Bookmark><Name>Docs</Name><Link>https://docs.example</Link></Bookmark>
  </Root>`;
  const sticky = parseImport("sticky", stickyXml, "export.xml");
  assert(sticky.entries.some((item) => item.kind === "web" && item.logins.length >= 2), "sticky multi login");
  assert(sticky.entries.some((item) => item.kind === "app"), "sticky app");
  assert(sticky.entries.some((item) => item.kind === "identity" && item.fields.firstName === "Ada"), "sticky identity");
  assert(sticky.entries.some((item) => item.kind === "card" && item.fields.cardNumber === "4111111111111111"), "sticky card");
  assert(sticky.entries.some((item) => item.kind === "memo" && item.body === "router-secret"), "sticky memo");
  assert(sticky.entries.some((item) => item.kind === "bookmark"), "sticky bookmark");
  const stickyCsv = parseImport("sticky", "Account,Link,Login,Password,Comment,Group\nMail,https://mail.example,ada,secret,note,Work", "export.csv");
  assert(stickyCsv.entries[0]?.logins[0]?.pass === "secret", "sticky csv");
  const stickyTxt = parseImport("sticky", "Account: Mail\nLink: https://mail.example\nLogin: ada\nPassword: secret\nComment: note\n", "export.txt");
  assert(stickyTxt.entries[0]?.name === "Mail", "sticky txt");
  const stickyJson = parseImport("sticky", JSON.stringify([{ name: "Mail", url: "https://mail.example", logins: [{ login: "ada", password: "a" }, { login: "bob", password: "b" }] }]), "export.json");
  assert(stickyJson.entries[0]?.logins.length === 2, "sticky json logins");
  const stickyRelational = `<?xml version="1.0"?><Root>
    <Groups><Group ID="12" ParentID="-5" Name="Alisveris"/></Groups>
    <Logins><Login ID="736" Name="user@example.com" Password="secret" Description="ana"/></Logins>
    <Accounts>
      <Account Name="carrefoursa.com" ID="734" ParentID="-5" Link="https://www.carrefoursa.com/">
        <LoginLinks><Login ID="735" ParentID="734" SourceLoginID="736"/></LoginLinks>
        <WndExplorer Url="https://www.carrefoursa.com/"/>
      </Account>
    </Accounts>
  </Root>`;
  const relational = parseImport("sticky", stickyRelational, "default.xml");
  const carrefour = relational.entries.find((item) => item.url === "https://www.carrefoursa.com/");
  assert(carrefour?.name === "carrefoursa.com", "sticky relational name");
  assert(carrefour?.url === "https://www.carrefoursa.com/", "sticky relational url");
  assert(carrefour?.logins[0]?.user === "user@example.com", "sticky relational user");
  assert(carrefour?.logins[0]?.pass === "secret", "sticky relational pass");
  assert(carrefour?.name !== "Sticky Password", "sticky relational keeps real name");
  const stickyRich = `<?xml version="1.0"?><Root>
    <Groups>
      <Group ID="12" ParentID="-5" Name="Alisveris"/>
      <Group ID="13" ParentID="12" Name="Market"/>
    </Groups>
    <Logins>
      <Login ID="736" Name="user@example.com" Password="secret" Description="ana"/>
      <Login ID="800" Name="other" Password="pw2"/>
    </Logins>
    <Accounts>
      <Account Name="carrefoursa.com" ID="734" ParentID="13" Link="https://www.carrefoursa.com/" Comments="alisveris">
        <LoginLinks><Login ID="735" ParentID="734" SourceLoginID="736"/></LoginLinks>
        <WndExplorer Url="https://www.carrefoursa.com/"/>
      </Account>
      <Account Name="" ID="801" ParentID="12" Link="">
        <LoginLinks><Login ID="802" ParentID="801" SourceLoginID="800"/></LoginLinks>
        <WndExplorer Url="https://www.example-shop.com/login"/>
      </Account>
    </Accounts>
    <Memos><Memo ID="9" ParentID="-5" Name="Wifi" Text="router-secret"/></Memos>
    <Notes><Note ID="10" ParentID="-5" Name="Pin" Text="1234"/></Notes>
    <Bookmarks><Bookmark ID="11" ParentID="12" Name="Docs" Link="https://docs.example"/></Bookmarks>
    <Identities><Identity ID="14" Name="Ada" FirstName="Ada" LastName="Lovelace" Email="ada@example.com"/></Identities>
  </Root>`;
  const rich = parseImport("sticky", stickyRich, "default.xml");
  const nested = rich.entries.find((item) => item.name === "carrefoursa.com");
  assert(nested?.fields.importedFolder === "Alisveris / Market", "sticky relational folder");
  assert(nested?.note === "alisveris", "sticky relational comments");
  const explorerOnly = rich.entries.find((item) => item.url === "https://www.example-shop.com/login");
  assert(explorerOnly?.name === "example-shop.com", "sticky explorer fallback name");
  assert(explorerOnly?.logins[0]?.user === "other" && explorerOnly.logins[0].pass === "pw2", "sticky explorer fallback login");
  assert(rich.entries.every((item) => item.name !== "Sticky Password"), "sticky never names items Sticky Password");
  assert(rich.entries.some((item) => item.kind === "memo" && item.body === "router-secret"), "sticky memos");
  assert(rich.entries.some((item) => item.kind === "memo" && item.body === "1234"), "sticky notes");
  assert(rich.entries.some((item) => item.kind === "bookmark" && item.url === "https://docs.example"), "sticky relational bookmark");
  assert(rich.entries.some((item) => item.kind === "identity" && item.fields.email === "ada@example.com"), "sticky relational identity");

  const first = { accountId: "owner@example.com", email: "owner@example.com" };
  const second = { accountId: "office1@example.com", email: "office1@example.com" };
  const pendingCreate = { email: second.email, step: "create" as const, google: true };
  const pendingUnlock = { email: second.email, step: "unlock" as const, google: true };
  assert(vaultSurface(true, pendingCreate) === "overlay", "second google account shows create overlay");
  assert(vaultSurface(true, pendingUnlock) === "overlay", "second google account shows unlock overlay");
  assert(vaultSurface(false, pendingCreate) === "onboarding", "first google account still uses onboarding");
  const afterAdd = appendVaultAccount([first], second);
  assert(afterAdd.length === 2 && afterAdd[1]?.accountId === second.accountId, "second google account appended");
  assert(addedBesideExisting([first], second.email), "second account is added beside the first");
  assert(translate("tr", "auth.accountAdded", { email: second.email }) === "office1@example.com hesabı eklendi", "account added toast");
  const appSource = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert(appSource.includes('surface === "overlay" && <OnboardingScreen overlay />'), "vault shell renders pending google overlay");
  assert(appSource.includes("Kasayı Temizle") || readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8").includes("Kasayı Temizle (Tüm Kayıtları Sil)"), "clear vault button label");

  const salt = randomB64(16);
  const keys = await deriveKeys("correct horse battery staple", salt);
  assert(keys.auth !== keys.vault, "split key");
  const rsa = await generateRsa();
  const wrapped = await wrapPrivate(rsa.privateKey, keys.vault);
  const opened = await unwrapPrivate(wrapped, keys.vault);
  const mailKey = randomB64(32);
  const mailWrap = await wrapPrivate(rsa.privateKey, mailKey);
  const mailOpened = await unwrapPrivate(mailWrap, mailKey);
  const mailPub = await exportPublic(rsa.publicKey);
  assert(mailOpened && mailPub.length > 80, "email recovery wrap");
  const pub = await exportPublic(rsa.publicKey);
  const item = emptyEntry("web");
  item.name = "Mail";
  item.logins[0].user = "ada";
  item.logins[0].pass = "vault-secret";
  const sealed = await sealItem(item, [{ email: "ada@example.com", publicKey: pub }]);
  const plain = await openItem(sealed.iv, sealed.ct, sealed.wraps, "ada@example.com", opened);
  assert(plain.data.logins[0].pass === "vault-secret", "roundtrip");
  // Restart hydration: remembered accounts survive a restart and lead to the unlock screen, not welcome.
  const mem = new Map<string, string>();
  const store = {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => void mem.set(key, value),
    removeItem: (key: string) => void mem.delete(key),
  };
  assert(readRememberedAccounts(store).length === 0, "fresh device has no remembered accounts");
  assert(lockedStartupScreen(0, null) === "welcome", "no remembered account shows welcome");
  rememberAccount({ accountId: "personal@example.com", email: "personal@example.com", label: "Kişisel", color: "emerald", source: "local", count: 740 }, store);
  rememberAccount({ accountId: "office@example.com", email: "office@example.com", label: "Ofis", color: "teal", source: "local", count: 3 }, store);
  rememberAccount({ accountId: "ekip:office@example.com", email: "office@example.com", label: "Ekip", color: "teal", source: "ekip", count: 2 }, store);
  const afterRestart = readRememberedAccounts(store);
  assert(afterRestart.length === 3, "all remembered accounts survive restart");
  assert(afterRestart.map((row) => row.accountId).join(",") === "personal@example.com,office@example.com,ekip:office@example.com", "remembered order kept");
  assert(lockedStartupScreen(afterRestart.length, null) === "unlock", "remembered accounts open the master password screen");
  assert(lockedStartupScreen(afterRestart.length, { step: "create" }) === "onboarding", "pending onboarding still wins");
  rememberAccount({ accountId: "personal@example.com", email: "personal@example.com", label: "Yeni", color: "emerald", source: "local", count: 741 }, store);
  assert(readRememberedAccounts(store).length === 3 && readRememberedAccounts(store)[0].label === "Yeni", "remembering again updates instead of duplicating");
  forgetAccount("office@example.com", store);
  assert(readRememberedAccounts(store).length === 2, "removing one account keeps the others");
  forgetAccount("personal@example.com", store);
  forgetAccount("ekip:office@example.com", store);
  assert(readRememberedAccounts(store).length === 0 && lockedStartupScreen(0, null) === "welcome", "after sign out of all accounts welcome returns");
  store.setItem("pm169-remembered-accounts", "{broken");
  assert(readRememberedAccounts(store).length === 0, "corrupt remembered list is ignored");
  assert(!JSON.stringify([...mem.values()]).includes("password"), "remembered list holds no password");

  // Crash guard: incomplete items render safely.
  const broken = sanitizeOpenItem({ id: "x", data: { name: undefined, url: null, fields: undefined, logins: undefined } } as unknown as OpenItem);
  assert(broken.data.name === "" && broken.data.url === "", "missing name/url become empty strings");
  assert(Array.isArray(broken.data.logins) && Array.isArray(broken.acl) && Array.isArray(broken.via), "missing logins/acl/via become arrays");
  assert(typeof broken.data.fields === "object", "missing fields becomes object");
  const brokenTags = sanitizeOpenItem({ id: "y", data: { fields: { tags: 5 }, logins: [null] }, acl: null, via: null } as unknown as OpenItem);
  assert(brokenTags.data.fields.tags === "5" && brokenTags.data.logins.every((login) => login && typeof login.user === "string"), "non-string tags and null logins sanitized");

  // HIBP k-Anonymity: SHA-1, prefix/suffix split, suffix parsing (incl. padding rows)
  {
    const { sha1HexUpper, splitHash, parseRangeForSuffix, scanPasswords } = await import("../src/client/hibp");
    const hash = await sha1HexUpper("password");
    assert(hash === "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8", "sha1 of 'password' uppercase hex");
    const { prefix, suffix } = splitHash(hash);
    assert(prefix === "5BAA6" && suffix === "1E4C9B93F3F0682250B6CF8331B7EE68FD8" && suffix.length === 35, "prefix/suffix split");
    const body = "0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\n00D4F6E8FA6EECAD2A3AA415EEC418D38EC:0\r\n";
    assert(parseRangeForSuffix(body, suffix) === 9659365, "suffix found returns breach count");
    assert(parseRangeForSuffix(body, suffix.toLowerCase()) === 9659365, "suffix match is case-insensitive");
    assert(parseRangeForSuffix(body, "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF") === 0, "absent suffix is safe");
    assert(parseRangeForSuffix(body, "0D4F6E8FA6EECAD2A3AA415EEC418D38EC") === 0, "padding row (count 0) is safe");
    const calls: string[] = [];
    const fake = async (p: string) => {
      calls.push(p);
      if (p === "5BAA6") return body;
      return "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:0\r\n";
    };
    const scan = await scanPasswords(["password", "password", "x-unique-1", "x-unique-2", ""], { fetcher: fake, delayMs: 0 });
    assert(scan.counts.get("password") === 9659365, "scan reports breached count");
    assert(scan.counts.get("x-unique-1") === 0, "scan reports safe password as 0");
    assert(new Set(calls).size === calls.length, "prefix requests deduplicated");
    assert(calls.every((p) => p.length === 5), "only 5-char prefixes requested");
  }

  // Security Dashboard classification
  {
    const { buildDashboard, mergeScan, breachDue, changedItems, itemStamp } = await import("../src/client/dashboard");
    const { normalizeEntry } = await import("../src/client/types");
    const now = Date.parse("2026-12-20T00:00:00Z");
    const mk = (id: string, pass: string, extra: { safe?: boolean; changed?: string; revision?: number } = {}) => {
      const data = normalizeEntry({ name: id, kind: "web" });
      data.logins[0].pass = pass;
      data.logins[0].passwordChangedAt = extra.changed || "2026-12-01T00:00:00Z";
      data.safe = Boolean(extra.safe);
      return { id, data, revision: extra.revision || 1, acl: [], via: [], ownerEmail: "a@b.c", updatedAt: null, deletedAt: null } as unknown as OpenItem;
    };
    const strong = "K9#vT2!qLm8@Zr4$Wx7&";
    const items = [
      mk("good", strong),
      mk("weak", "abc123"),
      mk("reuse1", "TekrarKullanilan2026!"),
      mk("reuse2", "TekrarKullanilan2026!"),
      mk("old", "Mn4$pQ8!vL2#xR7@", { changed: "2024-01-01T00:00:00Z" }),
      mk("breached", "Qw8!eR2#tY5%uI9&", {}),
      mk("safe", "123456", { safe: true }),
    ];
    const dash = buildDashboard(items, { breached: 42 }, now);
    assert(dash.total === 7, "dashboard counts password entries");
    assert(dash.safe.length === 1 && dash.safe[0].item.id === "safe", "safelisted item listed separately");
    assert(dash.weak.some((r) => r.item.id === "weak") && !dash.weak.some((r) => r.item.id === "safe"), "weak detected, safelisted excluded");
    assert(dash.reused.length === 2, "re-used passwords detected");
    assert(dash.expired.length === 1 && dash.expired[0].item.id === "old", "password older than 365 days is expired");
    assert(dash.breached.length === 1 && dash.breached[0].detail === "42", "breached item from HIBP results");
    assert(dash.critical.length === 1 && dash.high.length >= 3, "critical/high insights");
    assert(dash.good === 1 && dash.bad === 5, "good/bad split for donut");
    const noScan = buildDashboard(items, null, now);
    assert(noScan.breached.length === 0, "no breach flags before scanning");

    // monitoring merge: newly breached detection
    const first = mergeScan(undefined, items.map((item) => ({ item, count: 0 })), new Set(items.map((i) => i.id)), true, now);
    assert(first.newlyBreached.length === 0 && first.state.lastBreachScanAt, "first scan records time, no 'new' alerts");
    assert(!breachDue(first.state, now + 3600_000) && breachDue(first.state, now + 25 * 3600_000), "24h rescan schedule");
    const second = mergeScan(first.state, [{ item: items[0], count: 7 }], new Set(items.map((i) => i.id)), true, now + 25 * 3600_000);
    assert(second.newlyBreached.length === 1 && second.state.newBreaches.includes("good"), "newly breached detected vs previous scan");
    const edited = mk("weak", "abc123", { revision: 2 });
    assert(changedItems([edited, items[0]], first.state).some((i) => i.id === "weak"), "edited item flagged for immediate re-check");
    assert(itemStamp(edited) !== itemStamp(items[1]), "stamp changes with revision");
  }

  console.log("unit-checks ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

// --- v1.1.6 Unit Tests ---
async function v116Tests() {
  // 1. Immutable snapshot diffing, selective restore & AES-GCM roundtrip
  const rawKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
  const e1 = emptyEntry("web");
  e1.name = "GitHub";
  e1.url = "https://github.com";
  e1.logins[0].user = "ali";
  e1.logins[0].pass = "OldPass#1";

  const e2 = emptyEntry("web");
  e2.name = "Deleted Site";
  e2.logins[0].user = "del";
  e2.logins[0].pass = "DelPass#2";

  const e1Mod = { ...e1, logins: [{ ...e1.logins[0], pass: "NewPass#99" }] };

  const e3 = emptyEntry("web");
  e3.name = "Added Later";
  e3.logins[0].user = "later";
  e3.logins[0].pass = "Later#3";

  const dummyKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const mkOpen = (id: string, data: typeof e1): OpenItem => ({
    id, teamId: null, iv: "", ct: "", wraps: {}, expiresOn: null, createdBy: "a@b.com", updatedBy: "a@b.com",
    createdAt: null, updatedAt: null, deletedAt: null, revision: 1, acl: [], data, aesKey: dummyKey, ownerEmail: "a@b.com", via: [],
  });

  const payload = { version: 1 as const, createdAt: "2026-12-20T00:00:00.000Z", label: "20.12.2026 00:55", email: "a@b.com", entries: [{ id: "id-1", data: e1 }, { id: "id-2", data: e2 }] };
  const box = await encryptSnapshot(rawKey, payload);
  const dec = await decryptSnapshot(rawKey, box);
  assert(dec.entries.length === 2, "snapshot decrypt roundtrip entry count");

  const diff = computeSnapshotDiff(dec.entries, [mkOpen("id-1", e1Mod), mkOpen("id-3", e3)]);
  assert(diff.deleted.length === 1 && diff.deleted[0].id === "id-2", "snapshot diff detects deleted item");
  assert(diff.modified.length === 1, "snapshot diff detects modified item");
  assert(diff.modified[0].changes.some((c) => c.field === "pass" && c.isSecret), "snapshot diff detects secret pass change");
  assert(diff.added.length === 1 && diff.added[0].id === "id-3", "snapshot diff detects added item");

  // 2. Password history archiving (up to 20 entries)
  let hist = appendPasswordHistory([], "Old1", "Old1");
  assert(hist.length === 0, "unchanged password should not be archived");
  for (let i = 1; i <= 25; i++) {
    hist = appendPasswordHistory(hist, `OldPass-${i}`, `NewPass-${i}`, `2026-12-${String(i).padStart(2, "0")}T00:00:00Z`);
  }
  assert(hist.length === 20, "password history capped at 20");
  assert(hist[0].pass === "OldPass-25", "newest archived password first");

  // 3. Document expiry 30-day detection & Calendar event emission
  const refDate = new Date("2026-12-20T00:00:00Z");
  assert(documentExpiryStatus("2026-12-19", refDate).status === "expired", "expired doc detected");
  assert(documentExpiryStatus("2027-01-10", refDate).status === "soon", "30-day soon doc detected");
  assert(documentExpiryStatus("2027-01-10", refDate).daysLeft === 21, "daysLeft calculation");
  assert(documentExpiryStatus("2027-03-01", refDate).status === "ok", "ok doc detected");
  assert(documentExpiryStatus("", refDate).status === "none", "empty expiry detected");

  const docEntry = emptyEntry("document");
  docEntry.name = "Pasaport";
  docEntry.fields = { docType: "passport", expiresOn: "2027-01-05" };
  const calEvents = vaultCalendarEvents([{ item: mkOpen("doc-1", docEntry), accountId: "a@b.com" }], "tr");
  assert(calEvents.some((ev) => ev.kind === "document" && ev.date === "2027-01-05"), "document expiry surfaces in calendar");

  // 4. Share link fragment-key roundtrip
  const shareEnc = await encryptSharePayload({ title: "Adobe", kind: "web", username: "studio@169.tr", password: "TopSecret!42", createdAt: "2026-12-20T00:00:00Z" });
  const shareUrl = buildShareUrl("abc123", shareEnc.keyFragment);
  assert(shareUrl.includes("#" + shareEnc.keyFragment), "key stays in URL fragment");
  const shareDec = await decryptSharePayload(shareEnc.iv, shareEnc.ciphertext, shareEnc.keyFragment);
  assert(shareDec.password === "TopSecret!42", "share decrypt roundtrip");
  assert(isShareExpired("2020-01-01T00:00:00Z") === true, "expired share detected");
  assert(isShareExpired("2099-01-01T00:00:00Z") === false, "future share valid");

  // 5. Password change URL mapping
  assert(passwordChangeUrl("https://github.com/login") === "https://github.com/settings/security", "github password url");
  assert(passwordChangeUrl("https://accounts.google.com") === "https://myaccount.google.com/signinoptions/password", "google password url");
  assert(passwordChangeUrl("example.com/login") === "https://example.com/login", "fallback password url");

  console.log("v1.1.6 unit checks passed");
}
void v116Tests();

async function v117Tests() {
  // Restart scenario: remembered Google account hydrated without token/encPriv.
  assert(chooseUnlockRoute({ token: undefined, encPrivCt: undefined }, true) === "persisted_session", "restart + persisted Google session uses session route");
  assert(chooseUnlockRoute({ token: null, encPrivCt: "" }, true) === "persisted_session", "empty encPriv + persisted session uses session route");
  assert(chooseUnlockRoute({ token: "a@b.com", encPrivCt: "abc" }, false) === "memory", "in-memory unlock keeps memory route");
  assert(chooseUnlockRoute({ token: undefined, encPrivCt: undefined }, false) === "password_login", "no session falls back to password login");
  assert(isSessionMissingCode("invalid_credentials"), "missing session detected");
  assert(isProviderMismatchCode("auth/operation-not-allowed") && isProviderMismatchCode("invalid_credentials"), "provider mismatch detected");

  // Google-created vault: private key wrapped with the 4-digit master password.
  const email = "google.user@example.com";
  const salt = randomB64(16);
  const rsa = await generateRsa();
  const keys = await deriveKeys("4821", salt);
  const encPriv = await wrapPrivate(rsa.privateKey, keys.vault);
  // Simulated profile loaded through the persisted session after restart.
  const profile = { kdfSalt: salt, encPriv };
  const retry = await deriveKeys("4821", profile.kdfSalt);
  const unwrapped = await unwrapPrivate(profile.encPriv, retry.vault);
  const probe = await wrapPrivate(unwrapped, retry.vault);
  assert(Boolean(probe.ct), "4-digit master unwraps Google vault key after restart");
  let wrong = false;
  try {
    const bad = await deriveKeys("0000", profile.kdfSalt);
    await unwrapPrivate(profile.encPriv, bad.vault);
  } catch {
    wrong = true;
  }
  assert(wrong, "wrong 4-digit master fails to unwrap");
  assert(email.includes("@"), "email sanity");

  const main = readFileSync("desktop/main.cjs", "utf8");
  assert(!main.includes("powershell") && !main.includes("windows-hello.ps1"), "desktop main has no PowerShell Windows Hello script");
  assert(main.includes("pm169:bio-store-save") && main.includes("pm169:bio-store-read"), "DPAPI bio store IPC present");
  console.log("v1.1.7 unit checks passed");
}
void v117Tests();

async function v124Tests() {
  const { formatTurkishPhoneInput, prefillPhoneOnFocus, cleanPhoneOnSave, cleanIdentityPhones } = await import("../src/client/phoneFormat");
  assert(prefillPhoneOnFocus("") === "+90 ", "empty phone focus prefills +90");
  assert(prefillPhoneOnFocus("+1 415") === "+1 415", "filled phone focus keeps value");
  let v = "+90 ";
  for (const ch of "5321234567") v = formatTurkishPhoneInput(v + ch, v);
  assert(v === "+90 532 123 45 67", `typing 5321234567 formats, got ${v}`);
  assert(formatTurkishPhoneInput("05321234567", "") === "+90 532 123 45 67", "paste 0532...");
  assert(formatTurkishPhoneInput("905321234567", "") === "+90 532 123 45 67", "paste 9053...");
  assert(formatTurkishPhoneInput("+905321234567", "") === "+90 532 123 45 67", "paste +9053...");
  assert(formatTurkishPhoneInput("5321234567", "") === "+90 532 123 45 67", "plain national digits");
  assert(formatTurkishPhoneInput("02161234567", "") === "+90 216 123 45 67", "landline 0216");
  assert(formatTurkishPhoneInput("+1 415 555 0199", "") === "+1 415 555 0199", "foreign +1 preserved");
  assert(formatTurkishPhoneInput("+44 20 7946 0958", "+44 20 7946 095") === "+44 20 7946 0958", "foreign +44 preserved");
  let b = "+90 ";
  for (const next of ["+90", "+9", "+", "+1"]) {
    const out = formatTurkishPhoneInput(next, b);
    assert(out === next, `backspacing prefix keeps ${next}, got ${out}`);
    b = out;
  }
  assert(formatTurkishPhoneInput("", "+") === "", "clearing phone stays empty");
  assert(cleanPhoneOnSave("+90 ") === "" && cleanPhoneOnSave("+90") === "", "bare +90 saves empty");
  assert(cleanPhoneOnSave("+90 532 123 45 67") === "+90 532 123 45 67", "real phone kept on save");
  const cleaned = cleanIdentityPhones({ phoneMobile: "+90 ", phoneHome: "+90 216 123 45 67" });
  assert(cleaned.phoneMobile === "" && cleaned.phoneHome === "+90 216 123 45 67", "identity phones cleaned on save");

  const { normalizeTurkishAddressQuery, extractUnitSuffix, composeSelectedAddress, parseNominatimResults, rankAddressSuggestions } = await import("../src/client/addressLookup");
  const a1 = normalizeTurkishAddressQuery("Halitağa caddesi no 72");
  assert(a1.query === "Halitağa caddesi 72" && a1.streetOnly === "Halitağa caddesi" && a1.houseNumber === "72", "no 72 normalized");
  const a2 = normalizeTurkishAddressQuery("Halitağa caddesi no 72 daire:5");
  assert(a2.query === "Halitağa caddesi 72" && a2.suffix === "Daire: 5", `daire:5 stripped for search, got ${JSON.stringify(a2)}`);
  assert(extractUnitSuffix("X sok kat 3 blok B").suffix === "Kat: 3 Blok: B", "kat/blok suffix");
  assert(normalizeTurkishAddressQuery("X sok daire").query === "X sok", "trailing bare daire stripped");
  const composed = composeSelectedAddress({ label: "", address: "Halitağa Caddesi, Osmanağa Mahallesi", city: "İstanbul", state: "Kadıköy", zip: "34714", country: "Türkiye" }, a2);
  assert(composed.includes("No: 72") && composed.endsWith("Daire: 5"), `selection keeps No and Daire, got ${composed}`);
  const nomi = parseNominatimResults([
    { display_name: "Halitağa Caddesi, Osmanağa Mahallesi, Kadıköy, İstanbul, Marmara Bölgesi, 34714, Türkiye", name: "Halitağa Caddesi", address: { road: "Halitağa Caddesi", suburb: "Osmanağa Mahallesi", town: "Kadıköy", province: "İstanbul", postcode: "34714", country: "Türkiye" } },
  ]);
  assert(nomi[0].city === "İstanbul" && nomi[0].state === "Kadıköy" && nomi[0].zip === "34714", "nominatim maps il/ilçe/postcode");
  const ranked = rankAddressSuggestions([
    { label: "x", address: "Mehmetçik Caddesi 72", city: "Balıkesir", state: "", zip: "", country: "Türkiye" },
    ...nomi,
  ], a1);
  assert(ranked[0].address.startsWith("Halitağa") && ranked.length === 1, "irrelevant streets filtered, Halitağa first");

  const ekip = readFileSync("src/ekip/bridge.ts", "utf8");
  assert(ekip.includes("startEkipGoogleSignIn") && ekip.includes("isDesktopShell()"), "Ekip Google uses desktop system-browser bridge");
  const mainSrc = readFileSync("desktop/main.cjs", "utf8");
  assert(mainSrc.includes("pm169:ekip-google-sign-in") && mainSrc.includes("/ekip-auth?port="), "desktop ekip google IPC opens localhost ekip-auth");
  assert(readFileSync("desktop/preload.cjs", "utf8").includes("startEkipGoogleSignIn"), "preload exposes ekip google bridge");
  assert(readFileSync("app/ekip-auth/page.tsx", "utf8").includes("EKIP_FIREBASE"), "ekip-auth page signs in to Ekip project");
  const appSrc = readFileSync("src/ui/App.tsx", "utf8");
  assert(!appSrc.includes("connectEkip({ google: true }).then(onClose).catch(() => undefined)"), "Ekip Google errors are not swallowed");
  assert(appSrc.includes('data-testid="ekip-google-error"'), "Ekip modal shows inline error");
  for (const rel of ["firebase.json", "desktop/embeddedServer.cjs", "middleware.ts"]) {
    assert(readFileSync(rel, "utf8").includes("https://nominatim.openstreetmap.org"), `CSP connect-src allows Nominatim in ${rel}`);
  }
  console.log("v1.2.4 unit checks passed");
}
void v124Tests();

async function v125Tests() {
  const { siblingIdsToUnlock, unlockSiblingsSettled, resetPendingEkip } = await import("../src/client/unifiedUnlock");
  const { saveEkipRemember, loadEkipRemember, hasEkipRemember, wipeAccount } = await import("../src/client/idb");

  // cancelPendingEkip resets pending state
  const ref: { current: { email: string } | null } = { current: { email: "ofis@example.com" } };
  assert(resetPendingEkip(ref) === null && ref.current === null, "cancelPendingEkip clears pending Ekip auth");
  const appSrc = readFileSync("src/ui/App.tsx", "utf8");
  assert(!appSrc.includes("onClose={() => undefined} />"), "no Ekip modal wired to a no-op close");
  assert((appSrc.match(/<EkipVaultModal accountId=\{v\.pendingEkip\} onClose=\{\(\) => v\.cancelPendingEkip\(\)\} \/>/g) || []).length === 3, "all 3 Ekip vault modal mounts cancel pending state");
  for (const marker of ['testId="ekip-vault-close"', 'data-testid="ekip-vault-cancel"', "useDismissable(close)", "e.target === e.currentTarget) close()"]) {
    assert(appSrc.includes(marker), `Ekip vault modal dismiss: ${marker}`);
  }
  assert(readFileSync("src/ui/state.tsx", "utf8").includes('useState("quick")'), "default landing view is Favoriler / Hızlı Erişim");
  assert(appSrc.includes('data-testid="quick-star-btn"'), "row star button present");

  // sibling selection
  const accounts = [
    { accountId: "a@x", source: "local", locked: false },
    { accountId: "b@x", source: "local", locked: true },
    { accountId: "c@x", source: "local", locked: true },
    { accountId: "ekip:o@x", source: "ekip", locked: true },
    { accountId: "d@demo.169.local", source: "demo", locked: true },
    { accountId: "e@x", source: "local", locked: true, pendingTotp: true },
  ];
  const ids = siblingIdsToUnlock(accounts, "a@x", ["b@x", "ekip:o@x", "d@demo.169.local", "e@x", "a@x"]);
  assert(JSON.stringify(ids) === JSON.stringify(["b@x", "ekip:o@x"]), `siblings = remembered locked non-demo, got ${JSON.stringify(ids)}`);
  const settled = await unlockSiblingsSettled(["b@x", "c@x", "ekip:o@x"], async (id) => {
    if (id === "c@x") throw new Error("boom");
    return id !== "ekip:o@x";
  });
  assert(JSON.stringify(settled.opened) === JSON.stringify(["b@x"]) && settled.failed.length === 2, "failing sibling does not reject batch");

  // Ekip remembered key round-trip in IndexedDB (encrypted with non-extractable device key)
  if (typeof indexedDB === "undefined") {
    await import("fake-indexeddb/auto" as string);
  }
  {
    const id = "ekip:unit@example.com";
    const pkcs8 = crypto.getRandomValues(new Uint8Array(64));
    assert((await loadEkipRemember(id)) === null, "nothing remembered initially");
    await saveEkipRemember(id, pkcs8);
    assert(await hasEkipRemember(id), "hasEkipRemember after save");
    const back = await loadEkipRemember(id);
    assert(back && back.length === 64 && back.every((b, i) => b === pkcs8[i]), "remembered Ekip key restores exactly");
    const raw = await (await import("../src/client/idb")).idbGet<Record<string, unknown>>("remember", id);
    assert(raw && typeof raw.ekipCt === "string" && raw.ekipCt !== btoa(String.fromCharCode(...pkcs8)), "stored Ekip key is encrypted");
    assert(raw && typeof raw.ekipDeviceKey === "object" && (raw.ekipDeviceKey as CryptoKey).extractable === false, "device key non-extractable");
    await wipeAccount(id);
    assert((await loadEkipRemember(id)) === null && !(await hasEkipRemember(id)), "logout wipe removes remembered Ekip key");
    console.log("v1.2.5 unit checks: Ekip remember save/restore/wipe verified (IndexedDB)");
  }
  if (false) {
    console.log("v1.2.5 unit checks: IndexedDB unavailable in Node, remember round-trip skipped");
  } else {
    const id = "ekip:unit@example.com";
    const pkcs8 = crypto.getRandomValues(new Uint8Array(64));
    assert((await loadEkipRemember(id)) === null, "nothing remembered initially");
    await saveEkipRemember(id, pkcs8);
    assert(await hasEkipRemember(id), "hasEkipRemember after save");
    const back = await loadEkipRemember(id);
    assert(back && back.length === 64 && back.every((b, i) => b === pkcs8[i]), "remembered Ekip key restores exactly");
    await wipeAccount(id);
    assert((await loadEkipRemember(id)) === null && !(await hasEkipRemember(id)), "logout wipe removes remembered Ekip key");
  }
  const bridge = readFileSync("src/ekip/bridge.ts", "utf8");
  const lockBody = bridge.slice(bridge.indexOf("export async function lockEkip"), bridge.indexOf("export async function signOutEkip"));
  assert(!lockBody.includes("signOut"), "locking Ekip keeps its device sign-in for remembered unlock");
  assert(readFileSync("src/ui/state.tsx", "utf8").includes("await signOutEkip(account.user.email)"), "explicit logout signs Ekip out");
  console.log("v1.2.5 unit checks passed");
}
void v125Tests();
