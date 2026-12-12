# 伴侣协议

供 Daemon 和本地 WebView 共用的 TypeScript 包。需要安全上下文的 Web Crypto、Fetch 和 WebSocket。密钥存取、用户核对、授权撤销、业务校验和持久化收发队列由宿主负责。

## 设备和配对

通过 `loadDevice(store)` 连接平台的 `DeviceStore`，首次生成独立的 Ed25519 签名密钥、X25519 加密密钥和收件能力。`devicePublic(keys)` 仅包含公钥和投递地址。收件能力与私钥同等保护，切换到其他运营方时使用独立存储身份。入口只交给签名安装包内的可信页面，远端预览不能访问设备密钥。

1. 桌面调用 `startPairing(keys, relayUrl)` 展示 `qr`。二维码含一次性 32 字节 PSK，60 秒有效，仅供本地扫码。不要记录二维码、序列化会话或把它们发给服务。
2. 手机调用 `scanPairing(keys, qr, permissions)`，向扫码指定的服务投递 `first`。`read` 必需。批注 `review`、派活 `dispatch`、交付 `deliver` 各自单独申请。
3. 桌面 `respond(m1)`，手机 `confirm(m2)`，桌面 `verify(m3)`。入参均为收到的二进制密文。两端各自显示 `fingerprint`。拒绝、关闭或换码时调用 `cancel()` 并移除界面上的二维码。
4. 桌面用户核对 12 位十六进制指纹和权限后，显式调用 `approve(matchedFingerprint, version)`。持久化 `grant` 和待发 `packet` 后投递。手机用 `finish(m4)` 验签并保存授权。每次重授更新授权版本。撤销后立即停止使用旧授权，执行前重新检查本地的有效版本。

每包独立使用 RFC 9180 套件 `0x0020 / 0x0001 / 0x0002`。配对采用 PSK 模式，后续消息采用基础模式并在密文内验证 Ed25519 签名。签名、附加认证数据和握手摘要以按键排序的 UTF-8 JSON 编码，区分版本、套件、用途、方向和配对。M2 的 HPKE 导出值绑定完整握手摘要，双方各取 48 位核对。业务包还绑定授权签名，只有收件地址、分派阶段和必要的传输元数据在密文外。

## 收发

- `new RelayClient(relayUrl)` 接受 HTTPS 及其路径前缀，本机回环可用 HTTP。`send(packet)` 返回密文摘要。`watch(keys.inbox, wake)` 自动重连，返回取消订阅函数。启动、唤起和恢复前台时调用 `list(keys.inbox, after)`，每轮从零开始，以页尾 `seq` 继续。`read(keys.inbox, id)` 取回密文，`packetKind(data)` 只作分派。验证并持久化后再 `remove(keys.inbox, id)`。
- `sealMessage(keys, grant, message)` 和 `openMessage(keys, grant, data)` 负责双向加密、验签、权限和时效检查。只传当前有效的本地授权。手机发 `sync` 或附带 `permission` 的 `action`，桌面发 `snapshot`、`heartbeat` 或附带 `status` 的 `receipt`。每条都需要 `actionId` 和 JSON `payload`。桌面按真实操作检查权限、项目白名单和版本，不能把载荷直接当成本地命令。禁止把秘密输入和运行时高危授权放入离线队列。
- 手机先持久化意图为 `submitted`。桌面在受保护存储中用 `replayKey(grant, message)` 作唯一键，事务内登记动作，重复时复用已有结果。回执只在桌面落盘后发 `delivered`，执行成功后发 `executed`，拒绝时发 `rejected`。手机验签后用 `advanceStatus` 防止回执倒序。中继接受写入仅表示密文已存储。
- 大图通过 `sealObject(keys, grant, actionId, bytes)` 加密。先 `upload(packet)`，再把 `ref` 附入同一动作的签名消息内。收端 `download(keys.inbox, ref.id)` 后调用 `openObject(keys, grant, actionId, ref, data)` 验证并解密，保存后再 `removeObject(keys.inbox, ref.id)`。引用包含独立的 AES-256-GCM 密钥，必须随消息加密。
