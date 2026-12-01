import CryptoKit
import Foundation

/// U, the phone's Secure Enclave P-256 key: it never leaves this phone and signs with no prompt, only while the phone
/// is unlocked. Face ID is asked once, when pairing (D20), not by the key.
enum Enclave {
    private static let name = "u.silent"
    /// U as it was before D20, behind Face ID at every use (`biometryCurrentSet`), which can't be lifted in place: kept
    /// only so a Mac still holding it can be handed the new U once.
    private static let old = "u"

    /// U's public key (SEC1, uncompressed), made on first use.
    static func publicKey() throws -> Data {
        try key().publicKey.x963Representation
    }

    /// Signs `label ‖ data` (ECDSA P-256, SHA-256) as raw r‖s.
    static func sign(_ label: String, _ data: Data) throws -> Data {
        try key().signature(for: Data(label.utf8) + data).rawRepresentation
    }

    /// The old U's signature (Face ID, by its own access control), or nil when this phone has no old U.
    static func signOld(_ label: String, _ data: Data) throws -> Data? {
        guard let sealed = try Keys.get(old) else { return nil }
        return try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: sealed).signature(for: Data(label.utf8) + data).rawRepresentation
    }

    private static func key() throws -> SecureEnclave.P256.Signing.PrivateKey {
        if let sealed = try Keys.get(name) { return try .init(dataRepresentation: sealed) }
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage], &error)
        else { throw error!.takeRetainedValue() as Error }
        let key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access)
        try Keys.put(name, key.dataRepresentation)
        return key
    }
}
