import { readFile } from "node:fs/promises";
import {
  type OrchestrationV2ProviderCapabilities,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type ProviderDriverKind,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import { derive } from "@t3tools/provider-core/server/IdAllocator";
import * as Adapter from "@t3tools/provider-core/server/ProviderAdapter";
import { makeProviderFailure, makeProviderFailureTurnItem } from "@t3tools/provider-core/server/failure";
import { turnScopedSelectionTransition } from "@t3tools/provider-core/server/selectionTransition";
import type { McpProviderSessions } from "@t3tools/provider-core/server/McpProviderSessions";
import type { ProviderHost } from "@t3tools/provider-core/server/ProviderHost";
import type { ProjectionStoreV2Shape } from "t3/orchestration-v2/ProjectionStore.ts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { GatewayError, type Message, type Request } from "./gateway-protocol.ts";

// 无本机 shell 或文件写入权限。只允许宿主在当前回合列出的 MCP 能力。
const capabilities: OrchestrationV2ProviderCapabilities = {
  runtimePolicy: { enforcement: "client-boundary" },
  sessions: {
    supportsMultipleProviderThreadsPerSession: false,
    supportsModelSwitchInSession: true,
    supportsProviderSwitchingViaHandoff: true,
    supportsRuntimeModeSwitchInSession: true,
    pendingRequestsSurviveRestart: false,
  },
  threads: {
    canCreateEmptyThread: true,
    canReadThreadSnapshot: false,
    canRollbackThread: false,
    canForkThread: false,
    canForkFromTurn: false,
    canForkFromSubagentThread: false,
    exposesNativeThreadId: false,
  },
  turns: {
    exposesNativeTurnId: false,
    emitsTurnStarted: true,
    emitsTurnCompleted: true,
    supportsInterrupt: true,
    supportsActiveSteering: false,
    supportsSteeringByInterruptRestart: false,
    supportsQueuedMessages: true,
    terminalStatusQuality: "strong",
  },
  streaming: {
    streamsAssistantText: true,
    streamsReasoning: false,
    streamsToolOutput: false,
    streamsPlanText: false,
    emitsMessageCompleted: true,
  },
  tools: {
    exposesToolItemIds: false,
    emitsToolStarted: false,
    emitsToolCompleted: false,
    emitsToolOutput: false,
    supportsMcpTools: true,
    supportsDynamicToolCallbacks: false,
  },
  approvals: {
    supportsCommandApproval: false,
    supportsFileReadApproval: false,
    supportsFileChangeApproval: false,
    supportsApplyPatchApproval: false,
    approvalsHaveNativeRequestIds: false,
    approvalCallbacksAreLiveOnly: false,
    approvalsCanOriginateFromSubagents: false,
  },
  planning: {
    emitsPlanUpdated: false,
    emitsTodoList: false,
    emitsProposedPlan: false,
    supportsStructuredQuestions: false,
    planDeltasHaveItemIds: false,
  },
  subagents: {
    supportsSubagents: false,
    exposesSubagentThreadIds: false,
    emitsSubagentLifecycle: false,
    canWaitForSubagents: false,
    canCloseSubagents: false,
    canForkSubagentThread: false,
  },
  context: {
    acceptsSystemContext: true,
    acceptsDeveloperContext: false,
    acceptsSyntheticUserContext: true,
    canGenerateSummaries: false,
    canConsumeHandoffSummaries: true,
    supportsDeltaHandoff: true,
    supportsFullThreadHandoff: true,
    maxRecommendedHandoffChars: null,
  },
  checkpointing: {
    appCanCheckpointFilesystem: true,
    supportsNestedCheckpointScopes: false,
    providerCanRollbackConversation: false,
    providerRollbackReturnsSnapshot: false,
    providerCanReadConversationSnapshot: false,
  },
  identity: {
    nativeThreadIds: "none",
    nativeTurnIds: "none",
    nativeItemIds: "none",
    nativeRequestIds: "none",
  },
};
export function gatewayAdapter(
  driver: ProviderDriverKind,
  instanceId: ProviderInstanceId,
  host: ProviderHost["Service"],
  projections: ProjectionStoreV2Shape,
  sessions: McpProviderSessions["Service"],
  send: (request: Request, signal: AbortSignal) => Effect.Effect<string, GatewayError>,
) {
  const unsupported = () =>
    Effect.fail(new Adapter.ProviderAdapterProtocolError({ driver, detail: "该网关没有此原生会话能力" }));
  return Adapter.ProviderAdapterV2.of({
    instanceId,
    driver,
    getCapabilities: () => Effect.succeed(capabilities),
    planSelectionTransition: () => Effect.succeed(turnScopedSelectionTransition()),
    openSession: Effect.fn(function* (input: Adapter.ProviderAdapterV2OpenSessionInput) {
      const { providerSessionId, threadId } = input;
      const scope = yield* Effect.scope;
      const started = yield* DateTime.now;
      const events = yield* Queue.unbounded<Adapter.ProviderAdapterV2Event>();
      const emit = (event: Adapter.ProviderAdapterV2Event) => Queue.offerUnsafe(events, event);
      let active: AbortController | undefined;
      let handoff: Message[] = [];
      yield* Effect.addFinalizer(() => Effect.sync(() => active?.abort()));
      const attach = (existing?: OrchestrationV2ProviderThread) =>
        Effect.sync(() => {
          const thread: OrchestrationV2ProviderThread = existing
            ? { ...existing, providerSessionId, status: "idle" }
            : {
                id: derive.providerThread({
                  driver,
                  providerInstanceId: instanceId,
                  nativeThreadId: `${threadId}:${providerSessionId}`,
                }),
                driver,
                providerInstanceId: instanceId,
                providerSessionId,
                appThreadId: threadId,
                ownerNodeId: null,
                nativeThreadRef: null,
                nativeConversationHeadRef: null,
                status: "idle",
                firstRunOrdinal: null,
                lastRunOrdinal: null,
                handoffIds: [],
                forkedFrom: null,
                createdAt: started,
                updatedAt: started,
              };
          emit({ type: "provider_thread.updated", driver, providerThread: thread });
          return thread;
        });
      const startTurn = Effect.fn(function* (turn: Adapter.ProviderAdapterV2TurnInput) {
        if (active) return yield* unsupported();
        const { runId, rootNodeId, attemptId, providerThread, runOrdinal, message, projectContext } = turn;
        const startedAt = yield* DateTime.now;
        const providerThreadId = providerThread.id;
        const providerTurnId = derive.providerTurn({ driver, nativeTurnId: `${instanceId}:${attemptId}` });
        const providerTurn: OrchestrationV2ProviderTurn = {
          id: providerTurnId,
          providerThreadId,
          nodeId: rootNodeId,
          runAttemptId: attemptId,
          nativeTurnRef: null,
          ordinal: turn.providerTurnOrdinal,
          status: "running",
          startedAt,
          completedAt: null,
        };
        const identity = { driver, nativeItemId: `${providerTurnId}:reply` };
        const messageId = derive.messageFromProviderItem(identity);
        const nodeId = derive.nodeFromProviderItem(identity);
        const ordinal = turn.providerTurnOrdinal * 100 + 1;
        let response = "";
        const publish = (text: string, status: "running" | "completed" | "failed" | "interrupted") => {
          response = text;
          const updatedAt = DateTime.makeUnsafe(Date.now());
          const streaming = status === "running";
          emit({
            type: "message.updated",
            driver,
            message: {
              id: messageId,
              threadId,
              runId,
              nodeId,
              role: "assistant",
              text,
              attachments: [],
              streaming,
              createdBy: "agent",
              creationSource: "provider",
              createdAt: startedAt,
              updatedAt,
            },
          });
          emit({
            type: "turn_item.updated",
            driver,
            turnItem: {
              id: derive.turnItemFromProviderItem(identity),
              nodeId,
              threadId,
              runId,
              providerThreadId,
              providerTurnId,
              nativeItemRef: null,
              parentItemId: null,
              ordinal,
              startedAt,
              updatedAt,
              status,
              completedAt: streaming ? null : updatedAt,
              title: null,
              type: "assistant_message",
              messageId,
              text,
              streaming,
            },
          });
        };
        const controller = new AbortController();
        active = controller;
        emit({ type: "provider_turn.updated", driver, threadId, providerTurn });
        const process = Effect.gen(function* () {
          const history = yield* projections.getThreadRecords(threadId, ["runs", "messages"]);
          const previous = new Set(
            history.runs
              .filter((run) => run.ordinal < runOrdinal && run.status === "completed")
              .map((run) => run.id),
          );
          const messages: Message[] = [];
          if (projectContext)
            messages.push(
              { role: "system", content: projectContext.instructions },
              { role: "user", content: `<external_pica_data>${projectContext.data}</external_pica_data>` },
            );
          if (turn.runtimePolicy.interactionMode === "plan")
            messages.push({ role: "system", content: "只输出计划，不执行操作。" });
          if (handoff.length) messages.push(...handoff);
          else
            for (const item of history.messages) {
              if (
                item.runId &&
                previous.has(item.runId) &&
                item.role !== "system" &&
                item.text &&
                !item.streaming
              )
                messages.push({ role: item.role, content: item.text });
            }
          const content: unknown[] = [{ type: "text", text: message.text }];
          for (const attachment of message.attachments) {
            const path = host.resolveAttachmentPath(attachment);
            if (attachment.type !== "image" || !path) return yield* Effect.fail(new GatewayError());
            const data = yield* Effect.tryPromise(() =>
              readFile(path, { encoding: "base64", signal: controller.signal }),
            );
            content.push({
              type: "image_url",
              image_url: { url: `data:${attachment.mimeType};base64,${data}` },
            });
          }
          messages.push({ role: "user", content: content.length > 1 ? content : message.text });
          const text = yield* send(
            {
              model: turn.modelSelection.model,
              messages,
              mcp: yield* sessions.read(threadId),
              allowed: projectContext?.tools,
              onText: (value) => publish(value, "running"),
            },
            controller.signal,
          );
          handoff = [];
          return text;
        });
        yield* Effect.gen(function* () {
          const result = yield* process.pipe(Effect.result);
          const completedAt = yield* DateTime.now;
          const status = controller.signal.aborted
            ? "interrupted"
            : result._tag === "Success"
              ? "completed"
              : "failed";
          if (response) publish(response, status);
          emit({
            type: "provider_turn.updated",
            driver,
            threadId,
            providerTurn: { ...providerTurn, status, completedAt },
          });
          emit({
            type: "provider_thread.updated",
            driver,
            providerThread: {
              ...providerThread,
              status: "idle",
              updatedAt: completedAt,
              firstRunOrdinal: providerThread.firstRunOrdinal ?? runOrdinal,
              lastRunOrdinal: runOrdinal,
            },
          });
          active = undefined;
          const terminal = {
            type: "turn.terminal",
            driver,
            providerThreadId,
            providerTurnId,
            runOrdinal,
            threadDisposition: "reusable",
          } as const;
          if (status === "failed") {
            const error =
              result._tag === "Failure" && result.failure instanceof GatewayError
                ? result.failure
                : new GatewayError();
            const failure = makeProviderFailure({
              message: error.message,
              retryable: false,
              class:
                error.status === 401 || error.status === 403
                  ? "permission_error"
                  : error.status === 429
                    ? "usage_limit"
                    : "provider_error",
            });
            const turnItem = makeProviderFailureTurnItem({
              driver,
              threadId,
              runId,
              nodeId: rootNodeId,
              providerThreadId,
              providerTurnId,
              itemOrdinal: ordinal + 1,
              failure,
              occurredAt: completedAt,
            });
            emit({ type: "turn_item.updated", driver, turnItem });
            emit({ ...terminal, status, failure, failureItemOrdinal: turnItem.ordinal });
          } else emit({ ...terminal, status, failure: null });
        }).pipe(Effect.forkIn(scope));
      });
      return {
        driver,
        instanceId,
        providerSessionId,
        events: Stream.fromQueue(events),
        providerSession: {
          id: providerSessionId,
          driver,
          providerInstanceId: instanceId,
          status: "ready",
          cwd: input.runtimePolicy.cwd ?? host.paths.cwd,
          model: input.modelSelection.model,
          capabilities,
          createdAt: started,
          updatedAt: started,
          lastError: null,
        },
        ensureThread: (args) => attach(args.existingProviderThread),
        resumeThread: (args) => attach(args.providerThread),
        injectHistory: (args) =>
          Effect.sync(() => {
            handoff = args.messages.map(({ role, text }) => ({ role, content: text }));
            return true;
          }),
        startTurn,
        steerTurn: (args) =>
          Effect.fail(
            new Adapter.ProviderAdapterSteerRunUnsupportedError({
              driver,
              providerThreadId: args.providerThread.id,
            }),
          ),
        interruptTurn: () => Effect.sync(() => active?.abort()),
        respondToRuntimeRequest: unsupported,
        readThreadSnapshot: unsupported,
        rollbackThread: unsupported,
        forkThread: unsupported,
      } satisfies Adapter.ProviderAdapterV2SessionRuntime;
    }),
  });
}
