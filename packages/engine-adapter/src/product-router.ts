import { timingSafeEqual } from "node:crypto";
import type { ProductStore } from "@pica/product-store";
import type { OrchestrationV2RunStatus } from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { makeCompanion } from "./companion.ts";
import * as SqlClient from "effect/sql/SqlClient";
import { HttpIncomingMessage, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { ThreadManagementService } from "t3/orchestration-v2/ThreadManagementService.ts";
import {
  delivery,
  gitAccounts,
  gitIdentity,
  loginGitAccount,
  mergeLocal,
  publish,
  setGitIdentity,
  validateTarget,
} from "./product-git.ts";
import { z } from "zod";
import { makeProviderAuth, providerAccounts, providerInstall, setProviderSecret } from "./provider-auth.ts";
import { discover, setConnectorToken, share } from "./product-connectors.ts";
import { inputs, type ProductInput } from "./product-contract.ts";
import { importHistory } from "./product-history.ts";
import { openSpace, projectThread } from "./product-scope.ts";
import { preferences } from "./product-settings.ts";
import { launchSkill, productContext } from "./product-skills.ts";
import { edit, inspectSources, saveCapture, sceneAt, snapshot, type Space } from "./product-workspace.ts";

// 用任务创建时间区分删除后同名重建。只按本页真实派发的运行标识回查，不读取命令、提示词或 Webhook 内容。
const taskHistory = Effect.fn(function* ({ repo }: Space, input: ProductInput["taskHistory"]) {
  const sql = yield* SqlClient.SqlClient;
  const [task] = yield* sql<{ created_at: string }>`
    SELECT created_at FROM scheduled_tasks WHERE task_id=${input.id} AND project_id=${input.projectId}
  `;
  if (!task) return yield* Effect.fail(new Error("定时任务不属于当前项目或已删除"));
  const limit = input.limit ?? 30;
  const page = repo.dispatches(input.id, task.created_at, limit + 1, input.before);
  const rows = page.slice(0, limit);
  const ids = rows.flatMap((row) => (row.runId ? [row.runId] : []));
  const runs = yield* sql<{
    run_id: string;
    thread_id: string;
    status: OrchestrationV2RunStatus;
    completed_at: string | null;
  }>`
    SELECT r.run_id,r.thread_id,r.status,r.completed_at
    FROM orchestration_v2_projection_runs r JOIN orchestration_v2_projection_threads t USING(thread_id)
    WHERE t.project_id=${input.projectId} AND t.deleted_at IS NULL
      AND r.run_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
  `;
  const results = new Map(runs.map((run) => [run.run_id, run]));
  return {
    items: rows.map((row) => {
      const run = row.runId && results.get(row.runId);
      return {
        ...row,
        runStatus: run ? run.status : null,
        completedAt: run ? run.completed_at : null,
        canLocate: !!run && run.thread_id === row.threadId,
      };
    }),
    next: page.length > limit ? rows.at(-1)!.sequence : null,
  };
});

const trace = Effect.fn(function* ({ projectId, threadId }: ProductInput["trace"]) {
  const shell = yield* projectThread(projectId, threadId);
  const threads = yield* ThreadManagementService;
  const projection = yield* threads.getProjectThreadRecords(
    { projectId: shell.projectId, threadId: shell.id },
    ["runs", "subagents"],
  );
  return {
    threadId,
    status: shell.status,
    activeRunId: shell.activeRunId,
    runs: projection.runs.map((r) => ({
      id: r.id,
      status: r.status,
      modelSelection: r.modelSelection,
      requestedAt: DateTime.formatIso(r.requestedAt),
      completedAt: r.completedAt ? DateTime.formatIso(r.completedAt) : null,
    })),
    steps: projection.subagents.map((s) => ({
      id: s.id,
      runId: s.runId,
      childThreadId: s.childThreadId,
      title: s.title,
      status: s.status,
      model: s.model,
      modelSelection: s.modelSelection,
      progress: s.progress,
      updatedAt: DateTime.formatIso(s.updatedAt),
    })),
  };
});

function operation<T, A, E, R>(schema: z.ZodType<T>, handle: (input: T) => Effect.Effect<A, E, R>) {
  return (raw: unknown) =>
    Effect.gen(function* () {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) return yield* Effect.fail(new Error("产品请求参数无效"));
      return yield* handle(parsed.data);
    });
}
type Companion = Effect.Success<ReturnType<typeof makeCompanion>>;
function operations(store: ProductStore, token: string, companion: Companion) {
  function scoped<T extends { projectId: string }, A, E, R>(
    schema: z.ZodType<T>,
    handle: (space: Space, input: T) => Effect.Effect<A, E, R>,
  ) {
    return operation(schema, (input) =>
      openSpace(store, input.projectId).pipe(Effect.flatMap((space) => handle(space, input))),
    );
  }
  const connectors = (space: Space) => preferences(store, space.project.id).values.connectors;
  return {
    companionSettings: operation(inputs.companionSettings, () => Effect.sync(companion.settings)),
    companionConfigure: operation(inputs.companionConfigure, ({ relayUrl }) => Effect.sync(() => companion.configure(relayUrl))),
    companionStart: operation(inputs.companionStart, ({ projectIds }) => companion.start(projectIds)),
    companionCancel: operation(inputs.companionCancel, ({ id }) => Effect.sync(() => companion.cancel(id))),
    companionApprove: operation(inputs.companionApprove, ({ id, fingerprint }) =>
      Effect.tryPromise(() => companion.approve(id, fingerprint))),
    companionRevoke: operation(inputs.companionRevoke, ({ id }) => Effect.sync(() => companion.revoke(id))),
    providerAccounts: operation(inputs.providerAccounts, () => providerAccounts()),
    providerInstall: operation(inputs.providerInstall, providerInstall),
    providerAuth: operation(inputs.providerAuth, makeProviderAuth()),
    setProviderSecret: operation(inputs.setProviderSecret, setProviderSecret),
    snapshot: scoped(inputs.snapshot, (space) => Effect.sync(() => snapshot(space))),
    sceneAt: scoped(inputs.sceneAt, (space, { sequence }) => Effect.sync(() => sceneAt(space, sequence))),
    edit: scoped(inputs.edit, (space, { action }) =>
      Effect.gen(function* () {
        if ("threadId" in action && action.threadId) yield* projectThread(space.project.id, action.threadId);
        return yield* Effect.tryPromise(() => edit(space, action));
      }),
    ),
    search: scoped(inputs.search, ({ repo }, input) => Effect.sync(() => repo.search(input.term))),
    inspectSources: scoped(inputs.inspectSources, (space) => Effect.tryPromise(() => inspectSources(space))),
    delivery: scoped(inputs.delivery, (space, input) => delivery(store, space, input, token)),
    publish: scoped(inputs.publish, (space, input) => publish(store, space, input, token)),
    mergeLocal: scoped(inputs.mergeLocal, (space, input) => mergeLocal(store, space, input, token)),
    gitIdentity: scoped(inputs.gitIdentity, (space) => gitIdentity(space)),
    setGitIdentity: scoped(inputs.setGitIdentity, setGitIdentity),
    gitAccounts: operation(inputs.gitAccounts, () => gitAccounts()),
    loginGitAccount: scoped(inputs.loginGitAccount, loginGitAccount),
    trace: scoped(inputs.trace, (_, input) => trace(input)),
    taskHistory: scoped(inputs.taskHistory, taskHistory),
    preferences: operation(inputs.preferences, ({ projectId }) =>
      Effect.gen(function* () {
        if (projectId) yield* openSpace(store, projectId);
        return preferences(store, projectId);
      }),
    ),
    configure: operation(inputs.configure, ({ projectId, patch, reset }) =>
      Effect.gen(function* () {
        const space = projectId ? yield* openSpace(store, projectId) : null;
        if (patch?.mergeTarget !== undefined) {
          if (!space) return yield* Effect.fail(new Error("合并目标只能按项目设置"));
          if (patch.mergeTarget) yield* validateTarget(space, patch.mergeTarget);
        }
        store.preferences(projectId).update(patch ?? {}, reset ?? []);
        return preferences(store, projectId);
      }),
    ),
    launch: operation(inputs.launch, (input) => launchSkill(store, input)),
    context: operation(inputs.context, (input) => productContext(store, input)),
    entry: scoped(inputs.entry, ({ repo }, input) => Effect.sync(() => repo.entry(input.id))),
    importHistory: scoped(inputs.importHistory, (space, input) =>
      Effect.tryPromise(() => importHistory(space, input)),
    ),
    capture: scoped(inputs.capture, (space, input) =>
      Effect.gen(function* () {
        yield* projectThread(input.projectId, input.capture.threadId);
        return saveCapture(space, input);
      }),
    ),
    image: scoped(inputs.image, ({ repo }, input) => Effect.sync(() => repo.image(input.id))),
    discover: scoped(inputs.discover, (space) => discover(connectors(space), space.project.id)),
    share: scoped(inputs.share, (space, input) => share(connectors(space), input)),
    setConnectorToken: scoped(inputs.setConnectorToken, (space, input) =>
      setConnectorToken(connectors(space), input),
    ),
  };
}
export type ProductOutput = {
  [K in keyof ProductInput]: Effect.Success<ReturnType<ReturnType<typeof operations>[K]>>;
};

function publicMessage(cause: Cause.Cause<unknown>) {
  const reason = Cause.squash(cause);
  const error = reason instanceof Error && reason.name === "UnknownError" ? reason.cause : reason;
  if (error instanceof Error) {
    if (error.message.includes("FOREIGN KEY constraint"))
      return "关联记录不在当前项目中，或仍有证据和改动引用该对象";
    if (error.message.includes("UNIQUE constraint")) return "该标识已被使用";
    if (error.name === "Error" && /^[\u3400-\u9fff]/u.test(error.message)) return error.message;
  }
  return "操作失败，请检查项目、模型与数据来源";
}
export function productRpc(store: ProductStore, token: string, relayUrl: string) {
  return Layer.unwrap(Effect.map(makeCompanion(store, token, relayUrl), companion => router(store, token, companion)));
}
function router(store: ProductStore, token: string, companion: Companion) {
  const expected = Buffer.from(`Bearer ${token}`);
  const handlers = operations(store, token, companion);
  const respond = (data: unknown, status = 200) =>
    HttpServerResponse.jsonUnsafe(data, { status, headers: { "cache-control": "no-store" } });
  return HttpRouter.add(
    "POST",
    "/product",
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const auth = Buffer.from(request.headers.authorization ?? "");
      if (
        request.headers.origin !== undefined ||
        request.headers["sec-fetch-site"] !== undefined ||
        auth.length !== expected.length ||
        !timingSafeEqual(auth, expected)
      )
        return HttpServerResponse.empty({ status: 401 });
      const body = yield* request.json.pipe(
        Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.mebibytes(26)),
      );
      const parsed = z.strictObject({ method: z.string(), input: z.unknown() }).safeParse(body);
      if (!parsed.success || !Object.hasOwn(handlers, parsed.data.method))
        return respond({ error: "产品方法不存在" }, 400);
      const method = parsed.data.method as keyof typeof handlers;
      const value = yield* handlers[method](parsed.data.input);
      return respond({ value });
    }).pipe(Effect.catchCause((cause) => Effect.succeed(respond({ error: publicMessage(cause) }, 400)))),
  );
}
