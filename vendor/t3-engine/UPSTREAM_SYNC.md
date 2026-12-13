# T3 引擎同步记录

引擎基线为 `t3code` 提交 `e74f477eed81012834e518ba172d0a83e33fe55e`。代码保留上游相对路径，分发时一并携带 [MIT 许可证](LICENSE)。Pica 的启动、目录锁接入、凭据加密、产品事件消费和客户端装配在 `packages/engine-adapter`。

## 本次摘取

[清单](manifest.json) 包含 18 个工作区包，共 771 个文件。入口可达的 752 个 TypeScript 文件和模型元数据 JSON 之外，还有 18 份工作区包描述。693 个文件与该提交逐字节相同。重新登记后的 78 处差异包含 18 个包描述和 60 个源码文件，圈点语言调整涉及其中 2 个已适配文件。

| 范围 | 保留与调整 |
| --- | --- |
| `apps/server` | 保留 Provider、编排 V2、命令回执、EffectWorker、持久化、PTY、Git、工作树、检查点、设置、预览和 MCP。62 条迁移沿用原文。`config.ts` 使用独立状态目录和 `orchestration.sqlite`，`serverOwnership.ts` 使用 Pica 的占用提示。 |
| `packages/client-runtime` | 原样保留线程与项目操作、消息展示、队列、运行态、审批与问题、密文请求、项目树与线程增量投影、终端缓冲和配置投影。`rpc/protocol.ts` 对齐 `LocalWsRpcGroup`。`rpc/session.ts` 改用 Node WebSocket 的认证请求头，保留心跳、初始同步和配置回放。`rpc/client.ts` 和 `connection/model.ts` 只保留本机会话所需的请求和错误类型。 |
| `apps/desktop/src/preview` | `Manager.ts` 保留选取会话、导航取消、捕获重试和区域裁剪，按单个 `WebContentsView` 缩小生命周期。`GuestProtocol.ts` 与 `PickPreload.ts` 保留圈点与鼠标导航，剔除录制、按键上报和通行密钥。每次启动圈点时从工作台传入 `zh-CN` 或 `en`，同步工具条、批注与样式编辑器的语言。捕获前隐藏选择器浮签，避免标签被局部截图截断。用户提交时在访客自己的 JS 世界执行 `react-grab` 原语，仅读取可序列化的 DOM 和源码线索。键盘、样式和载荷校验文件保留原文。 |
| 工作台服务 | `ws.ts` 与本地方法组接入现有键位与配置、项目搜索、Git 与 PR、上传、预览事件与端口发现。`WorkspaceFileSystem.ts` 限定工作区相对路径，沿用真实路径和符号链接检查。`packages/engine-adapter` 复用上游上传签名与流式保存，另要求宿主认证。`packages/desktop` 的两套预载各自独立，主窗口只可调用显式列举的方法。 |
| 回合上下文 | `RunExecutionService.ts` 在真实发送边界调用宿主，`ProviderAdapter.ts` 分开携带内置指令、不可信项目资料与网关允许的工具名。`Orchestrator.ts` 的首次派单和后续追问都记录完整的模型选择。`providerPolicy.ts` 将未指定的权限默认为需审批。Codex 使用原生 `additionalContext`，压缩时不重放一次性任务。Claude 用 `UserPromptSubmit`，OpenCode 用系统提示和合成块，ACP 与 Muse 使用独立内容块。Pi 扩展在 `before_agent_start` 通过原线程凭据按会话领取一次，Cursor 仅能通过本次发送的只读工具按需取资料。 |
| 定时任务与交付 | `scheduledTask.ts`、`Schedule.ts`、`ScheduledTaskService.ts` 沿用原任务 JSON 与调度器，以 `effect/Cron` 计算本地五段表达式。宿主收到派发回执，产品库只保存定位信息和派发结果，终态查询原运行投影。`GitVcsDriverCore.ts` 导出既有工作树路径解析，合并使用原生 `GitVcsDriver.execute`。预览与执行共用 `resolvePushTarget`。`SourceControlProviderRegistry.ts` 允许交付前绕过托管识别缓存。`GitManager.ts` 核对确认过的来源、推送目标和 PR 基线。 |
| 实例与登录 | `ProviderInstanceRegistryHydration.ts` 由宿主传入驱动矩阵，沿用设置热更新。`providerAuthFlow.ts` 共享原有 ACP 登录终端。OpenCode 的服务密码声明为秘密字段。`ProviderInstanceRegistry.ts` 和 `serverSettings.ts` 不记录解码失败的输入内容。 |
| 自定义网关 | `providerInstance.ts` 和 `serverSettings.ts` 限定网关配置只有 API 根地址，密钥走宿主加密存储。`ProviderRegistry.ts` 按发现结果替换网关模型。`AcpMcpStdioBridge.ts` 与 `mcpResponsePayloads.ts` 共享 MCP 工具读取和流式事件解析。网关驱动与 V2 会话适配位于 `packages/engine-adapter`。 |
| 终端回收 | `terminal/Manager.ts` 在停机时等待已经开始的终端回收任务，避免刚关闭的交互式 shell 忽略第一次终止信号后继续占用 PTY。同步上游时用 `pty-smoke.mjs` 复测三种退出时机。 |
| 启动和认证 | `serverRuntimeStartup.ts` 保留有序启动和项目自动拉取，`startupAccess.ts` 只保留运行状态需要的地址函数。`ServerSecretStore.ts` 先写入并同步临时文件，再用硬链接独占发布，避免并发读到半份密文。 |
| 本地接口 | `ws.ts` 与 `contracts/src/rpc.ts` 只为已装配的本地方法注册服务。客户端使用 `client-runtime` 的原协议。`McpHttpServer.ts` 不注册设备和远程管理工具。`OrchestratorMcpService.ts` 跟随远端默认分支或本地所在分支，为分离头指针保留 `HEAD`。 |
| 平台与外围 | 保留 GitHub、GitLab 驱动。去除桌面更新、资源监控、设备连接、云端服务和遥测发送的装配。共享协议中的部分类型仍由上游协议入口导出，不启动相关服务。`PortScanner.ts`、`editor.ts`、`usage.ts`、`model.ts` 的示例注释已清理。 |
| 依赖 | 保留 `effect-acp`、`effect-codex-app-server`、驱动、共享工具和类型依赖。`package.json` 只导出闭包需要的入口。原生扩展和依赖磁盘布局的 SDK 由发行入口所在包声明。根工作区应用上游的 `node-pty` Windows 补丁和 `@ff-labs/fff-node` 加载与性能补丁。 |

不引入上游 Web、移动、营销应用、完整服务器入口、配对服务、云中继、SSH、Tailscale、Clerk、桌面更新、GNOME 扩展和其余托管平台驱动。新功能先核对已有引擎与共享契约，产品表和迁移始终留在独立的 `pica.sqlite`。

## 如何核验

在仓库根目录使用 `.node-version` 和 `packageManager` 指定的工具链。

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test && pnpm build
```

`node vendor/t3-engine/verify.mjs` 可单独离线运行。它从适配器的 `bin.ts`、`client.ts` 和桌面的 `main.ts`、`preload.ts`、`pick.ts` 出发，用两个 TypeScript 项目的文件列表并集核对包括纯类型引用在内的源码闭包，随后校验每个包的路径和内容。`adapted` 的键是改动文件的上游相对路径，值是原始 Git blob ID。未列出的文件按当前字节计算 Git blob ID。`sourceTreeSha256` 对按路径排序的 `路径 + NUL + 原始 blob ID + 换行` 求摘要。每个包的 `sha256` 用相同格式记录当前各文件的 SHA-256。`preserved` 逐项校验许可证和依赖补丁，均须和上游相同。请保留源文件换行格式。

`product-smoke.mjs` 使用临时标准输入输出对端记录实际回合的离线样例字段，验证用户原文、项目隔离、普通回合的派单与纠偏、自动唤醒、斜杠命令、排队和中断。登录使用隔离的离线命令，网关使用回环 HTTP 流式服务，检查模型切换、限额、鉴权失败和密钥隔离。临时 Git 仓库覆盖非固定目标、脏工作树、冲突、多远端、裸仓推送和失效确认。定时任务重启用例等待下一分钟实际触发。

`pnpm test` 核对引擎清单和产品库。`pnpm test:e2e` 单独运行离线引擎、真实 Electron 宿主和系统钥匙串检查。发布前执行 `pnpm audit:release`。离线测试显式配置不存在的驱动，核对 Worker 领取、重试与终态，使用生产注册表签发的临时凭据运行发行入口的 ACP 工具调用。桌面冒烟需要图形会话，可单独运行 `pnpm desktop:smoke`。它用临时数据目录、随机回环端口、一次性管道密钥和不可用驱动测试线程、工作树、终端、圈点、重连、单实例与退出。真实模型验证见 [实机验收](../../scripts/live-engine/README.md)。

## 同步步骤

1. 选定完整提交号。下列命令中的 `UPSTREAM` 指向只读的上游 Git 仓库，`NEXT` 为目标提交号。先检查变更，读取内容只用提交对象，禁止从上游工作树拷贝文件或写入该仓库。

   ```sh
   BASE=$(node -p "require('./vendor/t3-engine/manifest.json').commit")
   git -C "$UPSTREAM" diff --stat "$BASE" "$NEXT" -- apps/server apps/desktop/src/preview apps/desktop/package.json packages patches LICENSE pnpm-workspace.yaml pnpm-lock.yaml
   git -C "$UPSTREAM" show "$NEXT:apps/server/src/serverRuntimeStartup.ts"
   ```

2. 逐项比较清单内的本地差异、上游入口及运行时资源。用 `git show` 或 `git archive` 把选定提交的对应内容取到隔离目录，按需合入并重做上述本地调整。保持驱动、契约、编排事件及原生补丁对应同一基线。原生补丁升级时同步更新根工作区、锁文件和发行依赖。
3. 检查引擎迁移与回放语义、启动与关闭顺序、桥接快路径、凭据边界及定时任务选分支逻辑。分别对照 `pnpm exec tsc -p packages/engine-adapter/tsconfig.json --listFilesOnly` 和 `pnpm exec tsc -p packages/desktop/tsconfig.json --listFilesOnly` 补齐新引用，删除失去引用的旧文件和导出。审阅所有差异后再重建清单。

   ```sh
   node vendor/t3-engine/verify.mjs --record "$UPSTREAM" "$NEXT"
   ```

4. 同步本文件和根 `NOTICE.md` 的基线信息。重新执行完整检查，在有系统钥匙串的登录会话执行 `pnpm test:keychain`，随后串行进行真实模型验收。记录关键序号、版本和结果，省略原始输出、凭据和机器信息。
