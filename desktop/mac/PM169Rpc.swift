import CryptoKit
import Foundation

/// Signed request to the running desktop app (same protocol as desktop/native-host.cjs).
/// Shared by the browser native host and the Safari extension.
enum PM169Rpc {
    static let hostName = "com.onaltiyadokuz.passwordmanager"

    /// The real home folder, also inside the Safari extension's sandbox.
    static var home: String {
        if let pw = getpwuid(getuid()), let dir = pw.pointee.pw_dir { return String(cString: dir) }
        return NSHomeDirectory()
    }

    static func config() -> (port: Int, secret: String)? {
        for folder in ["169 Password Manager", "sixteen-nine-password-manager"] {
            let path = "\(home)/Library/Application Support/\(folder)/native-ipc.json"
            guard let data = FileManager.default.contents(atPath: path),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let port = json["port"] as? Int, port > 0, port < 65536,
                  let secret = json["secret"] as? String, secret.count >= 32 else { continue }
            return (port, secret)
        }
        return nil
    }

    static func failure(_ code: String) -> [String: Any] { ["ok": false, "error": code, "host": hostName] }

    static func call(_ message: [String: Any], completion: @escaping ([String: Any]) -> Void) {
        let config = Self.config()
        if message["type"] as? String == "ping" {
            return completion(["ok": true, "host": hostName, "protocol": 2, "running": config != nil])
        }
        guard let config else { return completion(failure("desktop_not_running")) }
        guard let body = try? JSONSerialization.data(withJSONObject: message),
              let text = String(data: body, encoding: .utf8),
              let url = URL(string: "http://127.0.0.1:\(config.port)/native-rpc") else {
            return completion(failure("invalid_message"))
        }
        let ts = String(Int64(Date().timeIntervalSince1970 * 1000))
        let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "")
        let mac = HMAC<SHA256>.authenticationCode(
            for: Data("\(ts)|\(nonce)|\(text)".utf8),
            using: SymmetricKey(data: Data(config.secret.utf8)))
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 4)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "content-type")
        request.setValue(ts, forHTTPHeaderField: "x-pm169-ts")
        request.setValue(nonce, forHTTPHeaderField: "x-pm169-nonce")
        request.setValue(mac.map { String(format: "%02x", $0) }.joined(), forHTTPHeaderField: "x-pm169-sig")
        let options = URLSessionConfiguration.ephemeral
        options.connectionProxyDictionary = [:] // never send this through a proxy
        let session = URLSession(configuration: options)
        session.dataTask(with: request) { data, _, error in
            if error != nil { return completion(failure("desktop_unreachable")) }
            guard let data, let reply = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                return completion(failure("invalid_desktop_response"))
            }
            completion(reply)
        }.resume()
        session.finishTasksAndInvalidate()
    }
}
