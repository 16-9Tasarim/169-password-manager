import AuthenticationServices
import Capacitor
import CryptoKit
import LocalAuthentication
import Network
import UIKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    /// Apps built with the iOS 27 SDK must use scenes; without them iOS stops the app at launch.
    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

/// Creates the window (Main.storyboard is not used by scenes). No custom URL schemes or universal links are registered.
@objc(SceneDelegate)
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = AppViewController()
        self.window = window
        // Capacitor 7 plugins still look for the window on the app delegate.
        (UIApplication.shared.delegate as? AppDelegate)?.window = window
        window.makeKeyAndVisible()
    }
}

/// Loads the plugins that live in the app itself.
@objc(AppViewController)
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GoogleSignInPlugin())
        bridge?.registerPluginInstance(EkipGooglePlugin())
        bridge?.registerPluginInstance(BiometryPlugin())
        bridge?.registerPluginInstance(AutofillPlugin())
    }
}

/// Google sign-in with the system sign-in sheet (authorization code + PKCE). Tokens are never logged or stored here.
@objc(GoogleSignInPlugin)
class GoogleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "GoogleSignInPlugin"
    let jsName = "PM169GoogleSignIn"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)]
    private var session: ASWebAuthenticationSession?

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private static func random() -> String? {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        return base64url(Data(bytes))
    }

    @objc func signIn(_ call: CAPPluginCall) {
        let suffix = ".apps.googleusercontent.com"
        guard let clientId = call.getString("clientId"), clientId.hasSuffix(suffix), let verifier = Self.random(), let state = Self.random() else {
            return call.reject("google_failed")
        }
        let scheme = "com.googleusercontent.apps." + clientId.dropLast(suffix.count)
        let redirect = scheme + ":/oauth2redirect"
        var url = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        url.queryItems = [
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email profile"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "code_challenge", value: Self.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "prompt", value: "select_account")
        ]
        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: url.url!, callbackURLScheme: scheme) { [weak self] callback, error in
                self?.session = nil
                if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin { return call.reject("google_cancelled") }
                let items = callback.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
                let value = { (name: String) in items.first { $0.name == name }?.value }
                if value("error") == "access_denied" { return call.reject("google_cancelled") }
                guard value("state") == state, let code = value("code") else { return call.reject("google_failed") }
                Self.exchange(code: code, verifier: verifier, clientId: clientId, redirect: redirect, call: call)
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() { self.session = nil; call.reject("google_failed") }
        }
    }

    private static func exchange(code: String, verifier: String, clientId: String, redirect: String, call: CAPPluginCall) {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        request.httpBody = [("grant_type", "authorization_code"), ("code", code), ("code_verifier", verifier), ("client_id", clientId), ("redirect_uri", redirect)]
            .map { "\($0.0)=\($0.1.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }.joined(separator: "&").data(using: .utf8)
        // Ephemeral: the answer holds tokens and must not reach the disk cache.
        let web = URLSession(configuration: .ephemeral)
        web.dataTask(with: request) { data, _, _ in
            let body = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            if let token = body?["id_token"] as? String { call.resolve(["idToken": token]) } else { call.reject("google_failed") }
        }.resume()
        web.finishTasksAndInvalidate()
    }
}

/// Ekip Merkezi Google sign-in: serves one page on localhost (this iPhone only) for a single sign-in and opens it in the
/// system sign-in sheet. An answer counts only with the one-time state. The token is never logged or stored here.
@objc(EkipGooglePlugin)
class EkipGooglePlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "EkipGooglePlugin"
    let jsName = "PM169EkipGoogle"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)]
    private var current: Attempt?

    /// Everything runs on the main queue; the first answer wins.
    private final class Attempt {
        let call: CAPPluginCall, listener: NWListener, state: String
        var origin = "", session: ASWebAuthenticationSession?
        init(call: CAPPluginCall, listener: NWListener, state: String) { self.call = call; self.listener = listener; self.state = state }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            if let current { finish(current, nil, "google_cancelled") }
            var random = [UInt8](repeating: 0, count: 32)
            let options = NWParameters.tcp
            options.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
            guard SecRandomCopyBytes(kSecRandomDefault, random.count, &random) == errSecSuccess, let listener = try? NWListener(using: options) else {
                return call.reject("ekip_google_local")
            }
            let attempt = Attempt(call: call, listener: listener, state: random.map { String(format: "%02x", $0) }.joined())
            current = attempt
            listener.newConnectionHandler = { [weak self] connection in
                connection.start(queue: .main)
                self?.receive(attempt, connection, Data())
            }
            listener.stateUpdateHandler = { [weak self] state in
                switch state {
                case .ready: self?.open(attempt)
                case .failed: self?.finish(attempt, nil, "ekip_google_local")
                default: break
                }
            }
            listener.start(queue: .main)
            DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self] in self?.finish(attempt, nil, "google_timeout") }
        }
    }

    private func open(_ attempt: Attempt) {
        guard current === attempt, attempt.session == nil, let port = attempt.listener.port?.rawValue else { return }
        attempt.origin = "http://localhost:\(port)"
        var fragment = URLComponents()
        fragment.queryItems = [
            URLQueryItem(name: "state", value: attempt.state),
            URLQueryItem(name: "lang", value: attempt.call.getString("lang") ?? "tr"),
            URLQueryItem(name: "email", value: (attempt.call.getString("email") ?? ""))
        ]
        let query = (fragment.percentEncodedQuery ?? "").replacingOccurrences(of: "+", with: "%2B")
        let session = ASWebAuthenticationSession(url: URL(string: "\(attempt.origin)/ekip-auth#\(query)")!, callbackURLScheme: nil) { [weak self] _, _ in
            DispatchQueue.main.async { self?.finish(attempt, nil, "google_cancelled") }
        }
        session.presentationContextProvider = self
        attempt.session = session
        if !session.start() { finish(attempt, nil, "google_failed") }
    }

    private func finish(_ attempt: Attempt, _ token: String?, _ error: String) {
        guard current === attempt else { return }
        current = nil
        attempt.listener.cancel()
        attempt.session?.cancel()
        attempt.session = nil
        if let token { attempt.call.resolve(["idToken": token]) } else { attempt.call.reject(error) }
    }

    private func receive(_ attempt: Attempt, _ connection: NWConnection, _ before: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] part, _, ended, error in
            guard let self, error == nil else { return connection.cancel() }
            let data = before + (part ?? Data())
            guard let end = data.range(of: Data("\r\n\r\n".utf8)) else {
                return ended || data.count > 16384 ? connection.cancel() : self.receive(attempt, connection, data)
            }
            let rows = String(decoding: data[..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
            var head: [String: String] = [:]
            for row in rows.dropFirst() {
                guard let at = row.firstIndex(of: ":") else { continue }
                head[row[..<at].lowercased()] = row[row.index(after: at)...].trimmingCharacters(in: .whitespaces)
            }
            let body = data[end.upperBound...], length = Int(head["content-length"] ?? "0") ?? -1
            guard (0...16384).contains(length) else { return connection.cancel() }
            if body.count < length { return ended ? connection.cancel() : self.receive(attempt, connection, data) }
            self.answer(attempt, connection, rows[0], head, Data(body))
        }
    }

    private func answer(_ attempt: Attempt, _ connection: NWConnection, _ first: String, _ head: [String: String], _ body: Data) {
        guard attempt.origin == "http://" + (head["host"] ?? "") else { return send(connection, "403 Forbidden") }
        if first.hasPrefix("GET /ekip-auth ") {
            let page = "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><link rel=\"icon\" href=\"data:,\"></head><body><script src=\"/ekip-auth.js\"></script></body></html>"
            return send(connection, "200 OK", "text/html; charset=utf-8", Data(page.utf8))
        }
        if first.hasPrefix("GET /ekip-auth.js "), let file = Bundle.main.url(forResource: "ekip-auth", withExtension: "js", subdirectory: "public"), let script = try? Data(contentsOf: file) {
            return send(connection, "200 OK", "text/javascript; charset=utf-8", script)
        }
        if first.hasPrefix("POST /done "), head["origin"] == attempt.origin, head["x-state"] == attempt.state,
           let token = (try? JSONSerialization.jsonObject(with: body) as? [String: Any])?["idToken"] as? String, !token.isEmpty {
            return send(connection, "200 OK") { [weak self] in self?.finish(attempt, token, "") }
        }
        send(connection, "404 Not Found")
    }

    private func send(_ connection: NWConnection, _ status: String, _ type: String = "text/plain", _ body: Data = Data(), then: @escaping () -> Void = {}) {
        let head = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n"
        connection.send(content: Data(head.utf8) + body, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in then() })
    }
}

/// Face ID / Touch ID. The secret is a Keychain item that iOS releases only after a biometric check; it never leaves
/// this iPhone and stops working when the enrolled faces / fingers change. Secrets are never logged.
@objc(BiometryPlugin)
class BiometryPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "BiometryPlugin"
    let jsName = "PM169Biometry"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]
    private let queue = DispatchQueue(label: "pm169.biometry")

    private static func item(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "pm169.biometry", kSecAttrAccount as String: key.lowercased()]
    }

    private static func code(_ error: Error?) -> String {
        switch (error as? LAError)?.code {
        case .userCancel, .systemCancel, .appCancel, .userFallback: return "biometric_cancelled"
        case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet: return "biometric_phone_off"
        case .biometryLockout: return "biometric_phone_lockout"
        default: return "biometric_failed"
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        let context = LAContext()
        let available = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        // biometryType is only filled in after canEvaluatePolicy.
        let kind = context.biometryType == .faceID ? "face" : context.biometryType == .touchID ? "touch" : ""
        call.resolve(["available": available, "kind": kind])
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty, let secret = call.getString("secret")?.data(using: .utf8), !secret.isEmpty else {
            return call.reject("biometric_failed")
        }
        let context = LAContext()
        context.localizedFallbackTitle = ""
        var problem: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &problem) else { return call.reject(Self.code(problem)) }
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: call.getString("reason") ?? "169 Password Manager") { [queue] ok, error in
            guard ok else { return call.reject(Self.code(error)) }
            queue.async {
                guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil) else {
                    return call.reject("biometric_failed")
                }
                SecItemDelete(Self.item(key) as CFDictionary)
                var query = Self.item(key)
                query[kSecAttrAccessControl as String] = access
                query[kSecValueData as String] = secret
                let result = SecItemAdd(query as CFDictionary, nil)
                if result == errSecSuccess { call.resolve() } else {
                    CAPLog.print("PM169Biometry save", result)
                    call.reject("biometric_failed")
                }
            }
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else { return call.reject("biometric_failed") }
        let reason = call.getString("reason") ?? "169 Password Manager"
        queue.async {
            let context = LAContext()
            context.localizedFallbackTitle = ""
            context.localizedReason = reason
            var problem: NSError?
            guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &problem) else { return call.reject(Self.code(problem)) }
            var query = Self.item(key)
            query[kSecReturnData as String] = true
            query[kSecUseAuthenticationContext as String] = context
            var found: CFTypeRef?
            switch SecItemCopyMatching(query as CFDictionary, &found) {
            case errSecSuccess:
                guard let data = found as? Data, let secret = String(data: data, encoding: .utf8) else { return call.reject("biometric_failed") }
                call.resolve(["secret": secret])
            case errSecItemNotFound: call.reject("biometric_unenrolled")
            case errSecUserCanceled: call.reject("biometric_cancelled")
            default: call.reject("biometric_failed")
            }
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else { return call.reject("biometric_failed") }
        queue.async {
            SecItemDelete(Self.item(key) as CFDictionary)
            call.resolve()
        }
    }
}

/// Hands the open vault's logins to the AutoFill extension and brings back passwords it caught. Never logs contents.
@objc(AutofillPlugin)
class AutofillPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AutofillPlugin"
    let jsName = "PM169Autofill"
    let pluginMethods: [CAPPluginMethod] = ["state", "sync", "waiting", "drop", "openSettings", "clear"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    private let queue = DispatchQueue(label: "pm169.autofill")

    /// `enabled`: the user picked 169 PM under iPhone Settings > AutoFill & Passwords. Nothing is stored before that.
    @objc func state(_ call: CAPPluginCall) {
        ASCredentialIdentityStore.shared.getState { state in
            var saves = false
            if #available(iOS 26.2, *) { saves = true }
            call.resolve([
                "enabled": state.isEnabled,
                "biometry": LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil),
                "saves": saves
            ])
        }
    }

    @objc func sync(_ call: CAPPluginCall) {
        let known = call.getArray("known", String.self)
        let open = call.getArray("accounts", JSObject.self) ?? []
        queue.async {
            if let known { AutofillStore.keepOnly(known) }
            var ok = true
            for account in open {
                guard let id = account["id"] as? String, let rows = account["logins"] as? [JSObject] else { continue }
                let logins = rows.compactMap { row -> AutofillLogin? in
                    guard let item = row["id"] as? String, let pass = row["pass"] as? String, !pass.isEmpty else { return nil }
                    return AutofillLogin(id: item, name: row["name"] as? String ?? "", hosts: row["hosts"] as? [String] ?? [], user: row["user"] as? String ?? "", pass: pass)
                }
                ok = AutofillStore.write(account: id, logins: logins) && ok
            }
            ASCredentialIdentityStore.shared.replaceCredentialIdentities(with: AutofillStore.identities()) { _, _ in
                if ok { call.resolve() } else { call.reject("autofill_failed") }
            }
        }
    }

    @objc func waiting(_ call: CAPPluginCall) {
        queue.async {
            call.resolve(["items": AutofillStore.waiting().map { id, item in
                ["id": id, "host": item.host, "title": item.title, "user": item.user, "pass": item.pass, "account": item.account, "item": item.item]
            }])
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        queue.async { AutofillStore.drop(ids); call.resolve() }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if #available(iOS 17.0, *) { ASSettingsHelper.openCredentialProviderAppSettings { _ in call.resolve() } } else { call.reject("autofill_settings") }
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        queue.async {
            AutofillStore.clear()
            ASCredentialIdentityStore.shared.removeAllCredentialIdentities { _, _ in call.resolve() }
        }
    }
}
