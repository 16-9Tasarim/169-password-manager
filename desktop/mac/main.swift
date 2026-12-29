import AppKit

// One small Mac helper:
//   (no known mode)  browser native messaging host (Chrome, Edge, Brave, Firefox start it themselves)
//   --front          name + bundle id of the app in front
//   --type           types a login or card into the app in front; values come from stdin
//   --clip           copies stdin, hidden from clipboard managers and from other Apple devices
// Secrets are never taken from the command line: other programs can read command lines.

func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value) { FileHandle.standardOutput.write(data) }
}

func frontApp() -> [String: Any] {
    let app = NSWorkspace.shared.frontmostApplication
    let name = app?.localizedName ?? ""
    return ["title": name, "process": name, "bundleId": app?.bundleIdentifier ?? "", "windowId": ""]
}

func key(_ code: CGKeyCode, _ text: String? = nil) {
    for down in [true, false] {
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else { continue }
        event.flags = [] // the shortcut's own keys may still be held
        if let text {
            let units = Array(text.utf16)
            event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        event.post(tap: .cghidEventTap)
        usleep(4000)
    }
}

func typeCredentials() -> [String: Any] {
    guard let input = try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()) as? [String: Any] else {
        return ["ok": false, "error": "invalid_input"]
    }
    guard CGPreflightPostEventAccess() else { return ["ok": false, "error": "mac_accessibility"] }
    // Only type into the app the user came from; never into whatever happened to come forward.
    let expected = input["bundleId"] as? String ?? ""
    func stillThere() -> Bool { expected.isEmpty || NSWorkspace.shared.frontmostApplication?.bundleIdentifier == expected }
    let user = input["username"] as? String ?? ""
    let pass = input["password"] as? String ?? ""
    // A card sends `fields` (number, expiry, CVV); a login is user name + password. Tab goes between them.
    let card = input["fields"] as? [String] ?? []
    let values = !card.isEmpty ? card : user.isEmpty ? [pass] : [user, pass]
    for (index, value) in values.enumerated() {
        if index > 0 { key(48); usleep(40000) }
        RunLoop.current.run(until: Date()) // refresh the front-app information
        guard stillThere() else { return ["ok": false, "error": "window_changed"] }
        value.forEach { key(0, String($0)) }
    }
    if input["submit"] as? Bool == true { usleep(40000); key(36) }
    return ["ok": true]
}

func copySecret(to board: NSPasteboard) -> [String: Any] {
    let text = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
    board.prepareForNewContents(with: .currentHostOnly)
    let item = NSPasteboardItem()
    item.setString(text, forType: .string)
    item.setString("", forType: .init("org.nspasteboard.ConcealedType"))
    item.setString("", forType: .init("org.nspasteboard.TransientType"))
    return ["ok": board.writeObjects([item]) && board.string(forType: .string) == text]
}

func readExactly(_ count: Int) -> Data? {
    var data = Data()
    while data.count < count {
        guard let part = try? FileHandle.standardInput.read(upToCount: count - data.count), !part.isEmpty else { return nil }
        data.append(part)
    }
    return data
}

// v1.2.61: «Uygulamayı aç» in the extension starts 169 when it is closed (same as desktop/native-host.cjs).
// Only the app this helper sits in is opened, never anything named by the browser.
func launchDesktopApp() -> [String: Any] {
    let helper = (Bundle.main.executableURL ?? URL(fileURLWithPath: CommandLine.arguments[0])).resolvingSymlinksInPath()
    let app = helper.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    guard app.pathExtension == "app", Bundle(url: app)?.bundleIdentifier == PM169Rpc.hostName else { return PM169Rpc.failure("launch_failed") }
    let done = DispatchSemaphore(value: 0)
    var opened = false
    NSWorkspace.shared.openApplication(at: app, configuration: NSWorkspace.OpenConfiguration()) { running, _ in
        opened = running != nil
        done.signal()
    }
    _ = done.wait(timeout: .now() + 10)
    return opened ? ["ok": true, "launched": true] : PM169Rpc.failure("launch_failed")
}

func runNativeHost() {
    while let header = readExactly(4) {
        let size = header.enumerated().reduce(0) { $0 | Int($1.element) << (8 * $1.offset) }
        var reply = PM169Rpc.failure("invalid_native_message_length")
        let valid = size > 0 && size <= 1024 * 1024
        if valid {
            guard let body = readExactly(size) else { return }
            if let message = try? JSONSerialization.jsonObject(with: body) as? [String: Any] {
                let done = DispatchSemaphore(value: 0)
                PM169Rpc.call(message) { reply = $0; done.signal() }
                if done.wait(timeout: .now() + 6) == .timedOut { reply = PM169Rpc.failure("desktop_timeout") }
                if message["action"] as? String == "launch-app", reply["ok"] as? Bool != true { reply = launchDesktopApp() }
            } else {
                reply = PM169Rpc.failure("invalid_message")
            }
        }
        guard let out = try? JSONSerialization.data(withJSONObject: reply) else { return }
        let n = UInt32(out.count)
        FileHandle.standardOutput.write(Data((0..<4).map { UInt8((n >> (8 * $0)) & 255) }) + out)
        if !valid { return }
    }
}

let args = CommandLine.arguments
switch args.dropFirst().first {
case "--front": emit(frontApp())
case "--type": emit(typeCredentials())
case "--clip": emit(copySecret(to: args.count > 2 ? NSPasteboard(name: .init(args[2])) : .general))
default: runNativeHost()
}
