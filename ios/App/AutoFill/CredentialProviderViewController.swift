import AuthenticationServices
import LocalAuthentication
import UIKit

/// Fills logins into other apps and sites and catches changed passwords. Nothing is shown or filled before Face ID / Touch ID.
@objc(CredentialProviderViewController)
class CredentialProviderViewController: ASCredentialProviderViewController, UITableViewDataSource, UITableViewDelegate, UISearchBarDelegate {
    private let turkish = Locale.preferredLanguages.first?.hasPrefix("tr") ?? true
    private let table = UITableView(frame: .zero, style: .insetGrouped)
    private let message = UILabel()
    private var all: [AutofillLogin] = []
    private var here: [AutofillLogin] = []
    private var other: [AutofillLogin] = []
    private var page = ""
    private var shown = false
    private var afterShow: (() -> Void)?

    private func t(_ tr: String, _ en: String) -> String { turkish ? tr : en }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        shown = true
        afterShow?()
        afterShow = nil
    }

    private func whenShown(_ run: @escaping () -> Void) {
        if shown { run() } else { afterShow = run }
    }

    // MARK: list

    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
        page = serviceIdentifiers.first.map(AutofillStore.host) ?? ""
        let pages = serviceIdentifiers.map(AutofillStore.host)
        buildList()
        whenShown { [weak self] in
            self?.unlock { logins in
                guard let self else { return }
                self.all = logins.map(\.login).sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
                self.here = self.all.filter { login in pages.contains { AutofillStore.matches($0, login.hosts) } }
                self.filter("")
            }
        }
    }

    private func bar(_ title: String) {
        view.backgroundColor = .systemGroupedBackground
        let bar = UINavigationBar()
        let item = UINavigationItem(title: title)
        item.leftBarButtonItem = UIBarButtonItem(title: t("Vazgeç", "Cancel"), style: .plain, target: self, action: #selector(cancel))
        bar.items = [item]
        bar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bar)
        message.numberOfLines = 0
        message.textAlignment = .center
        message.textColor = .secondaryLabel
        message.font = .preferredFont(forTextStyle: .body)
        message.adjustsFontForContentSizeCategory = true
        message.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(message)
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            message.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -40),
            message.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 32),
            message.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -32)
        ])
    }

    private func buildList() {
        bar("169 Password Manager")
        let search = UISearchBar()
        search.placeholder = t("Ara", "Search")
        search.delegate = self
        search.searchBarStyle = .minimal
        search.translatesAutoresizingMaskIntoConstraints = false
        table.dataSource = self
        table.delegate = self
        table.isHidden = true
        table.keyboardDismissMode = .onDrag
        table.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(search)
        view.insertSubview(table, belowSubview: message)
        NSLayoutConstraint.activate([
            search.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 44),
            search.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 8),
            search.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -8),
            table.topAnchor.constraint(equalTo: search.bottomAnchor),
            table.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            table.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            table.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
    }

    private func filter(_ text: String) {
        let word = text.lowercased()
        let hit = { (login: AutofillLogin) in
            word.isEmpty || login.name.lowercased().contains(word) || login.user.lowercased().contains(word) || login.hosts.contains { $0.contains(word) }
        }
        let first = all.filter { login in here.contains { $0.id == login.id } }
        here = word.isEmpty ? first : here
        other = all.filter { login in hit(login) && !here.contains { $0.id == login.id } }
        table.isHidden = all.isEmpty
        message.text = all.isEmpty ? t("Burada doldurulacak kayıt yok. 169 PM'i açıp kasanın kilidini bir kez aç.", "Nothing to fill yet. Open 169 PM and unlock your vault once.") : ""
        table.reloadData()
    }

    func searchBar(_ searchBar: UISearchBar, textDidChange searchText: String) { filter(searchText) }
    func numberOfSections(in tableView: UITableView) -> Int { 2 }
    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { section == 0 ? here.count : other.count }
    func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        if section == 0 { return here.isEmpty ? nil : page }
        return other.isEmpty ? nil : t("Diğer kayıtlar", "Other logins")
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "login") ?? UITableViewCell(style: .subtitle, reuseIdentifier: "login")
        let login = indexPath.section == 0 ? here[indexPath.row] : other[indexPath.row]
        cell.textLabel?.text = login.name.isEmpty ? login.hosts.first : login.name
        cell.detailTextLabel?.text = login.user
        cell.detailTextLabel?.textColor = .secondaryLabel
        return cell
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        let login = indexPath.section == 0 ? here[indexPath.row] : other[indexPath.row]
        // Filling a record on a site it was not saved for is how phishing works: ask first.
        if indexPath.section == 1, !page.isEmpty {
            let ask = UIAlertController(title: page, message: t("Bu kayıt bu site için kaydedilmemiş. Yine de doldurulsun mu?", "This login was not saved for this site. Fill it anyway?"), preferredStyle: .alert)
            ask.addAction(UIAlertAction(title: t("Vazgeç", "Cancel"), style: .cancel))
            ask.addAction(UIAlertAction(title: t("Doldur", "Fill"), style: .default) { [weak self] _ in self?.fill(login) })
            present(ask, animated: true)
        } else { fill(login) }
    }

    private func fill(_ login: AutofillLogin) {
        extensionContext.completeRequest(withSelectedCredential: ASPasswordCredential(user: login.user, password: login.pass), completionHandler: nil)
    }

    // MARK: keyboard suggestion

    override func provideCredentialWithoutUserInteraction(for credentialRequest: ASCredentialRequest) {
        fail(.userInteractionRequired)
    }

    override func prepareInterfaceToProvideCredential(for credentialRequest: ASCredentialRequest) {
        bar("169 Password Manager")
        let record = credentialRequest.credentialIdentity.recordIdentifier ?? ""
        whenShown { [weak self] in
            self?.unlock { logins in
                if let hit = logins.first(where: { $0.account + "|" + $0.login.id == record }) { self?.fill(hit.login) } else { self?.fail(.credentialIdentityNotFound) }
            }
        }
    }

    // MARK: settings

    override func prepareInterfaceForExtensionConfiguration() {
        bar("169 Password Manager")
        message.text = t("Otomatik doldurma açıldı. Şimdi 169 PM'i aç ve kasanın kilidini bir kez aç.", "AutoFill is on. Now open 169 PM and unlock your vault once.")
    }

    // MARK: caught passwords (iOS 26.2 and later)

    @available(iOSApplicationExtension 26.2, *)
    private func caught(_ request: ASSavePasswordRequest) -> (host: String, verdict: AutofillStore.Verdict) {
        let host = AutofillStore.host(request.serviceIdentifier)
        return (host, AutofillStore.verdict(host: host, user: request.credential.user, pass: request.credential.password))
    }

    @available(iOSApplicationExtension 26.2, *)
    private func keep(_ request: ASSavePasswordRequest, _ host: String, _ verdict: AutofillStore.Verdict) {
        var account = "", item = ""
        if case let .changed(a, i, _) = verdict { account = a; item = i }
        let ok = AutofillStore.keep(AutofillCaught(host: host, title: request.title ?? host, user: request.credential.user, pass: request.credential.password, account: account, item: item, at: Date().timeIntervalSince1970))
        if ok { extensionContext.completeSavePasswordRequest(completionHandler: nil) } else { fail(.failed) }
    }

    @available(iOSApplicationExtension 26.2, *)
    override func performWithoutUserInteractionIfPossible(savePasswordRequest: ASSavePasswordRequest) {
        let (host, verdict) = caught(savePasswordRequest)
        if savePasswordRequest.event == .generatedPasswordFilled { return extensionContext.completeSavePasswordRequest(completionHandler: nil) }
        if case .same = verdict { return extensionContext.completeSavePasswordRequest(completionHandler: nil) }
        if savePasswordRequest.event == .userInitiated { return keep(savePasswordRequest, host, verdict) }
        fail(.userInteractionRequired)
    }

    @available(iOSApplicationExtension 26.2, *)
    override func prepareInterface(for savePasswordRequest: ASSavePasswordRequest) {
        let (host, verdict) = caught(savePasswordRequest)
        bar("169 Password Manager")
        var title = t("Bu giriş 169 PM'e kaydedilsin mi?", "Save this login to 169 PM?")
        var action = t("Kaydet", "Save")
        if case let .changed(_, _, name) = verdict {
            title = t("Şifre değişti. \(name) kaydı güncellensin mi?", "Password changed. Update \(name)?")
            action = t("Güncelle", "Update")
        }
        message.textColor = .label
        message.text = title + "\n\n" + host + "\n" + savePasswordRequest.credential.user
        let button = UIButton(configuration: .filled(), primaryAction: UIAction(title: action) { [weak self] _ in self?.keep(savePasswordRequest, host, verdict) })
        button.tintColor = UIColor(red: 0.02, green: 0.47, blue: 0.34, alpha: 1)
        button.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(button)
        NSLayoutConstraint.activate([
            button.topAnchor.constraint(equalTo: message.bottomAnchor, constant: 24),
            button.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            button.widthAnchor.constraint(greaterThanOrEqualToConstant: 200),
            button.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
    }

    // MARK: Face ID

    private func unlock(_ done: @escaping ([(account: String, login: AutofillLogin)]) -> Void) {
        let context = LAContext()
        context.localizedFallbackTitle = ""
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: t("Şifreni doldurmak için", "To fill your password")) { [weak self] ok, _ in
            let logins = ok ? AutofillStore.read(context: context) : []
            DispatchQueue.main.async {
                if ok { done(logins) } else { self?.fail(.userCanceled) }
            }
        }
    }

    @objc private func cancel() { fail(.userCanceled) }

    private func fail(_ code: ASExtensionError.Code) {
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: code.rawValue))
    }
}
