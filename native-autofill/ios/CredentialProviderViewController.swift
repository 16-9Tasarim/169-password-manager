import AuthenticationServices
import UIKit

/// iOS Password AutoFill extension scaffold.
/// The containing app shares unlocked credentials through an App Group
/// after the vault is opened. This controller never stores the master password.
class CredentialProviderViewController: ASCredentialProviderViewController {
  override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
    let host = serviceIdentifiers.first?.identifier ?? ""
    let label = UILabel()
    label.text = "169 · \(host)"
    label.textAlignment = .center
    label.textColor = .white
    view.backgroundColor = UIColor(red: 0.07, green: 0.08, blue: 0.09, alpha: 1)
    label.frame = view.bounds
    label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(label)
  }

  override func provideCredentialWithoutUserInteraction(for credentialIdentity: ASPasswordCredentialIdentity) {
    extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userInteractionRequired.rawValue))
  }

  override func prepareInterfaceToProvideCredential(for credentialIdentity: ASPasswordCredentialIdentity) {
    prepareCredentialList(for: [credentialIdentity.serviceIdentifier])
  }
}
