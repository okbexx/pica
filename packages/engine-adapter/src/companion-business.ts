import { createHash, randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import type { Grant } from "@pica/companion-protocol";
import { required, sensitive, type Delivery, type Intent, type Snapshot, type SyncRequest } from "@pica/companion-client/contract";
import type { CompanionResult, PendingAction, ProductStore } from "@pica/product-store";
import { CommandId, MessageId, ThreadId, type OrchestrationV2ThreadShell } from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { ThreadLaunchService } from "t3/orchestration-v2/ThreadLaunchService.ts";
import { ThreadManagementService } from "t3/orchestration-v2/ThreadManagementService.ts";
import { ServerSettingsService } from "t3/serverSettings.ts";
import { GitVcsDriver } from "t3/vcs/GitVcsDriver.ts";
import { delivery, mergeLocal, publish } from "./product-git.ts";
import { openSpace, projectThread } from "./product-scope.ts";
import { preferences } from "./product-settings.ts";
import { digestOf, rewind, type Space } from "./product-workspace.ts";
import { recordScene } from "./product-scene.ts";

export type Scope = { id: string; identity: string };
export type Device = { grant: Grant; projects: Scope[] };
type Workspace = Effect.Success<ReturnType<typeof openSpace>>;
type Shell = OrchestrationV2ThreadShell;
const hash = (...fields: unknown[]) => createHash("sha256").update(JSON.stringify(fields)).digest("base64url");
const changed = "分支、方案、对话或证据已变化，请刷新后重新检查。";
const denied = "项目或操作未获授权，请在电脑重新检查。";
export const refuse = (reason: string): CompanionResult => ({ status: "rejected", reason, threadId: null });
const done = (reason: string, threadId: string): CompanionResult => ({ status: "executed", reason, threadId });
const started = (threadId: string) => done("任务已发起，请在对话中查看进度。", threadId);

// 仅投影用户和助手的可见文本。工具、附件、命令、审批、鉴权和运行时错误没有传输字段。
function clean(text: string, limit: number) {
  if (sensitive(text)) return "含敏感内容，请在电脑查看。";
  const value = text.replace(/```[\s\S]*?(?:```|$)/gu, "[代码]")
    .replace(/(?:[a-z][\w+.-]*:\/\/|[a-z]:[\\/]|~?[\\/])[^\s，。；)]*/giu, "[地址]")
    .replace(/^\s*[$>]\s+.*$/gmu, "[命令]").trim();
  return value.length > limit ? value.slice(0, limit) + "…" : value;
}
const visibleId = (id: string) => !/[\\/\0\r\n]/u.test(id) && id.length <= 256;
const identify = (space: Workspace) => Effect.tryPromise(async () => ({
  id: space.project.id, identity: hash(space.engine.createdAt, await realpath(space.root)),
}));
export const selectProjects = (store: ProductStore, ids: string[]) => Effect.forEach(ids, id =>
  Effect.gen(function* () {
    if (!visibleId(id)) return yield* Effect.fail(new Error("请选择可配对的项目"));
    return yield* identify(yield* openSpace(store, id));
  }));
const authorized = Effect.fn(function* (store: ProductStore, scope: Scope) {
  const space = yield* openSpace(store, scope.id);
  if ((yield* identify(space)).identity !== scope.identity) return yield* Effect.fail(new Error(denied));
  return space;
});

const head = Effect.fn(function* (root: string, shell?: Shell) {
  const git = yield* GitVcsDriver;
  const cwd = shell?.worktreePath ?? root;
  const read = (path: string, ...args: string[]) => git.execute({
    operation: "Pica.companion", cwd: path, args, allowNonZeroExit: true,
  }).pipe(Effect.map(r => r.exitCode === 0 ? r.stdout.trimEnd() : null));
  const common = (path: string) => read(path, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const repo = yield* common(cwd);
  const valid = !shell?.worktreePath || (!!repo && (yield* common(root)) === repo);
  const branch = repo ? yield* read(cwd, "symbolic-ref", "--short", "HEAD") : null;
  const commit = repo ? yield* read(cwd, "rev-parse", "--verify", "HEAD") : null;
  return { valid: valid && (!shell?.branch || branch === shell.branch), branch, commit, repo, cwd };
});
const projectState = Effect.fn(function* (space: Workspace, { grant }: Device) {
  const settings = yield* ServerSettingsService;
  const { engine } = space;
  const effective = resolveProjectSettings(yield* settings.getSettings, engine.projectId, engine).settings;
  const { defaultModelSelection: model, defaultRuntimeMode: mode, defaultThreadEnvMode: env } = effective;
  const dispatch = grant.permissions.includes("dispatch") && !!model;
  const branch = dispatch ? yield* head(space.root) : null;
  const version = hash(grant.id, engine.projectId, branch, model, mode, env);
  return { version, model, mode, env, canDispatch: dispatch && (env !== "worktree" || !!branch?.commit) };
});

// 截图归属来自宿主登记的条件。行为证据只随明确绑定了同一改动的线程提供。
function reviews({ repo }: Space) {
  const frames = repo.frames();
  const phases = new Map(frames.map(f => [f.id, f]));
  const pairs = new Map(rewind(frames).map(p => [p.afterId, p.beforeId]));
  const active = new Set(repo.listScenarios().map(node => node.id));
  const latest = new Set<string>();
  const evidence = repo.listEvidence().reverse().flatMap(item => {
    if (!item.changeId || !active.has(item.scenarioId)) return [];
    const frame = phases.get(item.id);
    if (frame) {
      const key = JSON.stringify([item.scenarioId, item.changeId]);
      if (latest.has(key)) return [];
      latest.add(key);
      if (frame.phase !== "after") return [];
    }
    return [{ item, threadId: frame ? String(JSON.parse(frame.conditions).threadId) : null,
      before: pairs.get(item.id) ?? null, after: frame?.id ?? null }];
  });
  return (threadId: string) => {
    const binding = repo.contractFor(threadId);
    return evidence.find(e => e.threadId ? e.threadId === threadId : e.item.changeId === binding?.changeId);
  };
}

const threadState = Effect.fn(function* (space: Workspace, device: Device, threadId: string) {
  const { repo, project } = space;
  const shell = yield* projectThread(project.id, threadId);
  if (shell.archivedAt || shell.lineage.relationshipToParent === "subagent") return yield* Effect.fail(new Error(denied));
  const branch = yield* head(space.root, shell);
  const item = reviews(space)(threadId);
  const source = item && repo.listSources(item.item.scenarioId)[0];
  const digest = source ? yield* Effect.tryPromise(() => digestOf(branch.cwd, source.path)) : null;
  const binding = repo.contractFor(threadId);
  const changeId = item?.item.changeId ?? binding?.changeId;
  const plan = changeId && repo.listPlans(changeId).at(-1)?.version;
  const decision = changeId && repo.listDecisions().findLast(d => d.changeId === changeId);
  const version = hash(device.grant.id, project.id, threadId, branch, binding, plan, decision,
    item, source, digest, shell.modelSelection, shell.runtimeMode, shell.interactionMode, shell.status,
    shell.latestRunId, shell.activeRunId, shell.pendingRuntimeRequest?.id, DateTime.formatIso(shell.updatedAt));
  const clear = branch.valid && !shell.pendingRuntimeRequest && shell.status !== "waiting";
  const canReply = clear && device.grant.permissions.includes("dispatch");
  const stable = clear && !shell.activeRunId && !shell.activityRunStatus && !source?.stale && (!source || source.digest === digest);
  const canReview = stable && !!item && device.grant.permissions.includes("review");
  const canDeliver = stable && device.grant.permissions.includes("deliver");
  return { shell, version, item, canReply, canReview, canDeliver };
});

// 手机只确认宿主按项目策略核准的目标。未显式选择的远端或自动猜测的合并基线不发往手机。
const suggestion = Effect.fn(function* (store: ProductStore, space: Workspace, threadId: string, token: string) {
  const projectId = space.project.id;
  const { mergeTarget, preferredDelivery } = preferences(store, projectId).values;
  if (!mergeTarget && preferredDelivery !== "push") return null;
  const view = yield* delivery(store, space, { projectId, threadId }, token);
  if (view.dirty || !view.workspaceMatches) return null;
  const action = view.recommended;
  const merge = action === "merge" && view.merge?.target === mergeTarget ? view.merge : null;
  const pr = action === "pull-request" && view.pullRequest?.base === mergeTarget ? view.pullRequest : null;
  const push = action === "push" && preferredDelivery === "push" ? view.push : null;
  const expected = merge ?? pr ?? push;
  if (!expected || !action || action === "save" || action === "commit") return null;
  const { source, sourceCommit } = expected;
  if (push || pr) {
    const dest = (push ?? pr)!;
    const git = yield* GitVcsDriver;
    const cwd = (yield* projectThread(projectId, threadId)).worktreePath ?? space.root;
    if ((yield* git.readConfigValue(cwd, `branch.${source}.remote`)) !== dest.remote ||
        (yield* git.readConfigValue(cwd, `branch.${source}.merge`)) !== `refs/heads/${dest.target}`) return null;
  }
  const target = pr ? `${pr.baseRemote}/${pr.base}` : push ? `${push.remote}/${push.target}` : expected.target;
  if ([source, target, pr?.remote, pr?.target].some(value => value && (sensitive(value) || /[\\:@]|^\//u.test(value)))) return null;
  const info: Delivery = {
    action, source, sourceCommit, target, targetCommit: pr?.baseCommit ?? expected.targetCommit,
    proposal: hash(action, expected),
    consequence: pr ? `${pr.targetCommit === pr.sourceCommit ? "" : `将推送到 ${pr.remote}/${pr.target}（${pr.targetCommit ?? "新分支"}），`}向 ${target} 创建合并请求。`
      : push ? `将更新远端分支 ${target}。` : `将把 ${source} 合入电脑上的 ${target}。`,
  };
  return { info, merge, push, pr };
});

const messages = Effect.fn(function* (shell: Shell) {
  const threads = yield* ThreadManagementService;
  const { projection } = yield* threads.getThreadSnapshotWindow(shell.id, { rowLimit: 120, userTurnLimit: 12 });
  const visible = new Set(projection.visibleTurnItems.flatMap(({ item }) =>
    item.type === "user_message" || item.type === "assistant_message" ? [item.messageId] : []));
  return projection.messages.flatMap(m => {
    if (m.threadId !== shell.id || !visible.has(m.id) || m.role === "system" || m.notification || m.scheduledTaskId ||
        m.senderThreadId || m.delegatedCompletion || (m.role === "user" && m.createdBy !== "user")) return [];
    const text = clean(m.text, 1500);
    return text ? [{ id: hash(m.id), role: m.role, text, createdAt: DateTime.formatIso(m.createdAt) }] : [];
  }).slice(-24);
});

export const readSnapshot = Effect.fn(function* (
  store: ProductStore, device: Device, token: string, { focus }: SyncRequest,
) {
  const threads = yield* ThreadManagementService;
  const sql = yield* SqlClient.SqlClient;
  const result: Snapshot = { projects: [], detail: null, sequence: store.companion.nextSequence(), challenge: randomUUID(), error: null };
  let images: { repo: Space["repo"]; before: string | null; after: string } | null = null;
  for (const scope of device.projects) {
    const space = yield* authorized(store, scope).pipe(Effect.orElseSucceed(() => null));
    if (!space) continue;
    const { project, repo, engine } = space;
    const { version, canDispatch } = yield* projectState(space, device);
    const shells = yield* threads.listProjectThreads({ projectId: engine.projectId, includeSubagents: false });
    const previews = yield* sql<{ id: string; text: string | null }>`
      SELECT t.thread_id AS id, (SELECT json_extract(payload_json,'$.text') FROM orchestration_v2_projection_messages
        WHERE thread_id=t.thread_id AND (role='assistant' OR (role='user' AND json_extract(payload_json,'$.createdBy')='user'))
        AND json_extract(payload_json,'$.notification') IS NULL AND json_extract(payload_json,'$.scheduledTaskId') IS NULL
        AND json_extract(payload_json,'$.senderThreadId') IS NULL ORDER BY created_at DESC, message_id DESC LIMIT 1) AS text
      FROM orchestration_v2_projection_threads t WHERE t.project_id=${project.id} AND t.deleted_at IS NULL AND t.archived_at IS NULL`;
    const preview = new Map(previews.map(r => [r.id, r.text]));
    const reviewFor = reviews(space);
    result.projects.push({ id: project.id, title: clean(project.title, 100), version, canDispatch,
      threads: shells.filter(s => visibleId(s.id)).map(s => ({ id: s.id, title: clean(s.title, 100),
        status: s.status, updatedAt: DateTime.formatIso(s.updatedAt), preview: clean(preview.get(s.id) ?? "", 120),
        hasReview: !!reviewFor(s.id) })) });
    if (!focus || focus.projectId !== project.id || !shells.some(t => t.id === focus.threadId)) continue;
    const { threadId } = focus;
    const state = yield* threadState(space, device, threadId);
    const { item, shell } = state;
    const offer = state.canDeliver ? yield* suggestion(store, space, threadId, token).pipe(Effect.orElseSucceed(() => null)) : null;
    const title = repo.listChanges().find(c => c.id === item?.item.changeId)?.title ?? shell.title;
    result.detail = {
      projectId: project.id, threadId, title: clean(shell.title, 100), status: shell.status, version: state.version,
      canReply: state.canReply, delivery: offer?.info ?? null, messages: yield* messages(shell),
      review: item ? { id: hash(item.item.id), title: clean(title, 180), summary: clean(item.item.summary, 1200),
        before: null, after: null, canReview: state.canReview } : null,
    };
    if (item?.after && focus.cached !== result.detail.review?.id) images = { repo, before: item.before, after: item.after };
  }
  if (focus && !result.detail) result.error = "对话已归档或不在授权范围。";
  return { result, images };
});

// 每个请求在引擎中有稳定且与其他设备隔离的命令、线程和消息标识。中断后按真实投影恢复。
const reference = (row: PendingAction) => `companion-${row.key}`;
export const recover = Effect.fn(function* (store: ProductStore, row: PendingAction, action: Intent) {
  const id = reference(row);
  const repo = store.project(action.projectId);
  if (action.kind === "dispatch" || action.kind === "reply") {
    const threadId = action.kind === "dispatch" ? id : action.threadId;
    const sql = yield* SqlClient.SqlClient;
    const [sent] = yield* sql`SELECT 1 FROM orchestration_v2_projection_messages m
      JOIN orchestration_v2_projection_threads t USING(thread_id) JOIN orchestration_v2_projection_runs r USING(thread_id,run_id)
      WHERE m.thread_id=${threadId} AND t.project_id=${action.projectId} AND m.message_id=${id}`;
    if (sent) return started(threadId);
  } else if (action.kind === "deliver") {
    return refuse("交付过程已中断，请在电脑核对实际结果。不会自动重试。");
  } else if (repo.listDecisions().some(d => d.id === id) || repo.listSignals().some(s => s.id === id)) {
    return done("审阅已保存。", action.threadId);
  }
  return refuse("执行中断，请在电脑核对后重新操作。");
});

export const executeAction = Effect.fn(function* (
  store: ProductStore, device: Device, token: string, row: PendingAction, action: Intent,
  fresh: (challenge: string) => boolean,
) {
  const { grant } = device;
  const { projectId } = action;
  const scope = device.projects.find(p => p.id === projectId);
  const valid = () => store.companion.active(grant.id, grant.version) && row.expiresAt > Date.now() &&
    (action.kind !== "deliver" || (Date.now() - row.issuedAt < 45_000 && fresh(action.challenge)));
  if (!scope || !grant.permissions.includes(required[action.kind])) return refuse(denied);
  if (!valid()) return refuse("请求已过期，请刷新后重新操作。");
  const space = yield* authorized(store, scope);
  const { repo, engine } = space;
  const id = reference(row);
  const commandId = CommandId.make(id), messageId = MessageId.make(id);
  if (action.kind === "dispatch") {
    const state = yield* projectState(space, device);
    if (!state.canDispatch || !state.model) return refuse("请先在电脑选择可用的项目模型和工作区。");
    if (state.version !== action.version || !valid()) return refuse(changed);
    const launch = yield* ThreadLaunchService;
    const result = yield* launch.launch({
      projectId: engine.projectId, commandId, threadId: ThreadId.make(id), title: clean(action.text, 60), generateTitle: false,
      modelSelection: state.model, runtimeMode: state.mode, interactionMode: "default",
      workspaceStrategy: state.env === "worktree" ? { type: "worktree", baseRef: "HEAD" } : { type: "root" },
      createdBy: "user", creationSource: "mobile", initialMessage: { messageId, text: action.text, attachments: [] },
    });
    if (!result.projection.runs.some(r => r.userMessageId === messageId)) return refuse("任务未成功发起，请在电脑检查。");
    return started(result.threadId);
  }
  const { threadId } = action;
  const state = yield* threadState(space, device, threadId);
  if (action.version !== state.version || !valid()) return refuse(changed);
  if (action.kind === "reply") {
    if (!state.canReply) return refuse("请先在电脑完成当前审批或核对线程状态。");
    const threads = yield* ThreadManagementService;
    const { delivery } = yield* threads.sendToThread({
      projectId: engine.projectId, threadId: state.shell.id, commandId, messageId, text: action.text, attachments: [],
      modelSelection: state.shell.modelSelection, mode: "queue", createdBy: "user", creationSource: "mobile",
    });
    return delivery === "queued" ? done("消息已排入当前对话。", threadId) : started(threadId);
  }
  if (action.kind === "deliver") {
    if (!state.canDeliver) return refuse(changed);
    const offer = yield* suggestion(store, space, threadId, token);
    if (!offer || action.proposal !== offer.info.proposal || !valid()) return refuse(changed);
    // 远端核对可能耗时。真正写引用、合并或发布前，再读一次授权、线程、证据和项目策略。
    const check = Effect.gen(function* () {
      const latest = yield* authorized(store, scope);
      const proposal = yield* suggestion(store, latest, threadId, token);
      const current = yield* threadState(latest, device, threadId);
      if (!valid() || !current.canDeliver || current.version !== action.version || proposal?.info.proposal !== action.proposal)
        return yield* Effect.fail(new Error(changed));
    });
    const beforeWrite = check.pipe(Effect.provide(yield* Effect.context<Effect.Services<typeof check>>()),
      Effect.mapError(() => new Error(changed)));
    if (offer.merge) {
      yield* mergeLocal(store, space, { projectId, threadId, expected: offer.merge }, token, beforeWrite);
      return done("本地分支已合并。", threadId);
    }
    const status = yield* publish(store, space, offer.pr
      ? { projectId, threadId, action: "pull-request", expected: offer.pr }
      : { projectId, threadId, action: "push", expected: offer.push! }, token, beforeWrite);
    if (offer.pr) return status.pullRequest === "created" ? done("合并请求已创建。", threadId)
      : status.pullRequest === "opened_existing" ? done("已关联现有合并请求。", threadId) : refuse(changed);
    return status.push === "pushed" ? done("已推送至核准的远端分支。", threadId) : refuse(changed);
  }
  const evidence = state.item?.item;
  if (!state.canReview || !evidence?.changeId || hash(evidence.id) !== action.evidenceId) return refuse(changed);
  const { changeId, scenarioId } = evidence;
  const title = repo.listChanges().find(c => c.id === changeId)?.title ?? state.shell.title;
  const subject = `${title} · ${evidence.summary}`;
  const result = done(action.kind === "comment" ? "意见已保存。" : "审阅已保存。", threadId);
  repo.transaction(() => {
    if (action.kind === "comment") {
      repo.addSignal({ id, source: threadId, text: `手机审阅 · ${subject}\n${action.text}` });
      repo.log("signal.add", id, threadId);
    } else {
      const verdict = [action.kind === "reject" ? "打回" : "通过", action.text].filter(Boolean).join(" · ");
      repo.recordDecision({ id, subject, changeId, verdict }, { actor: "human", confirmed: true, by: "手机用户" });
      recordScene(repo, repo.log("decision.add", id, threadId), action.kind === "reject" ? { reworkId: scenarioId } : undefined);
    }
    store.companion.finish(row.key, result);
  });
  return result;
});
