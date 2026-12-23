import AuthenticationServices
import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// One login offered to other apps and sites.
struct AutofillLogin: Codable {
    let id: String
    let name: String
    let hosts: [String]
    let user: String
    let pass: String
}

/// What may be read without Face ID: where a login belongs and a 16-bit mark that only tells "same password or not".
struct AutofillIndexRow: Codable {
    let id: String
    let name: String
    let hosts: [String]
    let user: String
    let mark: Int
}

/// A password caught in another app or site, waiting for 169 PM to be opened.
struct AutofillCaught: Codable {
    let host: String
    let title: String
    let user: String
    let pass: String
    let account: String
    let item: String
    let at: Double
}

/// Shared by the app and its AutoFill extension through the Keychain (this device only, never synced).
/// Passwords are AES-GCM encrypted per account; iOS hands out each key only after Face ID / Touch ID.
enum AutofillStore {
    private static let group = "YOURTEAMID.com.onaltiyadokuz.passwordmanager.shared"
    private static let keys = "pm169.autofill.key"
    private static let data = "pm169.autofill.data"
    private static let index = "pm169.autofill.index"
    private static let inbox = "pm169.autofill.inbox"
    private static let salt = "pm169.autofill.salt"

    private static func item(_ service: String, _ account: String? = nil) -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccessGroup as String: group,
            kSecUseDataProtectionKeychain as String: true
        ]
        if let account { query[kSecAttrAccount as String] = account }
        return query
    }

    @discardableResult
    private static func put(_ service: String, _ account: String, _ value: Data) -> Bool {
        SecItemDelete(item(service, account) as CFDictionary)
        var query = item(service, account)
        query[kSecValueData as String] = value
        query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
    }

    private static func get(_ service: String, _ account: String, context: LAContext? = nil) -> Data? {
        var query = item(service, account)
        query[kSecReturnData as String] = true
        if let context { query[kSecUseAuthenticationContext as String] = context }
        var found: CFTypeRef?
        return SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess ? found as? Data : nil
    }

    private static func accounts(_ service: String) -> [String] {
        var query = item(service)
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitAll
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess else { return [] }
        return (found as? [[String: Any]] ?? []).compactMap { $0[kSecAttrAccount as String] as? String }
    }

    // MARK: marks

    static func mark(user: String, pass: String, salt: Data) -> Int {
        let mac = HMAC<SHA256>.authenticationCode(for: Data((user.lowercased() + "\n" + pass).utf8), using: SymmetricKey(data: salt))
        return mac.prefix(2).reduce(0) { $0 << 8 | Int($1) }
    }

    private static func markSalt() -> Data {
        if let known = get(salt, "salt") { return known }
        let fresh = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        put(salt, "salt", fresh)
        return fresh
    }

    // MARK: matching

    static func host(_ service: ASCredentialServiceIdentifier) -> String {
        let raw = service.type == .URL ? (URL(string: service.identifier)?.host ?? "") : service.identifier
        return clean(raw)
    }

    static func clean(_ raw: String) -> String {
        let low = raw.lowercased()
        return low.hasPrefix("www.") ? String(low.dropFirst(4)) : low
    }

    // v1.2.44: same site = same registrable domain (Sticky Password behaviour). Keep in step with src/client/siteMatch.ts.
    static let multiSuffixes: Set<String> = [
        "com.tr", "net.tr", "org.tr", "gov.tr", "edu.tr", "k12.tr", "bel.tr", "gen.tr", "av.tr", "dr.tr", "biz.tr", "info.tr",
        "web.tr", "name.tr", "tel.tr", "pol.tr", "tsk.tr", "kep.tr", "bbs.tr",
        "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.jp", "co.kr", "com.br", "com.cn", "co.in",
        "co.nz", "co.za", "com.mx", "com.ar",
        "github.io", "web.app", "firebaseapp.com", "appspot.com", "blogspot.com", "herokuapp.com", "vercel.app", "netlify.app",
        "pages.dev", "workers.dev", "wordpress.com", "wixsite.com", "azurewebsites.net", "cloudfront.net", "s3.amazonaws.com",
        "myshopify.com", "glitch.me", "onrender.com", "fly.dev", "ngrok.io", "ngrok-free.app",
    ]
    static let siteFamilies: [[String]] = [
        ["google.com", "gmail.com", "youtube.com", "google.com.tr"],
        ["microsoft.com", "live.com", "outlook.com", "hotmail.com", "office.com", "office365.com", "microsoftonline.com", "xbox.com", "skype.com", "msn.com", "bing.com"],
        ["apple.com", "icloud.com"],
        ["amazon.com", "amazon.com.tr", "amazon.de", "amazon.co.uk"],
        ["facebook.com", "messenger.com"],
    ]

    /// accounts.google.com → google.com, giris.turkiye.gov.tr → turkiye.gov.tr; each github.io / web.app customer is its own site.
    static func siteOf(_ host: String) -> String {
        var value = clean(host.trimmingCharacters(in: .whitespaces))
        if value.hasSuffix(".") { value.removeLast() }
        let digitsOnly = value.allSatisfy { $0.isNumber || $0 == "." }
        if value.isEmpty || !value.contains(".") || digitsOnly || value.contains(":") { return value }
        let labels = value.split(separator: ".").map(String.init)
        return labels.suffix(suffixLength(labels) + 1).joined(separator: ".")
    }

    /// How many labels at the end belong to a registry or a shared host, by the official list plus our own rows.
    private static func suffixLength(_ labels: [String]) -> Int {
        for from in 0..<max(0, labels.count - 1) {
            let tail = labels[from...].joined(separator: ".")
            if PublicSuffixes.all.contains("!" + tail) { return labels.count - from - 1 }
            if PublicSuffixes.all.contains(tail) || multiSuffixes.contains(tail) || PublicSuffixes.all.contains("*." + labels[(from + 1)...].joined(separator: ".")) { return labels.count - from }
        }
        return 1
    }

    /// com.tr, co.il, github.io: nobody's own site.
    private static func isSuffix(_ site: String) -> Bool {
        let labels = site.split(separator: ".").map(String.init)
        return suffixLength(labels) >= labels.count
    }

    static func sameSite(_ page: String, _ saved: String) -> Bool {
        let a = clean(page.trimmingCharacters(in: .whitespaces))
        let b = clean(saved.trimmingCharacters(in: .whitespaces))
        if a.isEmpty || b.isEmpty { return false }
        if a == b { return true }
        let siteA = siteOf(a)
        let siteB = siteOf(b)
        if !siteA.contains(".") || !siteB.contains(".") || isSuffix(siteA) || isSuffix(siteB) { return false }
        if siteA == siteB { return true }
        guard let fam = siteFamilies.firstIndex(where: { $0.contains(siteA) }) else { return false }
        return siteFamilies[fam].contains(siteB)
    }

    /// The same site as a saved host (see sameSite). Never by name.
    static func matches(_ page: String, _ saved: [String]) -> Bool {
        !page.isEmpty && saved.contains { sameSite(page, $0) }
    }

    /// The page's own host or a subdomain of the saved one.
    static func own(_ page: String, _ saved: String) -> Bool {
        !page.isEmpty && !saved.isEmpty && (page == saved || (saved.contains(".") && page.hasSuffix("." + saved)))
    }

    // MARK: vault copy

    static func write(account: String, logins: [AutofillLogin]) -> Bool {
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil) else { return false }
        let key = SymmetricKey(size: .bits256)
        guard let plain = try? JSONEncoder().encode(logins),
              let sealed = try? AES.GCM.seal(plain, using: key, authenticating: Data(account.utf8)).combined else { return false }
        SecItemDelete(item(keys, account) as CFDictionary)
        var query = item(keys, account)
        query[kSecAttrAccessControl as String] = access
        query[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess, put(data, account, sealed) else { remove(account: account); return false }
        let secret = markSalt()
        let rows = logins.map { AutofillIndexRow(id: $0.id, name: $0.name, hosts: $0.hosts, user: $0.user, mark: mark(user: $0.user, pass: $0.pass, salt: secret)) }
        guard let plainIndex = try? JSONEncoder().encode(rows), put(index, account, plainIndex) else { remove(account: account); return false }
        return true
    }

    /// `context` must already have passed Face ID / Touch ID.
    static func read(context: LAContext) -> [(account: String, login: AutofillLogin)] {
        accounts(data).flatMap { account -> [(account: String, login: AutofillLogin)] in
            guard let raw = get(keys, account, context: context), let sealed = get(data, account),
                  let box = try? AES.GCM.SealedBox(combined: sealed),
                  let plain = try? AES.GCM.open(box, using: SymmetricKey(data: raw), authenticating: Data(account.utf8)),
                  let logins = try? JSONDecoder().decode([AutofillLogin].self, from: plain) else { return [] }
            return logins.map { (account, $0) }
        }
    }

    static func rows() -> [(account: String, row: AutofillIndexRow)] {
        accounts(index).flatMap { account -> [(account: String, row: AutofillIndexRow)] in
            guard let raw = get(index, account), let rows = try? JSONDecoder().decode([AutofillIndexRow].self, from: raw) else { return [] }
            return rows.map { (account, $0) }
        }
    }

    static func remove(account: String) {
        for service in [keys, data, index] { SecItemDelete(item(service, account) as CFDictionary) }
    }

    static func keepOnly(_ known: [String]) {
        for account in Set(accounts(data) + accounts(index) + accounts(keys)) where !known.contains(account) { remove(account: account) }
    }

    // MARK: caught passwords

    enum Verdict { case same, changed(account: String, item: String, name: String), new }

    static func verdict(host: String, user: String, pass: String) -> Verdict {
        let secret = markSalt()
        let here = rows().filter { matches(host, $0.row.hosts) && (user.isEmpty || $0.row.user.lowercased() == user.lowercased()) }
        if here.contains(where: { $0.row.mark == mark(user: $0.row.user, pass: pass, salt: secret) }) { return .same }
        // Only the page's own record is offered as "changed": the app updates by the same rule (hostFits in caughtLogin.ts).
        guard let first = here.first(where: { $0.row.hosts.contains { own(host, $0) } }) else { return .new }
        return .changed(account: first.account, item: first.row.id, name: first.row.name)
    }

    static func keep(_ caught: AutofillCaught) -> Bool {
        guard let raw = try? JSONEncoder().encode(caught) else { return false }
        // One waiting change per site and user: the newest wins.
        for (id, old) in waiting() where old.host == caught.host && old.user.lowercased() == caught.user.lowercased() { drop([id]) }
        return put(inbox, UUID().uuidString, raw)
    }

    static func waiting() -> [(id: String, caught: AutofillCaught)] {
        accounts(inbox).compactMap { id in
            guard let raw = get(inbox, id), let caught = try? JSONDecoder().decode(AutofillCaught.self, from: raw) else { return nil }
            return (id, caught)
        }.sorted { $0.caught.at < $1.caught.at }
    }

    static func drop(_ ids: [String]) {
        for id in ids { SecItemDelete(item(inbox, id) as CFDictionary) }
    }

    static func clear() {
        for service in [keys, data, index, inbox, salt] { SecItemDelete(item(service) as CFDictionary) }
    }

    // MARK: keyboard suggestions

    static func identities() -> [ASPasswordCredentialIdentity] {
        rows().flatMap { account, row in
            row.hosts.map { ASPasswordCredentialIdentity(serviceIdentifier: ASCredentialServiceIdentifier(identifier: $0, type: .domain), user: row.user, recordIdentifier: account + "|" + row.id) }
        }
    }
}
