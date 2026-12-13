# 自托管与无窗口运行

跨网审阅需要双方都能访问的密文投递服务。要让任务脱离桌面窗口运行，只需本机引擎。两者可以独立部署。

> [!WARNING]
> 只公开投递服务。开发电脑的引擎能读写工作区，必须留在回环地址。不要把它的 `/ws`、`/product`、`/mcp` 或监听端口反向代理到公网。

## 用 Docker Compose 运行中继

在服务器的仓库根目录执行以下命令。

```bash
cd packages/pica-relay
docker compose up -d --build
docker compose ps
curl -fsS "http://127.0.0.1:${PICA_RELAY_PORT:-8787}/health"
```

返回 `{"ok":true}` 表示 HTTP 正常。默认绑定宿主 `127.0.0.1:8787`。端口冲突时，启动前设置 `PICA_RELAY_PORT`。`mail` 卷挂载到 `/data`，保存 `relay.sqlite` 和 `objects/`。升级前停服备份整个卷，保留卷重建容器。`docker compose down -v` 会删除未送达内容。

## 直接运行 Node 24

也可从仓库根目录运行以下命令，为单个进程指定独立可写目录。与 Compose 二选一，避免共用端口或数据目录。

```bash
pnpm install --frozen-lockfile
PICA_RELAY_DATA="$HOME/.pica-relay" pnpm --filter @pica/relay start
```

## 配置 HTTPS 和 WSS

把以下配置放入已有有效证书的 Nginx HTTPS 站点。`proxy_pass` 末尾的斜杠去掉 `/sync/` 前缀。保留实际监听端口与请求头。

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

1. 保留 `Authorization` 和 `X-Pica-Expires-At`，在 CDN 和代理层关闭缓存与敏感请求日志。公网入口限制写入频率。`PICA_RELAY_ORIGINS` 使用逗号分隔的精确来源，默认 `https://localhost,capacitor://localhost`，HTTP 与 WebSocket 共用。
2. 用 `nginx -t` 检查配置，生效后把以 `/sync` 结尾的 HTTPS 地址设为 `PICA_RELAY_URL`，用 `curl -fsS "$PICA_RELAY_URL/health"` 核验。把同一地址填入桌面远程设置。按[手机指南](mobile.md)完成蜂窝回执，并在代理侧确认 `/sync/v1/wake` 升级成功。
3. 单封密文上限 256 KiB，单对象 16 MiB。单信箱最多 1024 项、128 MiB，全实例最多 65536 项、1 GiB。超过存储配额返回 `429`。内容最长保留 72 小时，到期即不可读，启动时和每分钟自动清理。重试相同密文不会续期。

## 自建 Android 更新源

只有自行分发 APK 才需要更新源。构建时将 `PICA_UPDATE_URL` 设为清单的 HTTPS 直链，每次发布递增 `PICA_VERSION_CODE`。按[原生构建说明](../../../packages/mobile/README.md)构建，用同一发布身份签名后再计算摘要。以下清单中的域名与摘要仅作示例。

```json
{
  "versionCode": 300,
  "versionName": "0.3.0",
  "apkUrl": "https://example.org/downloads/0.3.0/Pica-android.apk",
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "changelog": "Review invitations and check delivery receipts."
}
```

| latest.json 字段 | 要求 |
| --- | --- |
| `versionCode` | 正整数，大于已安装版本，与 APK 一致 |
| `versionName` | 与 APK 的版本名称完全一致 |
| `apkUrl` | 最终签名包的 HTTPS 直链，不重定向 |
| `sha256` | 对最终 APK 执行 `shasum -a 256` 得到的 64 位小写十六进制值 |
| `changelog` | 应用展示的纯文本说明 |

先上传 APK，下载核对摘要，再原子替换 `latest.json`。清单使用无重定向的 HTTPS 地址，并让 CDN 遵循下列缓存策略。用保留配对的旧版手机验证升级。若有问题，暂停分发，给已升级设备提供更高版本码的修复包。

```nginx
location = /downloads/android/latest.json {
    add_header Cache-Control "no-store" always;
    try_files $uri =404;
}
```

## 无窗口运行与 IPC

安装[命令行工具](quickstart.md#source)，把 `--headless` 放在首位。要使用默认 `~/.pica`，先从菜单退出应用再运行 `pica --headless`。需要与桌面并行时改用独立目录和系统分配的端口。

```bash
pica --headless --data-dir "$HOME/.pica-service" --port 0
```

自定义宿主可从仓库根目录 `pnpm build` 后，通过 Node `fork` 启动引擎，保留 IPC 通道。收到 `ready` 后，将 `port` 和 `token` 直接传给同次构建的 `client.mjs`。以下片段演示连接和释放顺序。

```typescript
import { fork } from "node:child_process";
import { connect } from "./packages/engine-adapter/dist/client.mjs";

const daemon = fork("./packages/engine-adapter/dist/bin.mjs", ["--port", "0"]);
daemon.once("message", async (ready: { type: string; port: number; token: string }) => {
  try {
    if (ready.type !== "ready") throw new Error("Unexpected IPC message");
    const client = await connect(ready);
    await client.close();
  } finally {
    daemon.kill("SIGTERM");
  }
});
```

| 凭据 | 保存和轮换 |
| --- | --- |
| 连接令牌 | 每次启动重新生成，只留在宿主内存，勿记录整条就绪消息。独立源码入口无 IPC 时由宿主通过 `PICA_DAEMON_TOKEN` 提供至少 32 字节随机数的无填充 base64url 编码。 |
| 目录密钥 | macOS 钥匙串保管。无钥匙串时通过 `--key-stdin` 输入恰好 32 字节原始密钥并关闭管道。同一目录重启须复用原密钥。 |
| 移动配对秘密与发布签名 | 分别由设备和发布方保管，不复制到中继。 |

## 停机与恢复清单

1. 取消订阅并 `close()` 客户端，向服务发 `SIGTERM` 或在前台按 `Ctrl+C`，等进程完全退出。
2. 备份完整数据目录，单独保管恢复凭据所需的密钥。恢复到原真实路径，核对目录权限。若提示占用，找到原进程并正常退出，保留锁文件和数据库。
3. 检查项目、最近线程、已确认章节和一组对照证据。密钥不符时保留原文件，核对真实路径与密钥来源。详见[独立运行说明](../../HEADLESS.md)和[数据边界](architecture.md)。
