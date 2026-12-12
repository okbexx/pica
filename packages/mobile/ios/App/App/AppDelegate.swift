import UIKit
import UserNotifications
import Capacitor

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var registration: CAPPluginCall?

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        registration?.resolve(["token": token.map { String(format: "%02x", $0) }.joined()])
        registration = nil
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        registration?.reject("无法开启通知，请稍后重试")
        registration = nil
    }

    // 只接受空的后台唤醒。通知文本由本机生成，打开应用后再拉取并解密。
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
                     fetchCompletionHandler finish: @escaping (UIBackgroundFetchResult) -> Void) {
        guard application.applicationState == .background,
              let aps = userInfo["aps"] as? [String: Any], aps["content-available"] as? Int == 1,
              aps["alert"] == nil else { finish(.noData); return }
        let content = UNMutableNotificationContent()
        content.body = "打开 Pica 查看更新"
        let request = UNNotificationRequest(identifier: "pica", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in finish(error == nil ? .newData : .failed) }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
}

final class PicaViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PicaPlugin())
    }
}
