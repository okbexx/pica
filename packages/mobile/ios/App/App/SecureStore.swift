import Foundation
import Security
import CryptoKit
import Capacitor

final class SecureStore {
    private enum Failure: Error { case invalid }
    private var cached: SymmetricKey?

    private func key() throws -> SymmetricKey {
        if let cached { return cached }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "org.pica.companion",
            kSecAttrAccount as String: "storage"
        ]
        var result: CFTypeRef?
        var read = query
        read[kSecReturnData as String] = true
        let status = SecItemCopyMatching(read as CFDictionary, &result)
        let secret: SymmetricKey
        if status == errSecItemNotFound {
            secret = SymmetricKey(size: .bits256)
            var create = query
            create[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            create[kSecValueData as String] = secret.withUnsafeBytes { Data($0) }
            guard SecItemAdd(create as CFDictionary, nil) == errSecSuccess else { throw Failure.invalid }
        } else {
            guard status == errSecSuccess, let data = result as? Data else { throw Failure.invalid }
            secret = SymmetricKey(data: data)
        }
        cached = secret
        return secret
    }

    private func directory() throws -> URL {
        let manager = FileManager.default
        let support = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        var folder = support.appendingPathComponent("companion", isDirectory: true)
        if !manager.fileExists(atPath: folder.path) {
            try manager.createDirectory(at: folder, withIntermediateDirectories: true)
            var attributes = URLResourceValues()
            attributes.isExcludedFromBackup = true
            try folder.setResourceValues(attributes)
        }
        return folder
    }

    private func prefix(_ call: CAPPluginCall) throws -> String {
        guard let name = call.getString("key") else { throw Failure.invalid }
        return SHA256.hash(data: Data(name.utf8)).map { String(format: "%02x", $0) }.joined() + "."
    }

    private func file(_ call: CAPPluginCall) throws -> URL {
        guard let part = call.getString("part"),
              part.range(of: #"^(index|[a-f0-9-]{36}\.[0-9]+)$"#, options: .regularExpression) != nil else { throw Failure.invalid }
        return try directory().appendingPathComponent(prefix(call) + part)
    }

    func get(_ call: CAPPluginCall) throws -> String? {
        let url = try file(call)
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let box = try AES.GCM.SealedBox(combined: Data(contentsOf: url))
        let data = try AES.GCM.open(box, using: key(), authenticating: Data(url.lastPathComponent.utf8))
        return String(decoding: data, as: UTF8.self)
    }

    func set(_ call: CAPPluginCall) throws {
        let url = try file(call)
        guard let value = call.getString("value"),
              let bytes = try AES.GCM.seal(Data(value.utf8), using: key(), authenticating: Data(url.lastPathComponent.utf8)).combined
        else { throw Failure.invalid }
        try bytes.write(to: url, options: [.atomic, .completeFileProtection])
    }

    func remove(_ call: CAPPluginCall) throws {
        let prefix = try prefix(call)
        let keep = call.getString("keep")
        let files = try FileManager.default.contentsOfDirectory(at: directory(), includingPropertiesForKeys: nil)
        for url in files where url.lastPathComponent.hasPrefix(prefix) {
            if let keep, url.lastPathComponent == prefix + "index" || url.lastPathComponent.hasPrefix(prefix + keep + ".") { continue }
            try FileManager.default.removeItem(at: url)
        }
    }
}
