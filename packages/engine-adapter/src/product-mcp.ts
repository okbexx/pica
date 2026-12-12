import { createHash, randomUUID } from "node:crypto";
import type { ProductStore } from "@pica/product-store";
import { OrchestratorMcpFailure, TrimmedNonEmptyString } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import { toolkitRegistration } from "t3/mcp/McpHttpServer.ts";
import { McpInvocationContext } from "t3/mcp/McpInvocationContext.ts";
import * as Access from "t3/mcp/McpToolAccess.ts";
import { readCaller } from "t3/mcp/threadAccess.ts";
import { ProjectStoreV2 } from "t3/orchestration-v2/ProjectStore.ts";
import { ThreadManagementService } from "t3/orchestration-v2/ThreadManagementService.ts";
import { OrchestrationEventStore } from "t3/persistence/OrchestrationEventStore.ts";
import { scenario } from "./product-contract.ts";
import { openSpace } from "./product-scope.ts";
import { preferences } from "./product-settings.ts";
import { userTask } from "./product-skills.ts";
import { digestOf, registerNode } from "./product-workspace.ts";
import { recordScene } from "./product-scene.ts";

const key = TrimmedNonEmptyString.check(Schema.isMaxLength(256));
const text = TrimmedNonEmptyString.check(Schema.isMaxLength(120_000));
const shared = {
  dependencies: [McpInvocationContext, ThreadManagementService, ProjectStoreV2, OrchestrationEventStore],
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
};
const sectionTool = Tool.make("pica_propose_section", {
  ...shared,
  description: "为当前项目提交待审的产品书章节。沿用原章节 id，提供完整候选正文，不能直接确认。",
  parameters: Schema.Struct({ id: key, title: key, body: text }),
  success: Schema.Struct({ id: key, revision: Schema.Int }),
}).annotate(Tool.Strict, true);
const scenarioTool = Tool.make("pica_propose_scenario", {
  ...shared,
  description:
    "当前项目画布。先用 node 提议场景，再用 link 连接已有节点。两者每次只传一个，源码限项目相对路径。",
  parameters: Schema.Struct({
    node: Schema.optionalKey(
      Schema.Struct({
        id: key,
        title: key,
        entry: text,
        sourcePath: Schema.optionalKey(key),
        symbol: Schema.optionalKey(key),
      }),
    ),
    link: Schema.optionalKey(Schema.Struct({ fromId: key, toId: key })),
  }),
  success: Schema.Struct({ id: key }),
}).annotate(Tool.Strict, true);
const feedbackTool = Tool.make("pica_propose_feedback", {
  ...shared,
  description:
    "记录当前项目反馈。若用户明确纠偏，额外传稳定主题 topic、拟议规则 suggestion、范围 scope。仅在纠偏明确指向一个已有场景时传 scenarioId。同主题每回合只计一次，达到阈值仍须人工裁决。",
  parameters: Schema.Struct({
    text,
    topic: Schema.optionalKey(key),
    suggestion: Schema.optionalKey(text),
    scope: Schema.optionalKey(key),
    scenarioId: Schema.optionalKey(key),
  }),
  success: Schema.Struct({ id: key, seen: Schema.Int, proposed: Schema.Boolean }),
}).annotate(Tool.Strict, true);
const toolkit = Toolkit.make(sectionTool, scenarioTool, feedbackTool);
const failure = () =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message: "提议无效，请检查当前项目中的标识、相对路径和参数。",
  });

// actsAsCaller 会验证回合存活、调用者实例和归档状态。所有来源及 Seen 计数均取自该回合。
export function productMcp(store: ProductStore) {
  const current = Effect.gen(function* () {
    const { caller } = yield* readCaller();
    if (!caller?.activeRunId) return yield* failure();
    const space = yield* openSpace(store, caller.projectId).pipe(Effect.mapError(failure));
    return { ...space, caller, threadId: caller.id, runId: caller.activeRunId };
  });
  const handlers = Access.toLayer(toolkit, {
    pica_propose_section: Access.actsAsCaller((input) =>
      Effect.gen(function* () {
        const { repo, threadId } = yield* current;
        return yield* Effect.try({
          try: () =>
            repo.transaction(() => {
              const { id, revision } = repo.proposeSection(input);
              repo.log("section.propose", id, threadId);
              return { id, revision };
            }),
          catch: failure,
        });
      }),
    ),
    pica_propose_scenario: Access.actsAsCaller(({ node, link }) =>
      Effect.gen(function* () {
        const { repo, threadId, root } = yield* current;
        if (!!node === !!link) return yield* failure();
        if (link)
          return yield* Effect.try({
            try: () =>
              repo.transaction(() => {
                if (repo.connectScenarios(link.fromId, link.toId))
                  repo.proposeLink(link.fromId, link.toId, threadId);
                recordScene(repo, repo.log("scenario.link", link.fromId, threadId));
                return { id: link.fromId };
              }),
            catch: failure,
          });
        const checked = scenario.safeParse(node);
        if (!checked.success) return yield* failure();
        const proposal = {
          ...checked.data,
          sourcePath: checked.data.sourcePath ?? null,
          symbol: checked.data.symbol ?? null,
        };
        const path = proposal.sourcePath;
        const digest = path
          ? yield* Effect.tryPromise({ try: () => digestOf(root, path), catch: failure })
          : null;
        return yield* Effect.try({
          try: () =>
            repo.transaction(() => {
              const initial = !repo.listScenarios().some((s) => s.id === proposal.id);
              if (initial) registerNode(repo, proposal, digest);
              repo.proposeScenario(proposal, threadId, initial);
              recordScene(repo, repo.log("scenario.propose", proposal.id, threadId));
              return { id: proposal.id };
            }),
          catch: failure,
        });
      }),
    ),
    pica_propose_feedback: Access.actsAsCaller(({ text, topic, suggestion, scope, scenarioId }) =>
      Effect.gen(function* () {
        const { repo, threadId, runId, project, caller } = yield* current;
        if ((topic || suggestion || scope || scenarioId) && !(topic && suggestion && scope)) return yield* failure();
        if (topic) {
          const threads = yield* ThreadManagementService;
          const { runs, messages } = yield* threads
            .getProjectThreadRecords({ projectId: caller.projectId, threadId }, ["runs", "messages"])
            .pipe(Effect.mapError(failure));
          const run = runs.find((item) => item.id === runId);
          const message = messages.find((item) => item.id === run?.userMessageId);
          if (!run || !message || !userTask(run, message, caller.lineage.relationshipToParent === "subagent"))
            return yield* failure();
          const skill = repo.skillFor(threadId, run.userMessageId);
          if (skill === "pica-bootstrap-product" || skill === "pica-sync-drift") return yield* failure();
        }
        const { seenThreshold, suggestRules } = preferences(store, project.id).values;
        if (topic && !suggestRules) return yield* failure();
        return yield* Effect.try({
          try: () =>
            repo.transaction(() => {
              if (scenarioId && !repo.listScenarios().some((s) => s.id === scenarioId)) throw new Error("场景不存在");
              const id = topic
                ? createHash("sha256")
                    .update(JSON.stringify([runId, topic]))
                    .digest("hex")
                : randomUUID();
              const { seen, inserted } = topic
                ? repo.noteCorrection(topic, runId, text)
                : { seen: 0, inserted: true };
              if (!inserted) return { id, seen, proposed: false };
              repo.addSignal({ id, text, source: threadId });
              const sequence = repo.log("signal.add", id, threadId);
              if (scenarioId) recordScene(repo, sequence, { reworkId: scenarioId });
              if (seen >= seenThreshold && suggestion && scope) {
                repo.suggestRule({ id, text: suggestion, source: threadId, scope, seen }, topic);
              }
              return { id, seen, proposed: repo.listSuggestions().some((s) => s.id === id) };
            }),
          catch: failure,
        });
      }),
    ),
  });
  return toolkitRegistration(toolkit, handlers);
}
