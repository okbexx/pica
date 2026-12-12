import Capacitor
import UIKit
import UserNotifications
import WebKit

@objc(PicaPlugin)
final class PicaPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PicaPlugin"
    let jsName = "Pica"
    let pluginMethods: [CAPPluginMethod] = ["get", "set", "remove", "scan", "enableNotifications"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let store = SecureStore()
    private let io = DispatchQueue(label: "org.pica.companion.storage")
    private var scanner: QRScanner?

    override func shouldOverrideLoad(_ action: WKNavigationAction) -> NSNumber? {
        guard let url = action.request.url, action.targetFrame?.isMainFrame == true,
              url.scheme == "capacitor", url.host == "localhost", url.port == nil,
              ["", "/", "/index.html"].contains(url.path) else { return true }
        return false
    }

    @objc func get(_ call: CAPPluginCall) {
        io.async {
            do {
                if let value = try self.store.get(call) { call.resolve(["value": value]) }
                else { call.resolve([:]) }
            } catch { call.reject("无法读取本机数据") }
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        io.async {
            do {
                try self.store.set(call)
                call.resolve()
            } catch { call.reject("无法保存本机数据") }
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        io.async {
            do {
                try self.store.remove(call)
                call.resolve()
            } catch { call.reject("无法清除本机数据") }
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            guard let owner = self.bridge?.viewController, self.scanner == nil else {
                call.reject("请先完成当前扫码")
                return
            }
            self.scanner = QRScanner { [weak self] value, error in
                self?.scanner = nil
                if let error { call.reject(error) }
                else if let value { call.resolve(["value": value]) }
                else { call.resolve([:]) }
            }
            self.scanner?.present(on: owner)
        }
    }

    @objc func enableNotifications(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { granted, _ in
            DispatchQueue.main.async {
                guard granted, let app = UIApplication.shared.delegate as? AppDelegate, app.registration == nil else {
                    call.reject("请在系统设置中允许通知")
                    return
                }
                app.registration = call
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }
}
