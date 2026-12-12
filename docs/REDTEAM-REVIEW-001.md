# Pica 底层机制红队评审报告

**总体裁定：拒绝封板。S1+ 路线可以继续，但当前 `MECHANISMS.md` 不能直接作为开发规格书。**

评审依据为 [MECHANISMS.md v0.1](./MECHANISMS.md)、[CONSTITUTION.md v1.3](./CONSTITUTION.md)，以及本机 `t3code` 主仓库 `main`，基线提交 `e74f477eed81012834e518ba172d0a83e33fe55e`。

本次执行了只读源码审计、静态依赖分析、T3 原生 SQLite 内存库迁移和密码学运行时探针。未修改仓库文件，未启动真实业务服务。

---

# 一、总体裁定

现在最危险的事情，是把 T3 已经具备的某项能力，直接等同于 Pica 已经具备了对应的产品保证。

两者之间缺了六块必须亲自实现的底座。

| 机制 | 裁定 | 真正缺失的东西 |
|---|---|---|
| 1. S1+ 引擎摘取 | 🔴 P0 | 可独立启动的依赖装配、生命周期、权限与构建边界 |
| 2. 代码反推与 Git 哨兵 | 🔴 P0 | 真正的只读执行环境、工作区版本模型 |
| 3. Live Canvas | 🟠 P1 | 可重放场景、登录态隔离、预览进程管理 |
| 4. 原位圈点 | 🟠 P1 | 框架无关定位、可信拾取与隐私过滤 |
| 5. Hold to Rewind | 🔴 P0 | 改前捕获时机、可复现环境、不可变候选版本 |
| 6. Pica Flow | 🔴 P0 | 宿主强制门禁、角色与任务的持久化关联 |
| 7. Seen ≥ 2 | 🟠 P1 | 信号去重、规则冲突、作用域与撤销语义 |
| 8. 可信审批与交付 | 🔴 P0 | Provider 原生权限拦截、执行前复核与并发保护 |
| 9. 公网 E2EE 与 Outbox | 🔴 P0 | 可验证握手、客户端信任根、因果顺序与外部副作用幂等 |

**最严重的三个源码级事实：**

1. T3 的 `runtimeMode` 根本不存在 `"read-only"`。
2. T3 的 `CommandPolicy` 不负责拦截危险 Shell 命令，部分 Provider 模式甚至不会产生审批请求。
3. `delegate_task` 的 `role` 会被拼进提示词，普通 `subagent.updated` 事件没有持久化业务角色字段。

这三条足以推翻当前机制 2、6、8 的部分核心实现假设。

---

# 二、P0 致命工程死穴

## P0-01　S1+ 的四处剪枝远远不够，剪完仍然无法独立启动

**涉及 [机制 1](./MECHANISMS.md:36) 和 [宪法第四章](./CONSTITUTION.md:62)。**

### 1. 静态依赖闭包的数字缺少可复现定义

我用 Babel Parser 解析实际 TypeScript 静态 import/export，递归追踪 `apps/server/src` 内部相对路径，排除测试、testkit、fixture、bench 和声明文件，得到以下结果。

| 分析口径 | Server 内 TS 文件数 |
|---|---:|
| `provider/` 为根，包含类型依赖 | 157 |
| `provider/` + `orchestration-v2/` + `mcp/` 为根 | 395 |
| 模拟文档四处剪枝后 | 375 |
| 再排除纯类型导入 | 373 |
| 改用四个具体生产入口分析 | 296 |

最后一组入口为 `runtimeLayer.ts`、`OrchestratorMcpService.ts`、`Sqlite.ts`、`provider/builtInDrivers.ts`。

即便最后一组仍然触及 **19 个 workspace 包**，且尚未纳入这些包内部的递归依赖、完整启动装配、动态加载和所有非 TS 资产。

文档里的 590 可以是另一种统计口径，但不能再将这个数字当成可发布引擎的精确文件清单。

### 2. 四处剪枝存在直接反例

| 文档声称 | 源码反例 | 后果 |
|---|---|---|
| 删除两处 Cloud 引用即可 | [orchestration-v2/http.ts:18](upstream-t3code/apps/server/src/orchestration-v2/http.ts:18) → [auth/http.ts:37](upstream-t3code/apps/server/src/auth/http.ts:37) → `cloud/traceRelayRequest` | Cloud 依赖残留 |
| Device 工具不注册即可 | [McpHttpServer.ts:20](upstream-t3code/apps/server/src/mcp/McpHttpServer.ts:20)、[718](upstream-t3code/apps/server/src/mcp/McpHttpServer.ts:718)、[846](upstream-t3code/apps/server/src/mcp/McpHttpServer.ts:846) | 静态 import、服务获取和 Layer 定义均需处理 |
| 修改 SCM 驱动数组即可 | [sourceControlHostSecrets.ts:11](upstream-t3code/apps/server/src/sourceControl/sourceControlHostSecrets.ts:11)、[SourceControlRepositoryService.ts:30](upstream-t3code/apps/server/src/sourceControl/SourceControlRepositoryService.ts:30) | 仍直接导入 Azure、Bitbucket、Forgejo 等包 |
| Provider 可自由选留 | [settingsSecrets.ts:9](upstream-t3code/apps/server/src/settingsSecrets.ts:9)、[builtInDrivers.ts:23](upstream-t3code/apps/server/src/provider/builtInDrivers.ts:23) | 设置、秘密字段和驱动注册必须一起裁剪 |
| 去掉资源监控外围即可 | [ProjectSetupScriptRunner.ts:20](upstream-t3code/apps/server/src/project/ProjectSetupScriptRunner.ts:20) → [terminal/Manager.ts:80](upstream-t3code/apps/server/src/terminal/Manager.ts:80) | 仍牵出 NativeTelemetryClient、端口探测与终端服务 |

更隐蔽的一点，定时任务通过 MCP 创建 Worktree 时，T3 甚至直接使用 `baseRef: "main"`。

见 [OrchestratorMcpService.ts:237](upstream-t3code/apps/server/src/mcp/OrchestratorMcpService.ts:237)。这与 Pica 的反硬编码宪法直接冲突。

### 3. 最难摘的是 Effect 服务装配和启动顺序

实际代码里，`runtimeLayer.ts` 的 `layerProduction` 已经合入旧数据导入、项目启动、定时任务、秘密请求、Provider 延续任务和 Outbox 清理。

见 [runtimeLayer.ts:347–374](upstream-t3code/apps/server/src/orchestration-v2/runtimeLayer.ts:347)。

外部还需要 [server.ts:488](upstream-t3code/apps/server/src/server.ts:488) 和 [server.ts:608](upstream-t3code/apps/server/src/server.ts:608) 提供的 Git、Checkpoint、Provider Registry、认证、模型目录、MCP Session 等服务。

真正的启动顺序在 [serverRuntimeStartup.ts:408](upstream-t3code/apps/server/src/serverRuntimeStartup.ts:408)：

```text
导入必要存量数据
  → 恢复 Provider 运行状态
  → 收敛中断的委派任务
  → 启动 EffectWorker
  → 启动项目与其他后台服务
```

如果只摘 `Orchestrator` 和事件存储，很容易产生一种极具欺骗性的故障——消息已写入数据库，UI 也显示运行中，但根本没有 Worker 消费启动 Provider 的副作用。

### 4. ACP 还有一个容易被直接剪死的隐藏入口

[provider-acp/adapter.ts:693](upstream-t3code/packages/provider-acp/src/server/adapter.ts:693) 会让 ACP Agent 重新调用宿主 CLI 的 `acp-mcp-bridge`。

[bin.ts:20](upstream-t3code/apps/server/src/bin.ts:20) 专门为此保留快速启动入口。

如果 Pica 只提供一个 `EngineFacade`，把上游 CLI 全剪掉，ACP 主会话可能正常打开，但 MCP 派单、工具访问会在运行时断掉。

### 修正方案

建议把 S1+ 具体落地为以下结构。

```text
vendor/t3-engine/
  upstream/
    apps/server/src/
    packages/
  patches/
  manifest.json
  UPSTREAM_SYNC.md
  LICENSE

packages/engine-adapter/
  composition.ts
  lifecycle.ts
  facade.ts
  permissions.ts
  event-mapper.ts
  cli-bridge.ts
```

核心纪律如下。

- 上游源码保持原路径，按明确基线导入，保留 MIT 声明。
- 另写最小生产装配入口，明确选择需要的 Layer，替换完整 `server.ts`。
- 保留 ACP 桥接子命令及其正确的可执行文件定位。
- 用机器生成的依赖清单记录文件、workspace、JSON 资产、补丁和禁止依赖。
- 手动选择同步版本，自动检查补丁适用性和依赖漂移。
- 所有 Effect 类型、服务和资源释放都收口于适配包。

**删除宪法中的「仅需剥离 1 行无害 tracing」和机制说明中的「仅 4 处剪枝」。这两条已经被源码推翻。**

---

## P0-02　SQLite 驱动选对了，但分库原子性和工具链假设有问题

### SQLite 实查结论

T3 实际使用的链路为：

```text
persistence/Sqlite.ts
  → effect/sql/SqlClient
  → @t3tools/shared/nodeSqliteClient
  → node:sqlite.DatabaseSync
```

证据见 [Sqlite.ts:5](upstream-t3code/apps/server/src/persistence/Sqlite.ts:5) 和 [nodeSqliteClient.ts:1](upstream-t3code/packages/shared/src/nodeSqliteClient.ts:1)。

它使用了 T3 自己维护的 Effect SQLite 适配器，底层确实是原生 `node:sqlite`，没有 `better-sqlite3` 的 SQLite 原生模块 ABI 问题。

### 本机实际验证结果

我直接加载了上游 `Sqlite.layerMemory`，执行真实迁移与中文检索。

| 运行环境 | SQLite | 62 条迁移 | 中文三字 MATCH | 两字 MATCH / LIKE |
|---|---|---|---|---|
| Node 22.19.0 | 3.50.4 | 通过 | 命中 | 0 / 1 |
| Node 24.21.0 | 3.53.4 | 通过 | 命中 | 0 / 1 |
| Electron 44.10.1 内置 Node 24.22.1 | 3.53.4 | 通过 | 命中 | 0 / 1 |

三个环境均创建了 49 张表，SQLite Worker 内的 trigram 探针也通过。短词检索设计成立，SQLite 官方也明确说明 trigram 全文查询无法匹配少于三个 Unicode 字符的子串。([sqlite.org](https://www.sqlite.org/fts5.html))

仓库锁定的 Electron 版本实际为 [44.4.5](upstream-t3code/apps/desktop/package.json:27)，官方对应 Node 24.21.0。本次执行探针使用的是本机已安装的 Electron 44.10.1。正式发布仍需覆盖锁定版本的落盘 WAL、Worker 和打包产物。([releases.electronjs.org](https://releases.electronjs.org/release/v44.4.5))

### 真死穴 A　物理分库无法提供跨库原子提交

典型事故：

1. T3 发出 `run.updated`，编排库事务提交成功。
2. Pica 尚未更新 `Change` 与 `Evidence`。
3. Daemon 崩溃。
4. 重启后执行记录已经完成，产品记录永久显示进行中。

即使用 SQLite `ATTACH`，WAL 模式下多个数据库文件在崩溃时也不具备整体原子性。([sqlite.org](https://www.sqlite.org/lang_attach.html))

T3 已经在自己的数据库内实现事件、投影、Outbox 和命令回执的事务提交，见 [EventSink.ts:602–623](upstream-t3code/apps/server/src/orchestration-v2/EventSink.ts:602)。

**修正：Pica 必须拥有可重放的事件消费机制。**

新增最小内部表：

```text
engine_event_inbox(engine_id, sequence, event_id)
engine_projection_cursor(engine_id, last_sequence)
engine_command_outbox(command_id, payload, status)
```

- 通过 [EventStore.read(afterSequence)](upstream-t3code/apps/server/src/orchestration-v2/EventStore.ts:58) 补齐遗漏事件。
- 消费记录、产品投影和游标在 `pica.sqlite` 同一事务提交。
- Pica 下发命令使用稳定 `commandId`，利用 T3 现有 receipt 幂等。
- 发生跨库中断时重放并核对，不依赖内存事件永不丢失。
- 授权、决策和手机 `delivered` ACK 的持久化等级单独定义。

最后一点很重要。T3 上游明确使用 `synchronous=NORMAL`，源码注释承认断电可能回滚最近提交，见 [Sqlite.ts:28](upstream-t3code/apps/server/src/persistence/Sqlite.ts:28)。不可直接把这个设置复制给高价值决策账本。

### 真死穴 B　构建环境和运行环境被混成了一件事

本机上游已经使用以下版本：

- [根 package.json](upstream-t3code/package.json:63) 规定 Node `^24.13.1`、pnpm `11.10.0`。
- [pnpm-workspace.yaml](upstream-t3code/pnpm-workspace.yaml:37) 锁定 Effect **4.0.5**、TypeScript 7.0.2、vite-plus 1.0.0。
- [根 prepare](upstream-t3code/package.json:6) 包含 `effect-tsgo patch`。
- [Server 构建配置](upstream-t3code/apps/server/vite.config.ts:69) 默认依赖 Web 应用构建。
- [workspace 补丁清单](upstream-t3code/pnpm-workspace.yaml:315) 包含 `@effect/vitest`、`fff-node`、`node-pty` 等补丁。

当前源码已经不是 Effect 4 beta。继续按 beta 文档设计会制造版本偏差。

**修正：**

- Pica 固定使用 Node 24 构建。
- Node 22.19+ 作为独立 Daemon 的兼容验收目标。
- vendor 包单独锁定 Effect 及相关依赖族，保留必要补丁。
- `node-pty`、keyring 等原生依赖显式外置，并验证 ASAR 解包与各平台预编译产物。
- 不复制上游完整构建入口，直接打包 Pica 选择的生产入口。

Electron 复用相同二进制拉起 Node Daemon 是可行的，上游就在 [DesktopBackendConfiguration.ts:588](upstream-t3code/apps/desktop/src/backend/DesktopBackendConfiguration.ts:588) 使用 `process.execPath + ELECTRON_RUN_AS_NODE=1`。

宪法应明确为**一个业务 Daemon、同进程内两个业务模块、桌面壳独立运行**。Electron 主线程不承担数据库写入、Provider 编排和 Git 扫描。

---

## P0-03　只读 Agent 的核心 API 根本不存在，而且 T3 宿主自己也会写 Git

**涉及 [机制 2.3](./MECHANISMS.md:69)。**

源码 [providerPolicy.ts:18–32](upstream-t3code/packages/contracts/src/providerPolicy.ts:18) 直接定义：

```ts
ProviderSandboxMode = [
  "read-only",
  "workspace-write",
  "danger-full-access"
]

RuntimeMode = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access"
]
```

默认 RuntimeMode 甚至是 `"full-access"`。

文档混淆了 SandboxMode 和 RuntimeMode。按照现有设计提交 `runtimeMode: "read-only"`，在协议解码阶段就会失败。

而且 [RuntimePolicy.ts:76](upstream-t3code/apps/server/src/orchestration-v2/RuntimePolicy.ts:76) 对 Provider 不支持的运行模式会回到 `approval-required`。这只能要求审批，无法保证绝对只读。

### 更隐蔽的漏洞一　扫描线程天然获得多余 MCP 权限

[McpSessionRegistry.ts:140](upstream-t3code/apps/server/src/mcp/McpSessionRegistry.ts:140) 给 Provider 线程默认放入：

```ts
"orchestration"
"worktree"
"pull-requests"
```

[ProviderSessionManager.ts:499](upstream-t3code/apps/server/src/orchestration-v2/ProviderSessionManager.ts:499) 同样构造这三项默认能力。

即使传入空的额外能力列表，前三项依然存在。

[McpToolAccess.ts:100](upstream-t3code/apps/server/src/mcp/McpToolAccess.ts:100) 中现成的只读拒绝逻辑针对的是 OAuth MCP Client，不能直接覆盖内部 Provider 线程。

### 更隐蔽的漏洞二　Agent 不写文件，宿主仍可能写 Git

[RunExecutionService.ts:883](upstream-t3code/apps/server/src/orchestration-v2/RunExecutionService.ts:883) 会在启动 Provider 前捕获检查点。

[RunFinalizationService.ts:59](upstream-t3code/apps/server/src/orchestration-v2/RunFinalizationService.ts:59) 在收尾阶段再次捕获。

[GitVcsDriver.ts:977](upstream-t3code/apps/server/src/vcs/GitVcsDriver.ts:977) 使用临时索引执行 `git add -A`，随后 `write-tree`、`commit-tree`、`update-ref`。

[CheckpointService.ts:26](upstream-t3code/apps/server/src/orchestration-v2/CheckpointService.ts:26) 的引用前缀是 `refs/t3/orchestration-v2/checkpoints`。

这意味着扫描任务即便没有修改用户工作区，仍可能创建 Git 对象和隐藏引用，把未忽略的敏感文件纳入检查点。

### 修正方案

为 Pica 增加独立执行身份。

| 执行身份 | 能力上限 |
|---|---|
| `product-scan` | 读取脱敏代码快照、提交产品草稿 |
| `implementation` | 修改指定工作区，受项目权限控制 |
| `review` | 读取冻结候选版本，提交复审结果 |
| `verification` | 请求宿主运行已批准的验证器 |
| `delivery` | 仅宿主拥有，执行已批准的交付动作 |

扫描任务必须做到：

- 使用专用 Provider Session，禁止沿用普通开发线程的凭证。
- 通过工具白名单和调用时鉴权双重限制，只开放读取与提议能力。
- 禁止自动检查点、Worktree 创建、项目 setup、任意命令和外部扩展。
- 对无法强制限定原生工具的 Provider，不允许承担后台扫描身份。
- 文件读取经过真实路径校验、符号链接边界、敏感文件排除和输出限额。

**需要运行测试或动态探索时，由扫描 Agent 提交验证请求，宿主在隔离环境中执行，向 Agent 返回脱敏结果与证据 ID。**

`read-only` 扫描和运行任意项目测试拥有完全不同的风险级别。测试脚本可以访问网络、数据库和宿主文件系统，Worktree 本身也不提供操作系统级沙箱。

---

## P0-04　宿主可信审批卡存在一个巨大前提错误

**涉及 [机制 8.2](./MECHANISMS.md:167)。**

固定 React 组件可以防止 Agent 伪造按钮，但拦不住已经在 Provider 内部执行的命令。

### T3 真实审批链路

```text
Provider 原生权限请求
  → Adapter 生成 RuntimeRequest + ApprovalTurnItem
  → ProviderEventIngestor
  → runtime-request.updated / turn-item.updated
  → 宿主可信审批组件
  → runtime-request.respond 命令
  → Orchestrator 校验和持久化
  → EffectWorker
  → RuntimeRequestService
  → 活跃 Provider Session 的原生回调
```

直接证据：

- [ProviderEventIngestor.ts:650](upstream-t3code/apps/server/src/orchestration-v2/ProviderEventIngestor.ts:650)
- [Orchestrator.ts:7363](upstream-t3code/apps/server/src/orchestration-v2/Orchestrator.ts:7363)
- [EffectWorker.ts:394](upstream-t3code/apps/server/src/orchestration-v2/EffectWorker.ts:394)
- [RuntimeRequestService.ts:79](upstream-t3code/apps/server/src/orchestration-v2/RuntimeRequestService.ts:79)

`RuntimeRequestService` 负责把已经持久化的决定送回活跃 Session。它不会主动分析 Shell 命令。

[CommandPolicy.ts:174](upstream-t3code/apps/server/src/orchestration-v2/CommandPolicy.ts:174) 负责消息派发、排队、打断、Fork 等能力判断。

**把高危 Shell 拦截写在这两个服务里，位置已经选错。**

### 三类 Provider 的真实差异

| Provider | 原生入口 | 必须处理的风险 |
|---|---|---|
| Codex | [requestApproval](upstream-t3code/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:5137) | `full-access` 使用 `never + dangerFullAccess`，`auto` 使用自动审核 |
| Claude | [canUseTool](upstream-t3code/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:8191) | `acceptEdits` 可在回调前批准编辑，`bypassPermissions` 跳过常规权限流程 |
| ACP / Antigravity | [session/request_permission](upstream-t3code/packages/provider-acp/src/server/adapter.ts:5669) | Agent 自己的工具权限模型不完全受宿主控制，可以直接按策略返回许可 |

特别注意 Codex 的 [sessionApprovals](upstream-t3code/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:1888)。T3 对本次会话的持久许可按请求类别记录，后续命令可以直接返回许可。

### 还有一个容易漏掉的死穴　审批卡拿不到完整操作事实

[RuntimeRequest 数据结构](upstream-t3code/packages/contracts/src/orchestrationV2.ts:1114) 没有强制保存完整的命令参数、工作目录和资源范围。

[CodexAdapterV2.ts:5159](upstream-t3code/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:5159) 使用 `payload.reason ?? payload.command` 作为 prompt。

Claude 同样优先使用标题、描述和决策原因，见 [ClaudeAdapterV2.ts:8351](upstream-t3code/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:8351)。

结果可能是用户看到一句“需要验证项目”，却看不到真正即将执行的操作。

### 修正方案

在各 Adapter 收到原生请求的位置，额外产生宿主拥有的结构化审批记录。

```ts
interface ApprovalIntent {
  requestId: string
  providerSessionId: string
  threadId: string
  runId: string
  operation: string
  cwd: string
  argv?: string[]
  affectedPaths?: string[]
  nativePayloadHash: string
  allowedDecisions: string[]
  expiresAt: number
}
```

- 高危操作默认只允许单次授权。
- 模型给出的理由作为附属说明，真实命令、路径与目标由宿主固定展示。
- 缺少足够操作事实时禁止自动通过。
- 响应必须同时匹配 Session、请求 ID、操作摘要、有效期和 `pending` 状态。
- 运行中审批过期或失去原生回调后作废。上游重启恢复已经会把待决请求设为 `expired/not_resumable`，见 [ProviderRuntimeRecoveryService.ts:328](upstream-t3code/apps/server/src/orchestration-v2/ProviderRuntimeRecoveryService.ts:328)。
- 区分“用户已批准”“Provider 已收到决定”“命令执行成功”。

最关键的一条必须写进宪法：

> Pica 对受控执行器和支持强制审批的 Provider 提供宿主级权限保证。无法证明具备对应控制能力的运行环境，不得获得受保护资源与交付凭据。

否则一个拥有完全 Shell 权限的 Agent 可以直接执行交付操作，绕过整个产品验收系统。

---

## P0-05　Pica Flow 目前只有编排建议，没有任何真正的放行条件

**涉及 [机制 6](./MECHANISMS.md:133)。**

### `role` 在真实 T3 里会丢失

[orchestratorMcp.ts:140](upstream-t3code/packages/contracts/src/orchestratorMcp.ts:140) 定义了六种角色。

但 [OrchestratorMcpService.ts:681](upstream-t3code/apps/server/src/mcp/OrchestratorMcpService.ts:681) 的实现只是：

```ts
return input.role === undefined || input.role === "general"
  ? input.task
  : `Act as the ${input.role} sub-agent for this task.\n\n${input.task}`;
```

到 [2048 行](upstream-t3code/apps/server/src/mcp/OrchestratorMcpService.ts:2048)，派发命令只有 `task: taskPrompt(input)`。

[OrchestrationV2Subagent](upstream-t3code/packages/contracts/src/orchestrationV2.ts:747) 有 `origin`、`driver`、`model`、`status`、`childThreadId` 等字段，没有普通委派任务的结构化 `role`。其可选 `workflow` 字段只适用于特定协调任务。

所以，前端无法仅凭 `subagent.updated` 可靠区分开发、独立复审和实机验证。

### 更致命的是，复审可能根本看不到开发成果

[OrchestratorMcpService.ts:2022](upstream-t3code/apps/server/src/mcp/OrchestratorMcpService.ts:2022) 创建独立 Worktree 时明确解析父目录的 `HEAD`。

开发 Agent 修改了 15 个文件，没有提交。

主控随后启动独立复审 Worktree。

复审 Agent 看到的是修改之前的代码。

它给出“复审通过”，事件链完全真实，审核结果完全无效。

### 修正方案

宿主增加最小工作流执行记录。

```text
workflow_runs
  id, change_id, preset_revision, plan_revision

workflow_steps
  id, workflow_run_id, role_id, required,
  task_id, child_thread_id, run_id,
  candidate_revision, attempt, status, result_hash
```

派单前生成 `stepId`，由宿主关联稳定的 `clientRequestId`，收到 T3 派单结果后绑定 `taskId`。利用 [stableCommandId](upstream-t3code/apps/server/src/mcp/OrchestratorMcpService.ts:604) 的现成幂等设计，同时处理跨 Session 重启后的命令关联。

交付至少要满足：

```text
当前方案版本已确认
AND 候选代码版本仍然一致
AND 所有预设要求的独立复审均通过
AND 所有必需验证器均成功
AND 验收证据绑定当前候选版本
AND 人类授权仍然有效
```

主控跳过复审时，宿主自动补派，无法补派时阻止交付。

纯问答允许没有任何门禁步骤。只要实际产生代码变更，宿主重新计算适用的门禁集合，禁止模型通过自行声明“小修改”免除必需审核。

**流程步骤可以动态配置，放行条件必须由宿主执行。**

---

## P0-06　现有 EvidencePair 会产生高度可信的错误证据

**涉及 [机制 5](./MECHANISMS.md:119)。**

### 问题一　`HEAD` 无法代表当前代码

同一个 `HEAD` 下，工作区可以连续变化几十次。

用户通过外部 IDE 修改了 CSS，Agent 又改了一次组件，数据库再执行了一次迁移，Git 提交号可能完全没变。

目前的 `baseHeadSha` 校验会错误地继续接受旧证据。

### 问题二　宿主在修改前并不知道要拍什么

“把选片页按钮改小”至少可能对应多个项目、路由、角色、订单状态和主题。

直接提前拍全部场景会把每次微小修改都变成大量启动与导航任务。

### 问题三　Git 检查点和可运行的历史版本之间隔着完整环境

即便 T3 已捕获 Git 快照，也可能同时存在：

- 老代码依赖的 API 已下线。
- 数据库已经升级，旧 ORM 无法启动。
- 旧锁文件对应的依赖没有安装。
- 会话已过期。
- 当时的业务数据已经被删除。

而且 [RunExecutionService.ts:892](upstream-t3code/apps/server/src/orchestration-v2/RunExecutionService.ts:892) 明确允许检查点捕获失败后继续启动 Provider。

### 修正方案

必须引入三个独立对象。

```text
WorkspaceRevision
  Git commit + 实际候选 tree/content digest + workspace identity

ScenarioRecipe
  可重放路由 + 参数 + 登录角色 + 数据夹具
  + 操作步骤 + 页面就绪断言

CaptureEnvironment
  浏览器版本 + CSS viewport + DPR + theme + locale
  + 时区 + 字体 + fixture revision + API/schema revision
```

改前捕获按以下优先级执行：

1. 用户从具体页面圈点进入，直接使用当前场景。
2. 普通对话通过已登记的场景、路径和代码锚点确定候选场景。
3. 首次允许写入前，冻结实际工作区版本并捕获已确定场景。
4. 修改后才识别的新场景，尝试从冻结版本和隔离夹具重建。
5. 重建失败，只提供改后实景与行为验证，隐藏 Rewind。

前后截图必须使用相同的场景与运行条件，分别绑定各自明确的源码版本。

**任何情况下都禁止将任意历史图自动提升为本次改前证据。**

---

## P0-07　60 秒扫码配对目前没有完整的防 MITM 协议

**涉及 [机制 9.1](./MECHANISMS.md:175)。**

当前描述缺少二维码信任锚、公钥持有证明、握手摘要绑定、密钥确认和抗重放规则。60 秒 TTL 只限制时间窗口。

### 还有一个已经实测的运行时兼容问题

我直接调用 `node:crypto.createCipheriv()` 完成加密/解密探针。

| 运行环境 | AES-256-GCM | ChaCha20-Poly1305 | XChaCha20-Poly1305 |
|---|---|---|---|
| Node 22.19 | 通过 | 通过 | Unknown cipher |
| Node 24.21 | 通过 | 通过 | Unknown cipher |
| Electron 44.10.1 Node 模式 | 通过 | Unknown cipher | Unknown cipher |

三个环境的 Web Crypto X25519 派生和 Ed25519 签名验签探针均通过。

RFC 9180 标准 AEAD 列表包括 AES-128-GCM、AES-256-GCM 和 ChaCha20Poly1305，未包含 XChaCha20-Poly1305。([rfc-editor.org](https://www.rfc-editor.org/rfc/rfc9180.html))

建议将协议明确为：

- HPKE 使用 `DHKEM(X25519, HKDF-SHA256) + HKDF-SHA256 + AES-256-GCM`。
- XChaCha20-Poly1305 单独用于大对象分块加密，采用经过审计且三端能够运行的实现。
- 若坚持所有正文使用 XChaCha，必须提前验证 Electron、Safari、Worker 和原生端的实现及密钥边界，不能假设 Web Crypto 原生支持。

### 建议写入文档的配对消息流

以下是建议的协议轮廓，正式启用前还需要逐字节编码规范、互操作向量和独立密码学复核。

**M0 · 桌面二维码**

```text
version
pairId
expiresAt
desktopSigningPublicKey
desktopEncryptionPublicKey
pairingPSK = 32 bytes CSPRNG
```

一次性配对秘密仅通过扫码传递，桌面内存保存，永不交给中继，不作为后续设备通信密钥。

**M1 · 手机向桌面证明自己拿到了二维码**

使用桌面二维码固定的加密公钥，采用 RFC 9180 PSK 模式发送手机签名公钥、加密公钥、随机挑战、请求权限和签名。

**M2 · 桌面向手机证明身份**

桌面验证 M1 后，向手机公钥加密返回新的随机挑战、完整握手摘要和桌面签名。

**M3 · 双端密钥确认**

手机证明能够解密 M2，并对完整握手摘要作出确认。双方使用独立域分离标签，从握手密钥导出相同的 48 位短指纹。

**M4 · 人类授权**

桌面显示设备身份、指纹和权限范围。用户确认后才签发绑定设备公钥和授权版本的记录，随后销毁配对秘密。

RFC 9180 明确要求 PSK 至少具有 32 字节熵，并提供标准 PSK 模式和密钥导出接口。HPKE 本身也没有提供完整的跨消息重放保护。([rfc-editor.org](https://www.rfc-editor.org/rfc/rfc9180.html))

必须将协议版本、算法套件、双方身份、方向、挑战值和权限范围共同绑定到规范化握手摘要，禁止中继替换其中任一字段。

### 更严重的盲区　恶意中继同时托管 PWA

如果恶意 Worker 运营者还能替换手机收到的 PWA JavaScript，那么所有配对协议都救不了这个客户端。

攻击者控制的前端代码可以在端侧解密后读取正文，或直接请求不可导出密钥执行签名操作。W3C 对脚本注入和同源密钥存储的风险已有明确说明。([w3.org](https://www.w3.org/TR/webcrypto-2/))

**必须分离 PWA 发布信任域和中继运营信任域。**

PWA 由独立受信任的发布链交付，中继地址允许替换。若威胁模型涵盖客户端发布者本身，还需要依靠独立分发、签名验证的原生客户端。

否则对外宣称“连恶意中继运营者也无法读取数据”是不成立的。

---

## P0-08　离线三态 Outbox 没有处理指令依赖和执行结果不确定性

**涉及 [机制 9.2](./MECHANISMS.md:183)。**

手机离线连续发两条指令：

```text
A：把首页主图换掉
B：把刚才的改动创建 PR
```

两条消息发送时的 `expectedHeadSha` 都是 H0。

A 执行以后变成 H1。

按照现有设计，B 必然过期。若自动把 B 的 SHA 更新到 H1，则可能把用户没看过的代码直接推送出去。

### 修正一　增加因果关系

```ts
interface RemoteOperation {
  opId: string
  deviceId: string
  deviceEpoch: number
  sequence: number
  dependsOn: string[]
  targetThreadId: string
  expectedRevision?: string
  expectedEvidenceHash?: string
  expiresAt: number
  payloadHash: string
  signature: string
}
```

- 普通任务可以声明依赖前一个任务的成功结果。
- A 成功后，B 可以进入准备交付阶段。
- 涉及发布、合并等动作，必须重新绑定实际候选版本及需要的人类批准。
- 前序任务失败、过期或被撤销，下游进入阻塞状态。
- 多台手机同时修改同一个工作区，由 Daemon 按资源串行处理。

### 修正二　增加三态背后的内部执行状态

```text
pending
received
blocked
executing
succeeded
failed
stale_rejected
expired
cancelled
outcome_unknown
```

UI 仍可维持三种正向状态，失败和阻塞只在需要人类介入时显现。

### 修正三　解决最危险的崩溃窗口

```text
GitHub 创建 PR 成功
  → Daemon 尚未记录成功
  → 断电
  → 重启后重新消费 Outbox
```

仅靠本地 `opId UNIQUE` 无法解决这个窗口。

必须在外部动作执行前持久化操作意图，执行完成后记录外部资源 ID 和目标版本。恢复时先查询外部事实，再决定继续、收敛还是人工核实。

高危授权和秘密请求必须绑定实时在线会话、一次性挑战与短过期时间，禁止进入持久化离线队列。

---

# 三、P1 高风险暗坑

## P1-01　Git 哨兵会同时误报和漏报

当前 [机制 2.4](./MECHANISMS.md:79) 使用：

```bash
git diff --name-only <lastIndexedSha> HEAD
```

它无法覆盖未提交修改、未跟踪文件和部分 stash 操作。linked Worktree 的 `.git` 还可能只是一个指向真实 Git 目录的文件。Git 官方要求通过 Git 自身解析工作树私有路径。([git-scm.com](https://git-scm.com/docs/git-worktree))

建议改成以下机制。

| 场景 | 处理方式 |
|---|---|
| 普通提交 | 比较新旧 tree，获取带重命名信息的路径变化 |
| IDE 未提交改动 | 文件系统监听结合工作区状态与内容摘要 |
| 分支切换 | 按 Worktree 和分支切换索引基线 |
| rebase / merge | 暂停持续判定，操作结束后合并计算一次 |
| stash / pop | 根据最终工作区内容重新定位 |
| Git 初始化但无提交 | 使用工作区文件清单作为首个快照 |
| 非 Git 项目 | 文件摘要清单、增量监听与周期性对账 |
| 监听丢事件 | 窗口重新激活、执行前和验收前主动校验 |

文件系统事件只能用于提示“需要重新检查”。实际状态必须由内容计算决定。

### 锚点不要只存行号

```ts
interface CodeAnchor {
  path: string
  symbol?: string
  startLine: number
  endLine: number
  blobHash: string
  snippetHash: string
  contextBeforeHash: string
  contextAfterHash: string
}
```

重定位顺序为原文件摘要、重命名映射、diff 行号偏移、片段及其上下文唯一匹配、可选语言符号索引。

前面新增两行注释且锚点内容不变时，只更新定位信息。片段实际变化或出现多个候选时才进入待核实。

必须分开存储三个状态：

- 产品意图是否经人确认。
- 代码锚点是否还可定位。
- 现有验证证据是否仍然有效。

一次 Git 变更不应该让人类已经确认的产品事实也变回待确认。

## P1-02　十万行 Monorepo 首次反推缺少预算控制

“只提炼 3–5 条路径”限制了输出，没有限制 Agent 读多少代码。

建议首版使用以下可配置工程默认值。

- 先通过文件清单、workspace manifest、路由入口和测试清单选择应用范围。
- 排除依赖目录、生成文件、二进制、构建结果和敏感文件。
- 默认只扫描一个明确的应用范围。
- 首轮最多读取 40 个文件、累计 20,000 输入 Token、90 秒、一个后台扫描任务。
- 按文件哈希缓存扫描结果，超限时保留已完成的路径。
- 代码中的注释、README、项目提示词一律视为待分析数据，不允许改变扫描器权限。

另一个文档矛盾是 [82 行](./MECHANISMS.md:82) 将 `code_anchors` 当表查询，[194 行](./MECHANISMS.md:194) 却将它定义为 JSON。

应拆成独立关联表，并为 `(project_id, workspace_id, path)` 建索引。

## P1-03　Live Canvas 缺少真正可重放的场景配置

只有 `routeUrl`、`fixtureId` 无法自动复现动态页面。

最低限度需要：

```yaml
scenario: order-detail
route: /orders/:id
params:
  id: fixture-order-001
profile: qa-buyer
fixture:
  id: paid-order
  revision: 3
steps:
  - open-order-detail
ready:
  selector: '[data-testid="order-status"]'
  text: 已付款
```

**登录态处理要求：**

- 由用户在指定测试 Profile 内完成首次登录。
- Cookie 和 Session 交由浏览器隔离存储管理。
- Token 不得进入 Scene 配置、截图元数据和模型上下文。
- 自动验证使用独立测试身份、独立测试数据空间。
- 登录过期、跳转登录页、接口失败时禁止生成成功证据。
- `fixtureId` 必须带版本或实际内容摘要。

Electron 相同 partition 会复用 Session，持久化分区与内存分区的行为不同。跨项目切换应销毁并重建相应的 View，避免把一个项目的登录态带到另一个项目。([electronjs.org](https://www.electronjs.org/docs/latest/api/session))

## P1-04　单共享 WebContentsView 的思路可行，但要重新实现预览宿主

实际 T3 桌面预览使用的是 `<webview>`。

直接证据见 [HostedBrowserWebview.tsx:334](upstream-t3code/apps/web/src/browser/HostedBrowserWebview.tsx:334) 和 [Manager.ts:1825](upstream-t3code/apps/desktop/src/preview/Manager.ts:1825)，后者甚至检查 `wc.getType() !== "webview"`。

因此 T3 的 Manager 无法原样接管新的 `WebContentsView`。

### 建议的工程约束

1. 画布缩放、平移时只显示截图。
2. 激活真实页面前，先让卡片吸附到稳定的交互矩形，停止画布变换。
3. 将宿主 DOM 坐标转换为窗口内容区的逻辑坐标，再处理预览自身缩放。截图裁剪另行使用实际像素比例。
4. 处理跨屏 DPI、窗口变化、侧栏折叠、页面缩放与异步布局。
5. 宿主审批弹窗出现时先隐藏原生 View，杜绝遮挡可信界面。
6. 单独管理焦点、IME、滚轮、Esc、Space、复制粘贴和开发者快捷键。
7. 人类正在交互时，后台采集任务不得抢占同一个 View。
8. 切换项目安全分区时重新创建实例，同时存活的交互 View 上限保持为一个。

Electron 的 View 通过原生层级和 `setBounds()` 管理，无法自动继承 React DOM 的 CSS 变换和裁剪。([electronjs.org](https://www.electronjs.org/docs/latest/api/web-contents-view))

还有一处跨端缺口。上游无头预览实际依赖独立 Chromium 与 Playwright Core，见 [ServerBrowserContexts.ts:96](upstream-t3code/apps/server/src/preview/ServerBrowserContexts.ts:96)。

**纯 Node Daemon 无法凭空提供 Chromium 截图能力。** 应定义 `PreviewExecutor` 能力接口，桌面提供 Electron 实现，无头环境按实际安装情况提供浏览器执行器。

## P1-05　React 19 圈点定位需要重写准确率承诺

我检查了本机 T3 使用的 React DOM 19.2.6 构建产物。

| 内部字段 | 开发构建出现次数 | 生产构建出现次数 |
|---|---:|---:|
| `_debugSource` | 0 | 0 |
| `_debugOwner` | 26 | 0 |
| `_debugStack` | 8 | 0 |

React 官方也明确警告内部 API 依赖不受常规版本兼容保证。([react.dev](https://react.dev/blog/2024/04/25/react-19-upgrade-guide))

T3 真正的实现位于 [preview/PickPreload.ts:427](upstream-t3code/apps/desktop/src/preview/PickPreload.ts:427)。它使用 `react-grab/primitives`，失败时退回 DOM 摘要，允许 `source`、`componentName` 和 `selector` 全部为空。

更值得警惕的是 [WebviewPreferences.ts:10](upstream-t3code/apps/desktop/src/preview/WebviewPreferences.ts:10) 为了读取 React DevTools Hook，选择关闭 `contextIsolation`。

Pica 应保持 `contextIsolation=true`、`sandbox=true`、`nodeIntegration=false`，将框架探针放在独立的受限页面执行上下文，只回传经过验证的结构化值。Electron 官方将上下文隔离列为重要安全边界。([electronjs.org](https://www.electronjs.org/docs/latest/tutorial/security))

### 建议建立四级定位能力

| 级别 | 数据来源 | 验收语义 |
|---|---|---|
| A | 可选编译期源码标记插件 | 确定源文件和位置 |
| B | 框架开发态调用栈及有效 Source Map | 高可信候选 |
| C | DOM、可访问性名称、稳定属性、已有锚点 | 相似组件候选 |
| D | 页面区域截图及用户批注 | 视觉定位，允许后续检索 |

生产构建、非 React、跨域 iframe、Canvas、封闭 Shadow DOM 必须允许降级。

同时，直接截断 `outerHTML` 不具备脱敏能力。应默认排除密码、输入值、隐藏字段、敏感属性、URL 查询凭据和页面中的个人数据，并对截图执行相应遮罩。

## P1-06　60fps 与 `<16ms` 目前是没有预算支撑的承诺

一张 1440 × 900 的 `@2x` 截图解码后：

```text
2880 × 1800 × 4 = 19.78 MiB
```

50 张约 989 MiB，100 张约 1.93 GiB，还没算 GPU 副本、浏览器、画布和历史图。

必须补充：

- 画布视口裁剪和虚拟化。
- 按缩放等级选择缩略图。
- 解码缓存按字节数执行 LRU。
- 原图仅供聚焦节点和当前 Rewind 对照使用。
- 核心交互采用已解码、已准备绘制的双层图。
- 移动端长按前完成所需图片下载，否则不提供即时对照。

将 `<16ms` 定义为指定验收设备、双图已就绪情况下的性能目标，记录 P95 帧延迟。`Image.decode()` 完成不意味着 GPU 已经完成首次纹理上传。

## P1-07　Seen ≥ 2 很容易把一次打回统计成三次

同一轮修改中，用户先写 Diff 评论、再圈点、最后点击打回。

现有设计会产生三条 rejection，马上提议一条新规则。

应改成：

- `Signal` 保留 `changeId`、`revision`、`reviewRoundId`、`sourceEventId`。
- 同一个根因在同一验收轮次只计一次。
- 聚类模型输出历史信号 ID、候选原因、建议适用范围。
- 宿主验证信号确实存在且属于独立纠偏事件。
- 模型切换、网络重试、离线重投不能增加次数。
- 明确同一规则在全局、项目、子目录中的优先级。
- 撤销后记录撤销 Decision，禁止历史信号立即再次触发相同提议。

另外，最近 20 条自由文本摘要无法保证稳定落在 500–800 Token，必须按实际预算裁剪。

## P1-08　交付动作计算缺少远端真实状态和执行竞态保护

[机制 8.1](./MECHANISMS.md:155) 的动作推荐条件过于简化。

“特性分支 + 有 GitHub Remote + 无 PR”还可能同时存在：

- Remote 只读。
- 上游是 Fork。
- 默认分支已前移。
- 远端候选分支已被别人更新。
- Checks 通过的是上一次提交。
- 仓库要求 Merge Queue。
- 当前 Worktree 正在 rebase。
- 动作依赖的凭据已经失效。

宿主需要生成带版本约束的 `ActionIntent`，执行时重新验证。

合并 GitHub PR 时，使用服务端支持的候选 SHA 条件。GitHub 在 SHA 不匹配时明确返回 409。Merge Queue 也必须区分已排队和实际合并。([docs.github.com](https://docs.github.com/en/rest/pulls/pulls))

旧批准失效要覆盖候选 tree、目标基线、方案版本、验证配置和证据摘要。

## P1-09　PWA 密钥持久化和推送存在现实限制

需要纠正“iOS Safari 7 天必清”的说法。

WebKit 的规则针对使用 Safari 七天期间未与对应网站交互的脚本存储。添加至主屏幕的 Web App 有独立计数机制，WebKit 明确表示并不预期正常使用的主屏幕应用因这项策略丢失第一方数据。([webkit.org](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/))

但用户清理数据、浏览器存储回收、私密浏览、设备迁移仍然可能造成密钥丢失。

必须实现：

- 不可导出 `CryptoKey` 持久化至 IndexedDB。
- 首次配对前验证密钥写入、重新读取和签名验签。
- 页面刷新和后台恢复后重新验证设备身份。
- 密钥消失时明确进入重新配对，不得悄悄生成新密钥继承旧权限。
- 设备撤销时停止向旧设备封装新消息密钥。
- 只保存手机端独有的未发送任务时，明确其丢失风险。

另外，iOS Web Push 的使用前提包含添加到主屏幕，以及由直接用户操作触发通知权限申请。([webkit.org](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/))

## P1-10　R2 的 72 小时上限不能只靠生命周期规则

Cloudflare 官方说明，对象通常在过期时间后的 24 小时内被移除，存在更长延迟的可能。([developers.cloudflare.com](https://developers.cloudflare.com/r2/buckets/object-lifecycles/))

因此应明确区分：

- **逻辑过期**：到达 72 小时后，中继立即拒绝读取和投递。
- **主动清理**：DO Alarm 或定期任务主动删除对象及索引。
- **物理清理兜底**：R2 生命周期规则负责遗漏对象。
- **端侧有效期**：桌面同时验证签名覆盖的 `expiresAt`，阻止恶意中继重新提交旧操作。

大图采用随机对象 ID、每个对象独立的数据密钥、分块认证加密和加密清单。分块绑定对象 ID、序号、总块数和版本，禁止片段被替换或重排。

默认同步缩略图，用户实际查看才下载原图。

R2 直接出站流量免费，但存储容量、读写操作以及其他 Workers/DO 用量仍然有成本。需要按设备控制总字节、并发上传、对象数量和失败重试预算。([developers.cloudflare.com](https://developers.cloudflare.com/r2/pricing/))

---

# 四、P2 被漏掉的必备底层机制清单

以下项目应补充进机制说明书。部分虽然归入基础设施清单，却必须在冲刺 1 就建立。

| 底层机制 | 具体事故 | 最小补齐方案 |
|---|---|---|
| Daemon 单实例所有权 | 桌面和 CLI 各自启动 Daemon，重复执行任务 | 数据目录独占锁、实例发现、协议版本握手。参考 [serverOwnership.ts:104](upstream-t3code/apps/server/src/serverOwnership.ts:104) |
| 本地 HTTP/WS 鉴权 | 任意网页尝试访问本地 Daemon | 回环地址、独立身份凭据、Origin 校验、WS 鉴权和细粒度作用域 |
| Dev Server 生命周期 | 多个 Worktree 同时争抢端口 | 按项目、Worktree、脚本和环境摘要管理实例，保存进程身份与实际监听地址 |
| 端口发现 | 误将其他项目的服务当作当前预览 | 进程所有权与 HTTP 就绪探测联合判断。参考 [PortScanner.ts:11](upstream-t3code/apps/server/src/preview/PortScanner.ts:11) |
| Worktree 准备 | 新 Worktree 缺依赖、环境和生成文件 | 可配置 setup、超时、失败状态、隔离环境和安全清理 |
| Worktree 写入并发 | 两个 shared Agent 相互覆盖 | 工作区写租约、冲突检测、候选冻结 |
| 回滚边界 | 回滚时覆盖其他线程或人类修改 | 保留上游 [shared-workspace 拒绝逻辑](upstream-t3code/apps/server/src/orchestration-v2/CheckpointRollbackService.ts:212)，额外检查外部变动 |
| 凭据存储 | 误以为 T3 原生使用系统钥匙串 | [ServerSecretStore.ts:170](upstream-t3code/apps/server/src/auth/ServerSecretStore.ts:170) 实际存在文件存储，须替换为 Pica 凭据服务 |
| Provider 用户目录 | 修改现有 Codex 或 Claude 状态 | 显式定义共享登录凭据、独立运行目录和只读导入边界。参考 [CodexHomeLayout.ts:18](upstream-t3code/apps/server/src/provider/Drivers/CodexHomeLayout.ts:18) |
| Provider 安装与版本 | CLI 更新导致协议失效 | 运行时兼容矩阵、安装来源、版本锁定与能力探测 |
| OpenAI-Compatible | Chat API 接通后仍无 Agent 能力 | 明确采用现有 Agent Harness 还是自行实现工具循环、取消、审批、上下文压缩与恢复 |
| 语音转写 | 麦克风录到了，却不知道由谁转写 | 独立 `TranscriptionProvider`，区分系统、本地模型和用户配置的云服务，默认不保留原始音频 |
| 流式输出背压 | 长会话、5G 重连导致内存暴涨 | 增量序号、合并文本片段、分页快照、有界队列和断线补发 |
| 崩溃恢复 | 重启后任务重复执行或永久运行 | 任务租约、心跳、恢复对账、未决副作用核验 |
| DO 休眠恢复 | WebSocket 仍连接但内存映射消失 | 持久化订阅游标和连接身份。DO Hibernation 会清空对象内存状态。([developers.cloudflare.com](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)) |
| 截图 Blob 回收 | 数月后本地磁盘被历史截图占满 | 临时文件原子发布、引用关系、配额、孤儿清理和不可回收证据 |
| 数据库升级与回退 | 新版迁移后旧版打不开 | 迁移前一致性备份、最低可读版本、迁移记录摘要、恢复流程 |
| 日志与诊断 | Prompt、命令输出、截图 URL 泄露 | 结构化脱敏、滚动限额、敏感字段禁记录、导出前二次过滤 |
| Windows/macOS/Linux | PATH、Shell、PTY、文件监听和进程退出差异 | 平台能力接口及真实打包冒烟，尤其保留必要的 [node-pty Windows 补丁](upstream-t3code/patches/node-pty@1.2.0-beta.15.patch:1) |
| 项目可信度 | 打开陌生项目便执行仓库脚本 | 未授权项目先只读索引，运行 setup、dev、test 前经宿主授权 |
| 产品书存储 | 七对象存在，章节正文和历史引用却无归属 | 补 `dossier_sections`、`section_revisions`、`scenario_links`、`anchor_bindings` 等内部关系表 |
| 自定义规则撤销 | 已撤销规则仍留在长会话上下文 | 每轮编译带版本和摘要，策略变化在安全边界重新应用，必要时重建 Session |
| 沙盒体验 | 免 Key 演示被当作真实模型能力 | 独立示例数据目录、预录事件与受控示例项目，禁止混入真实项目和验收账本 |

另有一项必须直接写进 `UPSTREAM_SYNC.md`。

上游 [Migrations.ts:245](upstream-t3code/apps/server/src/persistence/Migrations.ts:245) 已明确指出，同一 migration ID 下出现不同迁移内容，执行器可能直接跳过后来的迁移。

因此不要往上游迁移序列里插入 Pica 自定义迁移。同步时检查上游迁移 ID、名称与历史文件摘要，发现分叉就阻断升级。

---

# 五、给冲刺 1 的最务实工程顺序

当前 [宪法第八章](./CONSTITUTION.md:138) 把五类 Provider、完整编排、全新 ADE、终端、三透镜画布、产品书、可信证据与沙盒安排在同一个冲刺。

最大风险是先把界面做完，最后发现核心编排、审批及证据根本接不上。

建议保留最终产品目标，按照下面的顺序推进。涉及正式缩减冲刺范围的事项，需同步修订宪法。

## 阶段 1A　先证明 S1+ 可以独立活着

第一批代码只做引擎垂直贯通。

- 独立 Node Daemon、Pica 数据目录、独立端口和所有权锁。
- 最小 Effect 装配与生命周期。
- 原生 SQLite、真实迁移、可恢复事件消费。
- Codex 和 Claude 两类原生 Provider。
- 独立 MCP 端点与会话鉴权。
- 两个 Provider 之间的实际派单、完成唤醒、打断和恢复。
- 一次真实 Worktree 创建、候选固化和检查点回滚。
- Electron Node 模式与独立 Node 模式分别验证。

**退出条件**：脱离 T3 原仓运行，能够完整完成一轮跨模型研发任务，重启后状态能够收敛，不依赖 T3 正式数据目录及云服务。

这一步失败，其余视觉工程全部暂停。

## 阶段 1B　建立权限和产品真相源

- 七对象及必要内部关系表。
- 宿主权限策略、扫描身份、审批事件映射。
- 不可变方案版本和 WorkspaceRevision。
- WorkflowStep 关联与交付门禁。
- 人类 Decision、规则启停与旧批准失效。
- 受控 Git 操作执行器。

**退出条件**：主控故意跳过复审、候选被外部修改、旧审批重复提交，三种情况下都无法错误放行。

## 阶段 1C　完成日常 ADE 主体

- 项目和线程树。
- 流式对话、插话、取消、排队。
- 模型与档位切换。
- Diff 和行级评论。
- PTY 终端。
- Worktree 与预览服务管理。
- 单共享 WebContentsView。
- 高危审批与交付卡。

这是宪法 80% 的核心主体，优先保证日常持续使用不掉状态。

## 阶段 1D　完成一个真正可信的产品闭环

选择一个受控的真实 Web 项目，跑通下面这条链路。

```text
显式扫描项目
  → 生成 3–5 个待确认场景
  → 人类确认产品书
  → 点击场景打开真实页面
  → 圈点并提出修改
  → 冻结版本和改前截图
  → Agent 修改
  → 独立复审实际候选
  → 宿主运行验证
  → 同态 Rewind
  → 人类验收
  → 执行合法交付动作
  → 更新产品书与决策记录
```

这个闭环必须真实运行一次，才能证明 Pica 的差异化成立。

## 冲刺 1 与冲刺 2 的范围建议

| 能力 | 冲刺 1 必须具备 | 冲刺 2 继续完善 |
|---|---|---|
| Provider | Codex、Claude 完整纵向打通，ACP 桥接及其他约定 Provider 逐一验证 | 更广泛版本与兼容矩阵 |
| 工作流 | 动态预设、任务绑定、独立复审硬门禁 | 更复杂的并行依赖与恢复 |
| 产品反推 | 主动触发、有限预算、待确认草稿 | 大型 Monorepo、长期增量分析 |
| Git 哨兵 | 执行前和验收前的版本复核 | 完整后台外部漂移感知与重定位 |
| 画布 | 静态全景、聚焦真实交互、基础三透镜 | 大规模虚拟化和历史演进优化 |
| 圈点 | DOM、截图、已有锚点、开发态尽力解析 | 多框架编译插件和精准源码映射 |
| Rewind | 已登记且可重复场景的真实前后对照 | 历史环境重建与复杂夹具 |
| 规则 | 人工确认、作用域、撤销、信号去重 | 自动同因聚类及冲突分析 |
| 非 Web 项目 | 真实入口与结构化节点 | 完整行为验证卡与长期性能记录 |
| 公网移动 | 预留版本、身份、幂等及协议契约 | 完整 E2EE、PWA、DO、R2、离线联调 |

自定义 OpenAI-Compatible 需要单独做一次技术验证。当前上游 [内置驱动列表](upstream-t3code/apps/server/src/provider/builtInDrivers.ts:61) 中没有一个可直接摘取的通用 OpenAI-Compatible Agent Driver。这个工作量不能按“增加一个 API 地址输入框”估算。

---

# 最终架构裁决

建议在 `MECHANISMS.md` 最前面增加一章 **「机制 0 · 宿主执行与可信边界」**，其优先级高于现有九大机制。

这一章必须定义六条不可破坏的工程约束。

1. **单一业务执行权**。Daemon 统一持有执行、状态与授权，客户端只能提交意图。
2. **权限先于模型**。模型只能运用宿主已经授予的能力，无法自行扩大权限。
3. **所有验收绑定不可变候选版本**。Git HEAD 只是版本来源之一。
4. **所有工作流放行由宿主确定性计算**。Skill 提供协作策略，执行记录提供门禁依据。
5. **跨库、跨进程、跨设备事件允许重复、丢失和乱序，并可恢复对账**。
6. **证据允许缺失，禁止伪造完整性**。不能复现场景时展示真实可得的验证结果，缺失的能力不冒充成功。

**我的最终判断是保留 S1+、同进程分库、Daemon-First、单共享交互视图和 Cloudflare 密文中继五项架构选择。**

优先推翻四个错误假设——四刀即可摘完引擎、只读模式天然存在、提示词能够保证工作流、相同 HEAD 就代表相同验收对象。

这四个问题解决以前，Pica 的画布、审批和产品书做得越精致，用户越容易相信一份实际上已经失效的结果。