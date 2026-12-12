# Pica 密文中继

在本目录执行 `docker compose up -d --build`。单个 Node 24 进程把信箱写入 SQLite，大图密文写入同一持久卷的 `objects/`。用 `docker compose ps` 查看健康状态。升级时保留 `mail` 卷，同一数据目录只运行一个实例。

Compose 只向宿主回环地址发布端口。把公网 HTTPS 地址交给桌面设置或部署环境，反向代理将同一前缀下的 `/v1/` 转发到该端口并去掉前缀。允许至少 16 MiB 的请求体，为 `/v1/wake` 开启 WebSocket 升级，空闲超时大于 50 秒。关闭缓存、请求体缓冲到磁盘、访问日志和授权头记录。`GET /health` 返回健康状态。

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `PICA_RELAY_PORT` | `8787` | Compose 宿主端口，或直接运行时的监听端口 |
| `PICA_RELAY_ORIGINS` | `https://localhost,capacitor://localhost` | 精确允许的本地 WebView 来源，逗号分隔，HTTP 与 WebSocket 共用 |
| `PICA_RELAY_HOST` | 回环地址 | 独立运行时的监听地址，容器内已设为所有接口 |
| `PICA_RELAY_DATA` | `./data` | 独立运行时的私有数据目录，容器内固定为 `/data` |

脱离工作区也能在包目录用 Node 24 运行，安装命令为 `corepack pnpm@11.10.0 install --prod --ignore-scripts --no-frozen-lockfile`，启动命令为 `node src/main.ts`。

## 数据与权限

发送方用收件地址投递。地址是随机 32 字节收件能力的 SHA-256 摘要。只有持有原始能力的客户端能列出、读取、删除或订阅该信箱。地址、能力和内容摘要均使用无填充 base64url。WebView 来源检查与收件鉴权分开，无 `Origin` 的原生客户端同样需要收件能力。

客户端在本地完成签名和加解密。中继能看到路由、流量大小、网络地址和时间，不能读取正常客户端的项目、图片、授权或回执。服务不提供账号和写入方身份认证，持有投递地址即可发包。公网入口按部署环境限制写入频率。收件端只信任已配对设备签名的有效内容。

- `POST /v1/messages/{mailbox}` 和 `POST /v1/objects/{mailbox}` 接收 `application/octet-stream`，返回 `{ id }`。同信箱、同类、同一份密文仅存一份，重试不续期。`X-Pica-Expires-At` 可指定更早的 Unix 毫秒截止时间。
- `GET /v1/messages?after=0` 按递增序号返回至多 64 个 `{ seq, id, expiresAt }`。`GET` 或 `DELETE /v1/{messages|objects}/{id}` 读取或移除密文。上述收件接口使用 `Authorization: Bearer <收件能力>`。先在本地验签落盘，再删除远端副本。
- `WSS /v1/wake` 首个文本帧传入收件能力。订阅成功和消息入库后仅收到 `wake`，由客户端主动拉取。断线重连再次从头检查未删除的信件。
- 单封密文上限 256 KiB，单对象上限 16 MiB。每信箱合计最多 1024 项、128 MiB，全实例合计最多 65536 项、1 GiB。超过存储配额返回 `429`。磁盘另需预留索引、事务日志与文件系统开销。
- 最长保留 72 小时。列出、读取、删除均实时排除过期项。启动时和每分钟清除过期项，启动时也清理上次异常退出遗留的无索引对象。

## 其他运行环境

`src/transport.ts` 仅使用 Web API，导出 `createHandler`、`RelayStore`、`address` 和 `allowedOrigin`。在 Workers 中可复用 HTTP 处理器，以 Durable Object 串行处理同信箱的配额、序号、过期索引和订阅，以 R2 保存对象。实现 `RelayStore` 时仍须在读取时判定过期，并在定时清理时删除对象。WebSocket 由运行环境接管，首帧通过 `address` 得到订阅地址。此包提供 Node 部署和共享契约。
