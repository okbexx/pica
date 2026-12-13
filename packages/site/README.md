# Pica 官网与文档

在仓库根目录安装依赖，运行 `pnpm site:build`。构建读取桌面和手机的版本号、[中英文指南](../../docs/guide/)与现有分发文件，输出 `packages/site/dist/`。用静态服务器把这个目录作为站点根。目录页需要默认加载 `index.html`，复制命令和摘要需要 HTTPS 或本机安全上下文。

普通构建允许只阅读文档和试用已有资源。正式构建使用 `pnpm site:release`，需要能执行 `ffprobe`。两条命令都会重建输出目录。请将源素材放在下表指定的位置。

| 位置 | 内容 |
| --- | --- |
| `docs/guide/zh/` 和 `docs/guide/en/` | 六篇对应的 Markdown，各自生成章节目录和全文搜索索引 |
| `docs/design/gallery/` | [构建清单](assets.mjs)列出的 18 张实机 PNG，包含同一帧的逐行差异与命令审批两张特写，生成全尺寸无损 WebP 和窄屏 AVIF |
| `release/` | `Pica-mac-arm64.dmg`、`Pica-android.apk`、`latest.json`、`Pica-launch.mp4`、`Pica-web.mp4`、`Pica-poster.webp` |

两份影片需为 45 至 60 秒，高清版为 1920 × 1080、60 fps。按住回看的两张图要同尺寸、同一机位。发布时逐张核对实景，检查[画面与分发包的隐私要求](../../docs/RELEASE-AUDIT.md)。

## 首页交互

首屏的 [P 标志渲染图](mark.webp) 从几何标志轮廓建模，跟随指针轻微偏转。点击播放后，播放器读取发布海报和影片。[演示内容](stages.mjs)与[交互行为](stages.js)使用独立的网页示例。批注、模拟命令、产品书修订和手机回执只在当前页面生效，刷新即重置。演示无需模型或用户凭据。

## 部署参数

这些参数会出现在生成的公开页面或下载链接里。只传公开地址。

| 参数 | 用途 |
| --- | --- |
| `PICA_PUBLIC_URL` | HTTPS 网站根地址，用于规范链接、分享预览与更新清单核对 |
| `PICA_REPOSITORY_URL` | 公开仓库地址，配置后显示 GitHub 入口和文档源码链接 |
| `PICA_RELAY_URL` | 手机配对使用的 HTTPS 中继地址，可含反向代理的路径前缀 |
| `PICA_UPDATE_URL` | 生成 Android 包时使用的 HTTPS 清单地址 |
| `PICA_VERSION_CODE` | Android 版本码，须与安装包和更新清单一致 |
| `PICA_DOWNLOAD_ROOT` | 以 `/` 开头的站内下载目录，默认为 `/downloads` |

## 上线核对

1. 从站点根目录、`/en/`、`/download/` 和 `/en/download/` 分别进入。核对安装要求、版本、签名说明与下载文件的实际摘要。
2. 打开 `/docs/zh/quickstart/`，切换英文，确认仍处在同一篇。按 `⌘K` 或 `Ctrl K` 搜索一段正文，回车应定位到对应小节。
3. 首屏点播轻量片，验证静音、进度跳转和全屏。让静态服务支持字节范围请求，便于拖动播放。用手指或空格按住对照，松开应恢复改后状态。
4. 版本目录中的安装包保持不可变。`latest.json` 使用 `Cache-Control: no-store`。从外网重新下载并核对 `assets.json` 中的摘要，最后使用上一版 Android 应用走完[系统更新](../../docs/guide/zh/self-hosting.md)。
