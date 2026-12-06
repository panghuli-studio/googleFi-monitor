import Foundation
import Security
import CryptoKit

let args = CommandLine.arguments
guard args.count == 4 else { fatalError("Expected certificate SHA1, password file, output P12") }
let password = try String(contentsOfFile: args[2], encoding: .utf8).trimmingCharacters(in: .newlines)
var result: CFTypeRef?
let query: [String: Any] = [kSecClass as String: kSecClassIdentity,
                          kSecReturnRef as String: true, kSecMatchLimit as String: kSecMatchLimitAll]
let status = SecItemCopyMatching(query as CFDictionary, &result)
guard status == errSecSuccess, let identities = result as? [SecIdentity] else {
    fatalError("Cannot read signing identities: \(status)")
}
let identity = identities.first { identity in
    var certificate: SecCertificate?
    guard SecIdentityCopyCertificate(identity, &certificate) == errSecSuccess, let certificate else { return false }
    let fingerprint = Insecure.SHA1.hash(data: SecCertificateCopyData(certificate) as Data)
        .map { String(format: "%02X", $0) }.joined()
    return fingerprint == args[1].uppercased()
}
guard let identity else { fatalError("Requested signing identity not found") }
var parameters = SecItemImportExportKeyParameters()
parameters.version = UInt32(SEC_KEY_IMPORT_EXPORT_PARAMS_VERSION)
parameters.passphrase = Unmanaged.passUnretained(password as CFString)
var data: CFData?
let exportStatus = SecItemExport(identity, .formatPKCS12, [], &parameters, &data)
guard exportStatus == errSecSuccess, let data else {
    fputs("Signing export failed: \(exportStatus)\n", stderr)
    exit(1)
}
FileManager.default.createFile(atPath: args[3], contents: data as Data, attributes: [.posixPermissions: 0o600])
print("Exported only the requested signing identity")
