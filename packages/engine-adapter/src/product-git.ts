import { createHmac, randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import type { ProductStore } from "@pica/product-store";
import { CommandId, ProjectId, ThreadId } from "@t3tools/contracts";
import { normalizeGitRemoteUrl } from "@t3tools/shared/git";
import { detectSourceControlProviderFromRemoteUrl } from "@t3tools/shared/sourceControl";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { GitWorkflowService } from "t3/git/GitWorkflowService.ts";
import { linkCreatedPullRequest } from "t3/git/linkCreatedPullRequest.ts";
import { refreshPushedPullRequests } from "t3/git/refreshPushedPullRequests.ts";
import { ThreadManagementService } from "t3/orchestration-v2/ThreadManagementService.ts";
import { SourceControlProviderRegistry } from "t3/sourceControl/SourceControlProviderRegistry.ts";
import { TerminalManager } from "t3/terminal/Manager.ts";
import { GitVcsDriver, type GitPushTarget } from "t3/vcs/GitVcsDriver.ts";
import { parseWorktreeBranchPaths } from "t3/vcs/GitVcsDriverCore.ts";
import type { ProductInput } from "./product-contract.ts";
import { projectThread } from "./product-scope.ts";
import { preferences, type DeliveryAction } from "./product-settings.ts";
import type { Space } from "./product-workspace.ts";

type Git = GitVcsDriver["Service"];
type Merge = ProductInput["mergeLocal"]["expected"];
type Publication = ProductInput["publish"]["expected"];
type PullRequest = Extract<Publication, { base: string }>;
type TargetSource = "project" | "worktree" | "config" | "remote";
const execute = (git: Git, cwd: string, args: string[], allowNonZeroExit = false, stdin?: string) =>
  git.execute({ operation: "Pica.delivery", cwd, args, allowNonZeroExit, ...(stdin ? { stdin } : {}) });
const read = (git: Git, cwd: string, ...args: string[]) =>
  execute(git, cwd, args).pipe(Effect.map((result) => result.stdout.trimEnd()));
const commonDir = (git: Git, cwd: string) =>
  read(git, cwd, "rev-parse", "--path-format=absolute", "--git-common-dir").pipe(
    Effect.flatMap((path) => Effect.tryPromise(() => realpath(path))),
  );
const localRefs = Effect.fn(function* (git: Git, cwd: string) {
  // 只解析真实的本地分支。符号引用、标签和任意提交表达式不能作为写入目标。
  const output = yield* read(
    git,
    cwd,
    "for-each-ref",
    "--format=%(refname:strip=2)%00%(objectname)%00%(symref)",
    "refs/heads/",
  );
  const refs = new Map<string, string>();
  for (const row of output.split("\n")) {
    const [name, sha, alias] = row.split("\0");
    if (name && sha && alias === "" && !name.startsWith("-")) refs.set(name, sha);
  }
  return refs;
});

export const validateTarget = Effect.fn(function* (space: Space, name: string) {
  const git = yield* GitVcsDriver;
  if (!(yield* localRefs(git, space.root)).has(name))
    return yield* Effect.fail(new Error("请选择项目中已有的本地分支"));
});

const targetFor = Effect.fn(function* (
  git: Git,
  cwd: string,
  branch: string,
  refs: Map<string, string>,
  shell: Effect.Success<ReturnType<typeof projectThread>> | null,
  remote: string | null,
) {
  const target = (name: string, source: TargetSource) => {
    if (!refs.has(name)) {
      name = name.replace(/^refs\/heads\//, "");
      if (remote && name.startsWith(`${remote}/`)) name = name.slice(remote.length + 1);
    }
    return { name, source };
  };
  // 引擎创建工作树时保存了实际起点。没有首条消息的工作树也会写 gh-merge-base。
  if (shell?.worktreePath) {
    const threads = yield* ThreadManagementService;
    const { runs } = yield* threads.getProjectThreadRecords(
      { projectId: shell.projectId, threadId: shell.id },
      ["runs"],
    );
    const strategy = runs.find((run) => run.workspacePreparation?.type === "worktree")?.workspacePreparation;
    if (strategy?.type === "worktree" && strategy.baseRef !== "HEAD")
      return target(strategy.baseRef, "worktree");
  }
  const base = yield* git.readConfigValue(cwd, `branch.${branch}.gh-merge-base`);
  if (base) return target(base, "config");
  const tracked = yield* git.readConfigValue(cwd, `branch.${branch}.merge`);
  if (tracked?.startsWith("refs/heads/") && tracked !== `refs/heads/${branch}`)
    return target(tracked, "config");
  const defaultBranch = remote ? yield* git.resolveDefaultBranchName(cwd, remote) : null;
  return defaultBranch ? { name: defaultBranch, source: "remote" as const } : null;
});

const stale = () => Effect.fail(new Error("交付条件已变化，请刷新后重新确认分支和提交"));
const dirty = (git: Git, cwd: string) =>
  read(git, cwd, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none");
const worktrees = (git: Git, cwd: string) =>
  read(git, cwd, "worktree", "list", "--porcelain", "-z").pipe(Effect.map(parseWorktreeBranchPaths));

const hosting = Effect.fn(function* (git: Git, cwd: string, remote: string, push: GitPushTarget) {
  const destination = detectSourceControlProviderFromRemoteUrl(push.pushUrl);
  if (!destination) return null;
  const registry = yield* SourceControlProviderRegistry;
  const { context } = yield* registry.resolveHandle({ cwd, fresh: true });
  if (!context || context.remoteName !== remote) return null;
  const provider = String(context.provider.kind);
  if (provider !== "github" && provider !== "gitlab") return null;
  if (!context.provider.baseUrl || context.provider.baseUrl !== destination.baseUrl) return null;
  const fetchUrl = yield* read(git, cwd, "remote", "get-url", push.remoteName);
  const baseUrl = yield* read(git, cwd, "remote", "get-url", remote);
  if (
    normalizeGitRemoteUrl(fetchUrl) !== normalizeGitRemoteUrl(push.pushUrl) ||
    normalizeGitRemoteUrl(baseUrl) !== normalizeGitRemoteUrl(context.remoteUrl)
  )
    return null;
  const host = new URL(context.provider.baseUrl).host;
  const account = (yield* gitAccounts()).find(
    (entry) => entry.provider === provider && entry.status === "available" && entry.auth === "authenticated",
  );
  if (!account) return null;
  const active = account.accounts.find((item) => item.host === host && item.active && item.authenticated);
  if (!active && (account.accounts.length || account.host !== host)) return null;
  return { provider: account.provider, baseUrl, account: active?.account ?? account.account };
});

const inspect = Effect.fn(function* (
  store: ProductStore,
  space: Space,
  input: ProductInput["delivery"],
  token: string,
) {
  const { projectId, threadId, allowed } = input;
  const shell = threadId ? yield* projectThread(projectId, threadId) : null;
  const cwd = shell?.worktreePath ?? space.root;
  const git = yield* GitVcsDriver;
  const status = yield* git.statusDetailsLocal(cwd);
  const { deliveryActions, preferredDelivery, mergeTarget } = preferences(store, projectId).values;
  const possible: DeliveryAction[] = [];
  const { branch, isRepo, hasWorkingTreeChanges } = status;
  const refs = isRepo ? yield* localRefs(git, cwd) : new Map<string, string>();
  const remote = isRepo
    ? yield* git.resolvePrimaryRemoteName(cwd).pipe(Effect.orElseSucceed(() => null))
    : null;
  let merge: Merge | null = null;
  let resolved: GitPushTarget | null = null;
  let push: Publication | null = null;
  let pullRequest: PullRequest | null = null;
  let target: { name: string; source: TargetSource } | null = null;
  let targetPath: string | null = null;
  let targetDirty = false;
  let workspaceMatches = !shell?.branch || shell.branch === branch;
  if (isRepo && branch) {
    const repository = yield* commonDir(git, cwd);
    if (shell?.worktreePath) workspaceMatches &&= repository === (yield* commonDir(git, space.root));
    const discovered = yield* targetFor(git, cwd, branch, refs, shell, remote);
    target = mergeTarget ? { name: mergeTarget, source: "project" } : discovered;
    if (hasWorkingTreeChanges && workspaceMatches) possible.push("commit");
    const sourceCommit = refs.get(branch);
    if (remote && sourceCommit && workspaceMatches) {
      resolved = yield* git.resolvePushTarget(cwd, branch).pipe(Effect.orElseSucceed(() => null));
      if (resolved && resolved.sourceCommit === sourceCommit) {
        const { remoteName, branchName, targetCommit } = resolved;
        const sign = (...extra: unknown[]) =>
          createHmac("sha256", token)
            .update(JSON.stringify([projectId, threadId, cwd, repository, resolved, ...extra]))
            .digest("base64url");
        const item = { source: branch, sourceCommit, remote: remoteName, target: branchName, targetCommit };
        const fastForward =
          !targetCommit ||
          (yield* execute(git, cwd, ["merge-base", "--is-ancestor", targetCommit, sourceCommit], true))
            .exitCode === 0;
        if (fastForward && targetCommit !== sourceCommit) push = { ...item, proof: sign("push") };
        const base = discovered?.name;
        if (
          fastForward &&
          !hasWorkingTreeChanges &&
          base &&
          base !== branchName &&
          (targetCommit === sourceCommit ||
            (deliveryActions.includes("push") && (!allowed || allowed.includes("push"))))
        ) {
          const baseCommit = yield* git
            .resolveCommit({ cwd, revision: `refs/remotes/${remote}/${base}` })
            .pipe(
              Effect.map((result) => result.commitSha),
              Effect.orElseSucceed(() => null),
            );
          if (
            baseCommit &&
            Number(yield* read(git, cwd, "rev-list", "--count", `${baseCommit}..${sourceCommit}`, "--")) > 0
          ) {
            const host = yield* hosting(git, cwd, remote, resolved).pipe(Effect.orElseSucceed(() => null));
            if (host) {
              pullRequest = {
                ...item,
                provider: host.provider,
                baseRemote: remote,
                base,
                baseCommit,
                proof: sign("pull-request", host, remote, base, baseCommit),
              };
              possible.push("pull-request");
            }
          }
        }
      }
    }
    if (sourceCommit && !hasWorkingTreeChanges && workspaceMatches) {
      const ahead = (base: string) =>
        read(git, cwd, "rev-list", "--count", `${base}..${sourceCommit}`, "--").pipe(Effect.map(Number));
      const targetCommit = target && target.name !== branch ? refs.get(target.name) : null;
      if (target && targetCommit && (yield* ahead(targetCommit)) > 0) {
        targetPath = (yield* worktrees(git, cwd)).get(target.name) ?? null;
        targetDirty = !!targetPath && !!(yield* dirty(git, targetPath));
        if (!targetDirty) {
          const proof = createHmac("sha256", token)
            .update(
              JSON.stringify([
                projectId,
                threadId,
                space.root,
                repository,
                cwd,
                targetPath,
                branch,
                sourceCommit,
                target.name,
                targetCommit,
                target.source,
              ]),
            )
            .digest("base64url");
          merge = { source: branch, sourceCommit, target: target.name, targetCommit, proof };
          possible.push("merge");
        }
      }
    }
    if (push) possible.push("push");
  }
  possible.push("save");
  const actions = possible.filter(
    (item) => deliveryActions.includes(item) && (!allowed || allowed.includes(item)),
  );
  return {
    git,
    cwd,
    targetPath,
    resolved,
    view: {
      actions,
      recommended:
        preferredDelivery && actions.includes(preferredDelivery) ? preferredDelivery : (actions[0] ?? null),
      branch,
      isRepo,
      hasRemote: !!remote,
      dirty: hasWorkingTreeChanges,
      workspaceMatches,
      targets: [...refs.keys()],
      target: target?.name ?? null,
      targetSource: target?.source ?? null,
      targetDirty,
      push: actions.includes("push") ? push : null,
      pullRequest: actions.includes("pull-request") ? pullRequest : null,
      merge: actions.includes("merge") ? merge : null,
    },
  };
});

export const delivery = (store: ProductStore, space: Space, input: ProductInput["delivery"], token: string) =>
  inspect(store, space, input, token).pipe(Effect.map(({ view }) => view));

// 预览只查本地引用。用户确认后才联系实际目标，以防对端已更新而本地跟踪引用仍旧。
const verifyPublishedRef = Effect.fn(function* (
  git: Git,
  cwd: string,
  remote: string,
  branch: string,
  commit: string | null,
  pushUrl?: string,
) {
  const alias = `pica-${randomUUID()}`;
  const ref = `refs/heads/${branch}`;
  const result = yield* git.execute({
    operation: "Pica.verifyPublishedRef",
    cwd,
    allowNonZeroExit: true,
    args: [
      ...(pushUrl ? [`--config-env=remote.${alias}.url=PICA_GIT_DESTINATION`] : []),
      "ls-remote",
      "--refs",
      "--",
      pushUrl ? alias : remote,
      ref,
    ],
    env: { GIT_TERMINAL_PROMPT: "0", ...(pushUrl ? { PICA_GIT_DESTINATION: pushUrl } : {}) },
  });
  if (result.exitCode !== 0) return yield* Effect.fail(new Error("无法核对远端，请检查连接和账号权限"));
  if (result.stdout.trim() !== (commit ? `${commit}\t${ref}` : "")) return yield* stale();
});

export const publish = Effect.fn(function* (
  store: ProductStore,
  space: Space,
  input: ProductInput["publish"],
  token: string,
  beforeWrite?: Effect.Effect<void, Error>,
) {
  const { cwd, git, resolved, view } = yield* inspect(store, space, input, token);
  const pr = input.action === "pull-request" ? view.pullRequest : null;
  const current = input.action === "push" ? view.push : pr;
  if (
    !resolved ||
    !current ||
    Object.entries(current).some(([key, value]) => input.expected[key as keyof Publication] !== value)
  )
    return yield* stale();
  yield* verifyPublishedRef(git, cwd, current.remote, current.target, current.targetCommit, resolved.pushUrl);
  if (pr) yield* verifyPublishedRef(git, cwd, pr.baseRemote, pr.base, pr.baseCommit);
  const service = yield* GitWorkflowService;
  const threadId = input.threadId ? ThreadId.make(input.threadId) : null;
  const request = {
    actionId: randomUUID(),
    cwd,
    projectId: ProjectId.make(input.projectId),
    action: pr ? ("create_pr" as const) : ("push" as const),
    ...(threadId ? { threadId } : {}),
  };
  if (beforeWrite) yield* beforeWrite;
  const result = yield* service
    .runStackedAction(request, {
      reviewed: {
        push: resolved,
        ...(pr ? { base: { remote: pr.baseRemote, branch: pr.base, commit: pr.baseCommit } } : {}),
      },
    })
    .pipe(Effect.mapError(() => new Error("交付失败，请刷新后核对远端、权限和提交")));
  if (pr && threadId)
    yield* linkCreatedPullRequest({
      threadId,
      result,
      commandId: Effect.succeed(CommandId.make(randomUUID())),
    });
  if (pr) yield* refreshPushedPullRequests(request, result);
  return { push: result.push.status, pullRequest: result.pr.status, number: result.pr.number ?? null };
});

export const mergeLocal = Effect.fn(function* (
  store: ProductStore,
  space: Space,
  input: ProductInput["mergeLocal"],
  token: string,
  beforeWrite?: Effect.Effect<void, Error>,
) {
  const { git, cwd, view, targetPath } = yield* inspect(store, space, input, token);
  const merge = view.merge;
  if (
    !merge ||
    (Object.keys(merge) as (keyof Merge)[]).some((field) => input.expected[field] !== merge[field])
  )
    return yield* stale();
  const { source, sourceCommit, target, targetCommit } = merge;
  let commit = sourceCommit;
  const base = yield* execute(git, cwd, ["merge-base", targetCommit, sourceCommit], true);
  if (base.exitCode !== 0) return yield* Effect.fail(new Error("两个分支没有共同提交"));
  if (base.stdout.trim() !== targetCommit) {
    // 先在对象库完成三方合并。冲突时工作树、暂存区和分支指针保持原状。
    const tree = yield* execute(git, cwd, ["merge-tree", "--write-tree", targetCommit, sourceCommit], true);
    if (tree.exitCode !== 0) return yield* Effect.fail(new Error("无法自动合并，请在工作区处理冲突后重试"));
    commit = yield* read(
      git,
      targetPath ?? cwd,
      "commit-tree",
      tree.stdout.trim(),
      "-p",
      targetCommit,
      "-p",
      sourceCommit,
      "-m",
      `合并 ${source} 到 ${target}`,
    );
  }
  const current = yield* inspect(store, space, input, token);
  if (
    current.view.merge?.proof !== merge.proof ||
    (yield* dirty(git, cwd)) ||
    (yield* read(git, cwd, "symbolic-ref", "HEAD")) !== `refs/heads/${source}` ||
    (yield* read(git, cwd, "rev-parse", "HEAD")) !== sourceCommit
  )
    return yield* stale();
  if (targetPath) {
    if (
      (yield* read(git, targetPath, "symbolic-ref", "HEAD")) !== `refs/heads/${target}` ||
      (yield* read(git, targetPath, "rev-parse", "HEAD")) !== targetCommit ||
      (yield* commonDir(git, targetPath)) !== (yield* commonDir(git, cwd)) ||
      (yield* dirty(git, targetPath))
    )
      return yield* stale();
    if (beforeWrite) yield* beforeWrite;
    yield* execute(git, targetPath, [
      "merge",
      "--ff-only",
      "--no-autostash",
      "--no-overwrite-ignore",
      "--no-squash",
      commit,
    ]);
    if ((yield* read(git, targetPath, "rev-parse", `refs/heads/${target}`)) !== commit) return yield* stale();
  } else {
    // 未检出目标时原子核对两个引用，不切换当前分支，不改动工作区文件。
    if (beforeWrite) yield* beforeWrite;
    yield* execute(
      git,
      cwd,
      ["update-ref", "--no-deref", "--stdin", "-m", `合并 ${source} 到 ${target}`],
      false,
      `verify refs/heads/${source} ${sourceCommit}\nupdate refs/heads/${target} ${commit} ${targetCommit}\n`,
    );
  }
  space.repo.log("git.merge", `${target}@${commit}`, input.threadId);
  return { source, target, commit };
});

export const gitIdentity = Effect.fn(function* ({ root }: Space) {
  const git = yield* GitVcsDriver;
  const isRepo = (yield* execute(git, root, ["rev-parse", "--git-dir"], true)).exitCode === 0;
  const field = (key: string) =>
    Effect.gen(function* () {
      const value = yield* git.readConfigValue(root, key);
      const local = isRepo ? yield* execute(git, root, ["config", "--local", "--get", key], true) : null;
      return { value, local: local?.exitCode === 0 ? local.stdout.trimEnd() : null };
    });
  return { isRepo, name: yield* field("user.name"), email: yield* field("user.email") };
});

export const setGitIdentity = Effect.fn(function* (space: Space, input: ProductInput["setGitIdentity"]) {
  const git = yield* GitVcsDriver;
  if (!(yield* gitIdentity(space)).isRepo) return yield* Effect.fail(new Error("当前项目没有 Git 仓库"));
  for (const field of ["name", "email"] as const) {
    yield* execute(git, space.root, ["config", "--local", "--replace-all", `user.${field}`, input[field]]);
  }
  return yield* gitIdentity(space);
});

export const gitAccounts = Effect.fn(function* () {
  const service = yield* SourceControlProviderRegistry;
  return (yield* service.discover).flatMap(({ kind, label, status, version, auth }) => {
    const provider = String(kind);
    if (provider !== "github" && provider !== "gitlab") return [];
    return [
      {
        provider,
        label,
        status,
        version: Option.getOrNull(version),
        auth: auth.status,
        host: Option.getOrNull(auth.host),
        account: Option.getOrNull(auth.account),
        accounts: (auth.accounts ?? []).map(({ host, account, active, authenticated }) => ({
          host,
          account,
          active,
          authenticated,
        })),
        canLogin: status === "available" && Option.isSome(version),
      } as const,
    ];
  });
});

export const loginGitAccount = Effect.fn(function* (space: Space, input: ProductInput["loginGitAccount"]) {
  const shell = yield* projectThread(input.projectId, input.threadId);
  const account = (yield* gitAccounts()).find((item) => item.provider === input.provider);
  if (!account?.canLogin) return yield* Effect.fail(new Error("请先安装对应平台的命令行工具"));
  const terminal = yield* TerminalManager;
  const session = { threadId: input.threadId, terminalId: randomUUID() };
  yield* terminal.open({ ...session, cwd: shell.worktreePath ?? space.root });
  const command = input.provider === "github" ? "gh auth login --web" : "glab auth login --web --use-keyring";
  yield* terminal.write({ ...session, data: `${command}\r` });
  return session;
});
