# 构建 Apple silicon 安装盘

在 Apple silicon Mac 上使用仓库 `.node-version` 指定的 Node 和根清单指定的 pnpm。需要 Xcode 命令行工具、macOS 14 或更高版本 SDK 和系统磁盘映像工具。安装目标为 macOS 13 或更高版本。

```sh
pnpm install --frozen-lockfile
pnpm desktop:mac
(cd release && shasum -a 256 -c Pica-mac-arm64.dmg.sha256)
```

命令依次构建引擎、桌面和工作台，写出同一次签名的 `release/Pica.app`、`release/Pica-mac-arm64.dmg` 与对应的 `.sha256`。安装盘包含 `Pica.app` 和应用程序目录快捷方式。拖入后可从启动台打开，也可直接用[包内命令](../../../docs/HEADLESS.md)启动独立服务。

## 构建输入

| 环境变量 | 用途 |
| --- | --- |
| `PICA_RELAY_URL` | 写入桌面与命令行的默认远程服务地址。使用公开 HTTPS 地址，不带账号、参数或片段。留空时在高级设置中配置。 |
| `PICA_MAC_IDENTITY` | 系统可用的 Developer ID Application 身份名或证书摘要。留空时使用本地临时签名。 |
| `PICA_MAC_NOTARY_PROFILE` | 预先由 `notarytool` 配置的钥匙串档案名。提供此项和分发身份后，构建会将应用压缩包与安装盘依次提交 Apple 公证，装订票据并核验系统分发策略。 |

默认构建不提交公证。临时签名可核验文件完整性，无法通过公开分发检查。正式分发需提供有效身份与公证档案。私钥、口令和公证凭据留在系统钥匙串。

## 核验与许可

在单独目录复制出应用，卸载镜像后运行检查。`codesign` 检查应用与内嵌代码的完整性，`spctl` 检查系统是否接受分发。

```sh
codesign --verify --deep --strict --verbose=2 Pica.app
spctl --assess --type execute --verbose=2 Pica.app
spctl --assess --type open --context context:primary-signature --verbose=2 Pica-mac-arm64.dmg
```

工作台可查看主要组件许可并导出 Chromium 许可。依赖版本、归属及随依赖提供的许可原文汇总在 `Contents/Resources/THIRD-PARTY.txt`。SDK 仍受各供应商的条款约束。模型客户端和供应商可选命令需另行安装和配置。
