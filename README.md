# Pica

[English](README.en.md)　·　[快速开始](docs/guide/zh/quickstart.md)　·　[工作流](docs/guide/zh/workflows.md)　·　[MCP](docs/guide/zh/mcp.md)　·　[架构](docs/guide/zh/architecture.md)　·　[更新记录](docs/guide/zh/changelog.md)

Pica 是一款开源桌面开发工作台。在一个项目里和模型改代码、逐行审阅变更、操作真实页面，再把确认过的产品行为留给下一次开发。

在仓库的 **Releases** 下载 Apple 芯片版 Mac 安装盘、Android APK 和 50 秒首发片。Mac 版采用本地临时签名，未经 Apple 公证，系统可能阻止打开。你也可以按下方步骤从源码启动。

[![Pica 工作台中的 Orbit 成员邀请改动与边界检查](docs/design/gallery/workspace.png)](docs/design/gallery/README.md)

**邀请链接过期后还能加入吗？** 以 Orbit 为例，把新邀请的有效期延长到 72 小时，同时保留旧链接的到期时间。沿画布检查创建与确认入口，在终端验证到期瞬间，再把边界条件写进产品书。[查看完整验收流程](docs/guide/zh/workflows.md)　·　[实机验收记录](docs/ENGINE-ACCEPTANCE.md#桌面与产品)

## 在本机启动

已在 Apple 芯片的 Mac 上验证。准备 Git、Node.js 24、pnpm 11 和 Xcode 命令行工具，在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm desktop:dev
```

第一次打开可以先点 **30 秒体验**。试着把相册按钮从「完成」改成「提交选片」，看看 Git 里变了哪一行，再按住 `Space` 回看。样例使用独立的临时项目，无需模型账号。

处理自己的代码时，选择 **打开项目**，再选 **新建线程**。在「系统设置 → 模型与 Provider」中选择已配置的实例和模型。模型请求使用相应服务的账号与额度。

## 从一次改动开始

1. **选中要改的位置。** 在「实时预览」打开项目页面，点「圈点批注」。把局部截图、页面元素和修改要求一起带回草稿。审阅代码时，也可以从 Diff 的某一行发起评论。
2. **看清改动。** 在同一场景和改动下，保存相同页面状态的改前、改后截图。对照出现后按住 `Space` 查看改前，松开回到改后。
3. **留下产品决定。** 进入「产品 → 画布」，主动点击「扫描生成初版」。在「文档」里审阅建议，确认或修订正文。后续代码有变动时，从产品菜单选择「核对源码变化」。

本地服务默认将数据保存在 `~/.pica`。模型会收到执行任务所需的上下文。选择外部分享时，文档会发送到你授权的连接器。首次使用可以从一个无敏感数据的小项目开始。

## 离开电脑后继续审阅

用手机扫描桌面设置里的限时二维码。核对两端指纹后，只授权这次需要的项目。手机长按截图可以查看改动前的同一位置。写下意见后，回执会告诉你电脑何时收到、何时执行。派活和交付各自需要额外授权。

[配对和升级](docs/guide/zh/mobile.md)　·　[Android 和 iOS 工程](packages/mobile/README.md)　·　[自托管密文中继](docs/guide/zh/self-hosting.md)

[![同一项目的创建、邀请、选片和提交回执四个真实场景](docs/design/gallery/canvas-live.png)](docs/design/gallery/README.md)

[查看实机图鉴，比较网页、命令行与手机审阅](docs/design/gallery/README.md)

## 验证与贡献

```sh
pnpm typecheck && pnpm test && pnpm build
```

`pnpm test` 核对引擎清单和产品库。`pnpm test:e2e` 单独启动隔离的本机服务和桌面窗口，并验证系统钥匙串。需要在桌面之外使用引擎，请看[自托管与本机服务](docs/guide/zh/self-hosting.md)。真实模型协作另有[实机验收步骤](docs/ENGINE-ACCEPTANCE.md)。发布前请检查[隐私与发布要求](docs/RELEASE-AUDIT.md)。

Pica 在 [T3 Code 引擎](vendor/t3-engine/UPSTREAM_SYNC.md)上构建。原始代码采用 [MIT 许可](LICENSE)，第三方代码与素材请见[来源和署名](NOTICE.md)。
