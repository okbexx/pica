# 自托管与本机服务

代码、终端、模型和审批都在开发电脑上运行。桌面应用会自动管理本机服务。需要把它接到自己的宿主或进程管理器时，可以让服务单独运行。

**本机服务只监听回环地址。** 它能控制开发环境。请勿将其端口映射到公网，也不要把 `/ws`、`/mcp` 或 `/product` 配成公共反向代理入口。

## 为手机部署独立的投递服务

在有 Docker Compose 的服务器上，从仓库根目录进入投递服务目录。只需要这一个容器和一个持久卷。开发电脑和手机都主动向它发起连接。

```sh
cd packages/pica-relay
docker compose up -d --build
docker compose ps
curl -fsS "http://127.0.0.1:${PICA_RELAY_PORT:-8787}/health"
```

健康检查应返回 `{"ok":true}`。默认宿主端口为 `8787`，仅绑定回环地址。若端口已被占用，先 `export PICA_RELAY_PORT=18787` 再启动。容器将 `relay.sqlite` 和加密图片写入挂载在 `/data` 的 `mail` 卷。更新前备份此卷。`docker compose down` 保留卷，额外加 `-v` 会删除尚未送达的内容。

也可直接运行 Node.js 24 服务。先在仓库根目录执行 `pnpm install --frozen-lockfile`，再指定独立、可写的数据目录。

```sh
PICA_RELAY_DATA="$HOME/.pica-relay" pnpm --filter @pica/relay start
```

### 开放 HTTPS 和 WSS

让自己的反向代理使用有效的 HTTPS 证书，将专用域名的流量转到上述回环端口。要与网站共用域名，可将下面的配置放入已有的 HTTPS 站点。结尾斜杠会去掉 `/sync/` 前缀。将端口改为你实际配置的值。

```nginx
location /sync/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    client_max_body_size 16m;
    proxy_read_timeout 120s;
    proxy_buffering off;
    proxy_request_buffering off;
    proxy_cache off;
    access_log off;
}
```

以 `/sync` 结尾的 HTTPS 地址为例，将它保存到 `PICA_RELAY_URL`，运行 `curl -fsS "$PICA_RELAY_URL/health"`。在桌面远程设置中输入相同的地址。配对时检查两台设备上的短指纹，再确认项目与权限。健康检查只验证 HTTP，配对和收到真实回执才能同时检查 `/v1/wake` 的 WebSocket 升级和消息投递。

默认允许原生应用的 `https://localhost` 和 `capacitor://localhost` 来源。自定义应用来源时，用逗号分隔的完整来源列表设置 `PICA_RELAY_ORIGINS`。保留 `Authorization` 和 `X-Pica-Expires-At` 请求头，关闭代理和上游 CDN 的缓存与敏感请求日志。单条密文消息最大 256 KiB，单个加密对象最大 16 MiB。到期内容立即不可读，最长保留 72 小时。

投递服务持有密文、路由标识和过期信息。它可以观察网络地址、大小和传输时间，无法解密对话、截图和裁决。请勿把工作台数据目录、设备密钥或授权二维码复制到服务器。

## 为自己的 Android 包提供更新

配对地址和安装包更新地址彼此独立。自托管中继时，可继续使用原来的应用。只有自行分发 Android 版本才需要准备更新源。

1. 在构建环境中设置 `PICA_UPDATE_URL`，指向以 `/latest.json` 结尾的 HTTPS 直链。每次发版递增 `PICA_VERSION_CODE`，按[原生工程说明](../../../packages/mobile/README.md)构建，再用同一发布身份签名。
2. 将签名后的 APK 放到带版本号的下载目录，保留旧版本的文件。对最终文件执行 `shasum -a 256 Pica-android.apk`，从公网下载一次，再对照两个摘要。
3. 最后更新 `latest.json`。用 `Cache-Control: no-store` 返回清单，清单和安装包都要直接返回文件。安装包可使用 `application/vnd.android.package-archive`。

| 字段 | 值 |
| --- | --- |
| `versionCode` | 与 APK 一致且高于前版的整数 |
| `versionName` | 与 APK 中版本名完全一致的字符串 |
| `apkUrl` | 这个版本安装包的 HTTPS 直链 |
| `sha256` | 已签名 APK 的 64 位小写十六进制摘要 |
| `changelog` | 手机上展示的纯文本更新说明 |

先用保留旧版和测试配对的手机验证一次完整升级。若发现问题，暂停分发该版本。已经安装新版本的手机需要更高版本码的修复包。

## 无窗口启动

先按[快速开始](quickstart.md)安装依赖。在仓库根目录构建发行入口。

```sh
pnpm build
```

如果桌面应用正在运行，先从应用菜单退出。只关掉窗口会保留服务。下面的命令使用系统钥匙串和一次性连接令牌，可用于独立启动检查。

```sh
PICA_DAEMON_TOKEN="$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')" \
  node packages/engine-adapter/dist/bin.mjs --port 0
```

就绪后可以看到实际端口。使用 `Ctrl+C` 停止。要在同一台电脑同时运行两个实例，给第二个实例指定独立的 `--data-dir`，每个实例都使用 `--port 0`。

## 接入自己的宿主

启动子进程时保留 IPC 通道。宿主收到 `ready` 后，将端口和令牌直接传给同一构建产出的客户端。日志只需记录是否启动成功，避免保存就绪消息全文。

| 材料 | 如何保管 | 何时更换 |
| --- | --- | --- |
| 连接令牌 | 仅保存在当前宿主进程中 | 每次启动 |
| 目录密钥 | 系统钥匙串，或由受信宿主通过 `--key-stdin` 输入 32 字节原始密钥 | 使用同一数据目录时保留原密钥 |
| 项目与会话 | 默认在 `~/.pica`，按本机账户隔离 | 升级前先停止服务并备份目录 |

## 停机与恢复

先取消订阅、关闭客户端，再向本机服务发送 `SIGTERM` 并等待退出。备份完整数据目录，单独保管恢复凭据所需的密钥。目录指纹与实际路径绑定，恢复验证应使用原路径。

重启后检查项目列表、最近一条会话、已确认的产品书正文和一对截图。若出现目录占用，请先查找原实例。若出现密钥不匹配，请保留现有文件并核对路径和密钥来源。更多细节见[独立运行说明](../../HEADLESS.md)。
