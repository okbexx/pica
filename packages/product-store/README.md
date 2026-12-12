# Pica 产品库

Daemon 取得独立数据目录锁后调用 `openProductStore(dataDir)`，退出时调用 `close()`。目录校验和进程锁由宿主负责。包入口为 `src/index.ts`，运行时只使用 Node 内置模块，数据库固定为该目录内的 `pica.sqlite`。

## 接入引擎

```ts
import { openProductStore } from "@pica/product-store";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { OrchestrationEventStore } from "t3/persistence/OrchestrationEventStore.ts";

const consume = (dataDir: string) => Effect.gen(function* () {
  const store = yield* Effect.acquireRelease(
    Effect.sync(() => openProductStore(dataDir)),
    (db) => Effect.sync(() => db.close()),
  );
  const events = yield* OrchestrationEventStore;
  yield* events.streamApplicationEvents({ afterSequence: store.getLastEventSeq() }).pipe(
    Stream.groupedWithin(256, "50 millis"),
    Stream.runForEach((batch) => Effect.sync(() => store.consumeEvents(batch))),
  );
});
```

示例在引擎适配层的 Effect 作用域内运行，每批可直接传上游 `ApplicationStoredEvent[]`。启动时需先追平的场合，用 `readApplicationEvents` 补到指定 `throughSequence`，再从新游标订阅。`EventStoreV2.read` 只有线程事件，会漏掉项目事件。

单个消费者按全局序号升序传入已提交事件，保留上游自然产生的序号间隔，不按项目或线程过滤。每批同步投影项目创建、改名和归档，线程事件只推进游标。数据、搜索索引和 `last_event_seq` 同事务提交，失败后可从 `getLastEventSeq()` 重读，已提交的序号会跳过。项目删除后从 `listProjects()` 隐藏，原有产品记录保留。

## 项目接口

`store.getProject(id)` 读取项目，`store.project(id)` 取得限定项目的仓库。独立使用时，`store.createProject({ id, title, definition })` 创建并直接返回该仓库。接入上游后由项目事件建立项目，其他对象的 ID 由调用方提供，在同一项目和对象类型内唯一。

| 内容 | 项目仓库方法 |
| --- | --- |
| 项目定义 | `setDefinition(definition, confirmation)`，引擎改名时保留定义 |
| 产品书 | `proposeSection`、`confirmSection`、`getSection`、`listSections` |
| 场景与连线 | `putScenario`、`connectScenarios`、`listScenarios`、`listLinks` |
| 信号与改动 | `addSignal`、`listSignals`、`createChange`、`listChanges` |
| 批准方案 | `approvePlan(changeId, plan, confirmation)` 返回递增版本号，`listPlans(changeId)` 保留历次意图、约束和排除项 |
| 证据 | `addEvidence`、`listEvidence`，保存场景、改动、实测条件、采集时间和资源引用 |
| 裁决 | `recordDecision`、`listDecisions`，与批准方案一样只允许追加 |
| 规则 | `confirmRule`、`setRuleEnabled`、`revokeRule`、`listRules`，注入上下文时仅选 `enabled`，撤销后保留来源且不可重启用 |
| 搜索 | `search(term)` 按项目匹配各对象的标题和正文。三字符起用 FTS5 `trigram` 短语匹配，一两字符按 Unicode 码点计数，用转义后的 `LIKE` |

宿主从可信人工操作构造 `HumanConfirmation`，包含 `actor: "human"`、`confirmed: true` 和 `by`。这些值不从 Agent 参数透传。模型可调用 `proposeSection({ id, title, body })` 提交 `inferred` 初稿，后续反推只会把已确认章节的建议放进 `proposal`，搜索仍命中原正文。人工采纳使用 `confirmSection(id, revision, confirmation)`，手改后传入第四个参数 `{ title, body }`。`revision` 必须取自用户审阅的快照，版本冲突时重新展示差异。

在包目录使用 Node 24 运行 `node --run typecheck`、`node --run test`、`node --run build`。测试在独立临时目录建库并自动清理。

## 本机工作台与提案

`engine-adapter` 的 `product-client.ts` 导出 `connectProduct`、`ProductHost`、`ProductAction` 和 `productCommands`。桌面主进程用与引擎相同的启动回执创建客户端。产品接口只接受同一回环 Daemon 的宿主授权头，预载仅向工作台主框架暴露白名单。文件导入和连接器令牌通过主进程单独处理，网页和预览访客没有访问权。

- 项目从引擎投影取得。刚创建或更名时按需补读全部已提交应用事件。线程归属、回合与子任务进度由引擎实时提供。产品库只记录产品活动和线程绑定的批准版本。
- `snapshot` 读取项目产品数据，`edit` 在事务中写入并返回新快照。章节顺序和修订号分别维护，删除重建后旧确认失效。场景和连线建议保留来源，已确认场景不会被模型静默覆盖。证据图片通过项目内证据标识单独读取，只有最新一组同场景、同改动、同线程和同取景条件的图可配对。
- `preferences` 和 `configure` 读取、设置及重置全局默认和项目覆写。检索索引包含批准方案和未归档记忆。`entry` 读取独立导入的历史文本，历史不会自动进入模型上下文。
- `launch` 经上游线程服务显式启动内置 Skill。`skill_launches` 按项目、线程与首条消息标识绑定任务。Provider 启动回合时读取当前预设、已确认的启用规则和线程绑定的方案版本。`context` 仅供人审阅，不拼接到用户消息。MCP 注册 `pica_propose_section`、`pica_propose_scenario`、`pica_propose_feedback` 三项提案工具，均要求活动线程凭据。重复纠偏按回合去重，达到阈值后仅产生待审规则。
- `task_dispatches` 只记录任务、触发来源、派发结果及线程与运行标识。`taskHistory` 按创建时间隔离重建的任务，再从引擎回查运行终态。Cron 和原有间隔、指定星期调度共用上游服务。
- `delivery` 以项目目标、工作树来源、Git 配置或远端默认分支计算候选。`mergeLocal` 核对确认时的来源、目标、工作区、提交和权限。`gitIdentity` 只读，`setGitIdentity` 仅写本地仓库。

根目录执行 `pnpm --filter @pica/engine-adapter build` 后运行 `node packages/engine-adapter/product-smoke.mjs`。该命令使用临时用户目录、独立回环端口和不可用的驱动，检查真实宿主与 MCP、设置重启、源码复验、同态截图、外部连接器发现和只读历史导入。
