# Pica 移动伴侣

Android 和 iOS 的应用标识均为 `org.pica.companion`。两个工程只使用随安装包分发的前端资源。请从仓库根目录使用 Node 24 与工作区指定的 pnpm 安装依赖。`pnpm --filter @pica/mobile build` 只生成内置资源，原生构建命令会自动执行这一步。

## Android

使用 JDK 17。将 `ANDROID_HOME` 指向已安装平台 36 和 Build Tools 36.0.0 的 Android SDK。项目自带 Gradle Wrapper。最低系统为 Android 9，手机需要支持 Web Crypto 的现代系统 WebView。

```sh
pnpm --filter @pica/mobile android
```

输出为 `android/app/build/outputs/apk/release/app-release-unsigned.apk`，脚本会执行 `zipalign` 校验。构建不需要签名密钥。分发前请使用自己的发布身份签名，并对最终签名文件计算 SHA-256。后续升级须沿用同一签名。

- `PICA_VERSION_CODE` 默认 `300`。构建升级验证前版可设为 `299`。两次构建的产物位于同一路径，请先另存前版。
- `PICA_UPDATE_URL` 为 HTTPS 的 `latest.json` 完整地址，未设置时关闭检查。应用启动会检查新版本，安装必须由用户发起并在系统安装器中确认。
- 清单包含整数 `versionCode`、字符串 `versionName`、`apkUrl`、`sha256` 和 `changelog`。使用最终签名包的 64 位小写十六进制摘要，清单与 APK 均使用无重定向的 HTTPS 直链。安装前核对摘要、应用标识、当前签名证书集合、版本名和递增版本码。

## iOS

使用 Xcode、CocoaPods 及 iOS 16 或更高版本的模拟器 SDK。

```sh
pnpm --filter @pica/mobile ios
```

脚本安装本地 Pods 并构建 `ios/build/Build/Products/Debug-iphonesimulator/App.app`。真机和归档使用 `ios/App/App.xcworkspace`，在 Xcode 中选择自己的签名团队。包含推送能力的签名需要有对应权限的描述文件。仅本机自签且无需推送时，可将构建设置 `CODE_SIGN_ENTITLEMENTS` 留空。

iOS 通知须由用户主动授权。`enableNotifications()` 返回当前安装的 APNs 令牌，由受信的通知登记服务使用。发送服务需使用 APNs 后台通知，载荷仅包含 `{"aps":{"content-available":1}}`。应用在后台收到唤醒后使用本机固定文案，打开应用时再获取并解密内容。通知服务和签名凭据由分发方配置。

## 原生接口

`src/native.ts` 提供扫码、加密存储、前后台、网络、返回键、版本和升级接口。扫码只使用相机或系统选择的单张图片，调用方应将返回值直接交给配对流程。不要把扫码内容、设备秘密或通知令牌写入日志。Android 由原生视图处理系统栏和键盘区域，iOS 使用 `env(safe-area-inset-*)` 预留安全区。
