import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "./product-turn-smoke.mjs";

const modes = { runtimeMode: "approval-required", interactionMode: "default" };
export async function checkGit(p, c, projectId, otherProject, modelSelection, cwd) {
  const root = process.env.PICA_PRODUCT_SMOKE_DIR;
  assert(root && root === process.cwd() && cwd === join(root, "other"));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  assert.deepEqual((await p.delivery({ projectId })).actions, ["save"]);
  await assert.rejects(p.setGitIdentity({ projectId, name: "样例", email: "user@example.invalid" }));
  git("init", "-b", "paper");
  const identity = await p.setGitIdentity({ projectId, name: "样例", email: "user@example.invalid" });
  assert.equal(identity.name.value, "样例");
  assert.equal(identity.email.local, "user@example.invalid");
  assert.equal(git("config", "--local", "user.name"), "样例");
  assert.throws(() => git("config", "--global", "--get", "user.name"));
  await assert.rejects(p.setGitIdentity({ projectId, name: "不合法\n输入", email: "user@example.invalid" }));
  const providers = await p.gitAccounts({});
  assert.deepEqual(providers.map((item) => item.provider).sort(), ["github", "gitlab"]);
  assert(providers.every((item) => !item.canLogin && !item.account));
  // 只在临时命令目录回应原生探测参数。认证、网络、远端写入和用户配置均不参与。
  const probes = {
    gh: JSON.stringify({
      hosts: {
        "github.example.invalid": [
          { host: "github.example.invalid", state: "success", active: true, login: "first" },
        ],
      },
    }),
    glab: "Logged in to example.invalid as second",
  };
  for (const [name, response] of Object.entries(probes)) {
    writeFileSync(
      join(root, "bin", name),
      `#!/bin/sh\ncase "$*" in\n  --version|version) echo '1.0.0' ;;\n  'auth status'*) echo '${response}' ;;\n  *) exit 2 ;;\nesac\n`,
      { mode: 0o700 },
    );
  }
  const authenticated = await p.gitAccounts({});
  assert.deepEqual(authenticated.map((item) => item.account).sort(), ["first", "second"]);
  assert(authenticated.every((item) => item.auth === "authenticated" && item.canLogin));
  const commit = (file, value, at = cwd) => {
    writeFileSync(join(at, file), value);
    git("-C", at, "add", file);
    git("-C", at, "commit", "-m", value);
  };
  commit("readme", "原始内容");
  const original = git("rev-parse", "paper");
  git("switch", "-c", "feature");
  commit("feature", "第一版");
  const pick = (mergeTarget) => p.configure({ projectId, patch: { mergeTarget } });
  const view = () => p.delivery({ projectId });
  const first = await view();
  assert.equal(first.target, null);
  assert(first.targets.includes("paper") && !first.actions.includes("merge"));
  await assert.rejects(p.configure({ patch: { mergeTarget: "paper" } }));
  await assert.rejects(pick("HEAD"));
  await pick("paper");
  const before = await view();
  assert.equal(before.targetSource, "project");
  assert.equal(before.recommended, "merge");
  const merge = (expected, extra = {}) => p.mergeLocal({ projectId, expected, ...extra });
  await assert.rejects(merge(before.merge, { projectId: otherProject }));
  await assert.rejects(merge(before.merge, { allowed: ["save"] }));
  await assert.rejects(merge({ ...before.merge, target: "other" }));
  await p.configure({ projectId, patch: { deliveryActions: ["save"] } });
  assert.equal((await view()).merge, null);
  await assert.rejects(merge(before.merge));
  await p.configure({ projectId, reset: ["deliveryActions"] });
  commit("feature", "第二版");
  await assert.rejects(merge(before.merge));
  assert.equal(git("rev-parse", "paper"), original);
  const ok = (await view()).merge;
  assert.equal((await merge(ok)).commit, ok.sourceCommit);
  assert.equal(git("rev-parse", "paper"), git("rev-parse", "feature"));
  assert.equal(git("branch", "--show-current"), "feature");
  await assert.rejects(merge(ok));
  await pick(null);
  assert.equal((await view()).target, null);
  git("config", "--local", "branch.feature.gh-merge-base", "paper");
  git("switch", "paper");
  const path = join(root, "linked");
  git("worktree", "add", path, "feature");
  const threadId = randomUUID();
  await c.launchThread({
    projectId,
    modelSelection,
    ...modes,
    threadId,
    title: "工作树",
    commandId: randomUUID(),
    workspaceStrategy: { type: "existing_worktree", worktreePath: path, branch: "feature" },
  });
  const linked = () => p.delivery({ projectId, threadId });
  commit("feature", "第三版", path);
  const candidate = await linked();
  assert.equal(candidate.target, "paper");
  assert.equal(candidate.branch, "feature");
  assert.equal(candidate.targetSource, "config");
  await assert.rejects(merge(candidate.merge));
  writeFileSync(join(cwd, "readme"), "未提交的编辑");
  assert.equal((await linked()).targetDirty, true);
  await assert.rejects(merge(candidate.merge, { threadId }));
  assert.equal(readFileSync(join(cwd, "readme"), "utf8"), "未提交的编辑");
  commit("readme", "保留编辑");
  await assert.rejects(merge(candidate.merge, { threadId }));
  const combined = await merge((await linked()).merge, { threadId });
  assert.equal(git("rev-parse", "paper"), combined.commit);
  assert.equal(git("rev-list", "--parents", "-n1", "paper").split(" ").length, 3);
  assert.equal(readFileSync(join(cwd, "feature"), "utf8"), "第三版");
  assert.equal(readFileSync(join(cwd, "readme"), "utf8"), "保留编辑");
  commit("feature", "目标版本");
  commit("feature", "来源版本", path);
  const current = git("rev-parse", "paper");
  await assert.rejects(merge((await linked()).merge, { threadId }), /冲突/);
  assert.equal(git("rev-parse", "paper"), current);
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("-C", path, "status", "--porcelain"), "");
  const publish = (expected) => p.publish({ projectId, threadId, action: "push", expected });
  for (const remote of ["paper", "mirror"]) {
    const bare = join(root, `${remote}.git`);
    git("init", "--bare", bare);
    git("remote", "add", remote, bare);
    if (remote === "paper") {
      const preview = await linked();
      assert(!preview.actions.includes("pull-request") && !preview.pullRequest);
      assert.equal(preview.push.remote, "paper");
      assert.equal(preview.push.target, "feature");
      assert(!JSON.stringify(preview).includes(bare));
    }
  }
  git("config", "remote.pushDefault", "mirror");
  const mirror = (await linked()).push;
  assert.equal(mirror.remote, "mirror");
  git("config", "branch.feature.pushRemote", "paper");
  await assert.rejects(publish(mirror));
  const beforeCommit = (await linked()).push;
  commit("feature", "发布前新增", path);
  await assert.rejects(publish(beforeCommit));
  const checked = (await linked()).push;
  await assert.rejects(publish({ ...checked, target: "paper" }));
  git("remote", "set-url", "--push", "paper", join(root, "mirror.git"));
  await assert.rejects(publish(checked));
  git("config", "--unset", "remote.paper.pushurl");
  git("push", "paper", "paper:feature");
  git("update-ref", "-d", "refs/remotes/paper/feature");
  await assert.rejects(publish(checked));
  git("--git-dir", join(root, "paper.git"), "update-ref", "-d", "refs/heads/feature");
  assert.equal((await publish(checked)).push, "pushed");
  assert.equal(git("--git-dir", join(root, "paper.git"), "rev-parse", "feature"), checked.sourceCommit);
  assert.equal((await linked()).push, null);
  git("config", "branch.feature.pushRemote", "mirror");
  assert.equal((await linked()).push.remote, "mirror");
  git("push", "paper", "paper");
  git("branch", "--set-upstream-to=paper/paper", "feature");
  const tracked = (await linked()).push;
  assert.deepEqual([tracked.remote, tracked.target], ["mirror", "feature"]);
  assert.equal((await publish(tracked)).push, "pushed");
  assert.equal(git("--git-dir", join(root, "mirror.git"), "rev-parse", "feature"), tracked.sourceCommit);
  assert.equal(git("--git-dir", join(root, "paper.git"), "rev-parse", "paper"), current);
  // 禁止联网。只用本地的远端引用和临时命令目录的账号响应验证平台筛选。
  const hosted = "https://github.example.invalid/example/paper.git";
  git("remote", "add", "origin", hosted);
  git("update-ref", "refs/remotes/origin/paper", current);
  git("config", "branch.feature.pushRemote", "origin");
  const hostedView = await linked();
  assert(hostedView.actions.includes("pull-request") && hostedView.pullRequest.provider === "github");
  assert.deepEqual([hostedView.pullRequest.base, hostedView.pullRequest.target], ["paper", "feature"]);
  assert(!JSON.stringify(hostedView).includes(hosted));
  git("remote", "set-url", "--push", "origin", join(root, "paper.git"));
  assert.equal((await linked()).pullRequest, null);
  git("config", "--unset", "remote.origin.pushurl");
  writeFileSync(join(root, "bin", "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  assert.equal((await linked()).pullRequest, null);
  git("remote", "remove", "origin");
  console.log("裸库、多远端、指定推送与异名上游、旧目标及提交拦截通过");
  console.log("非固定分支、本地身份、真实工作树合并、过期指令、白名单、脏目标与冲突保护通过");
}

export async function checkSchedule(p, c, projectId, other, modelSelection, threadId) {
  const task = {
    projectId,
    modelSelection,
    ...modes,
    workspaceStrategy: { type: "root" },
    title: "周期验证",
    prompt: "离线巡检",
    enabled: false,
  };
  const create = (schedule, extra) => c.upsertScheduledTask({ ...task, schedule, ...extra });
  for (const schedule of [
    { type: "fixed_time", timeOfDay: "09:15", weekdays: [1, 3] },
    { type: "interval", everyMs: 60000 },
  ]) {
    const { task: row } = await create(schedule, { enabled: true });
    assert(row.nextRunAt);
    await c.deleteScheduledTask({ id: row.id });
  }
  for (const expression of ["60 * * * *", "* * * * * *", "bad"])
    await assert.rejects(create({ type: "cron", expression }));
  const schedule = { type: "cron", expression: "*/15 8-17 * * 1,3,5" };
  const { task: row } = await create(schedule, { threadId, enabled: true });
  const next = new Date(row.nextRunAt);
  assert(
    [1, 3, 5].includes(next.getDay()) &&
      next.getHours() >= 8 &&
      next.getHours() <= 17 &&
      next.getMinutes() % 15 === 0,
  );
  const { id } = row;
  const history = (input) => p.taskHistory({ projectId, id, ...input });
  assert.equal((await c.setScheduledTaskEnabled({ id, enabled: false })).task.nextRunAt, null);
  assert.equal((await c.runScheduledTaskNow({ id })).task.lastRunStatus, "succeeded");
  const failed = await until(async () => {
    const item = (await history()).items[0];
    return item?.runStatus === "failed" && item;
  }, "未读到驱动失败终态");
  assert.equal(failed.threadId, threadId);
  assert(
    failed.canLocate &&
      failed.completedAt &&
      failed.dispatchStatus === "succeeded" &&
      failed.trigger === "manual",
  );
  assert(
    (await c.getThreadProjection({ threadId })).runs.some(
      (run) => run.id === failed.runId && run.status === "failed",
    ),
  );
  await assert.rejects(history({ projectId: other }));
  await create(schedule, { id, requireExisting: true, prompt: "通过验证" });
  await c.runScheduledTaskNow({ id });
  const page = await until(async () => {
    const result = await history({ limit: 1 });
    return result.items[0]?.runStatus === "completed" && result;
  }, "未读到新建线程的完成终态");
  assert(page.next && page.items[0].threadId !== threadId);
  assert.equal((await history({ before: page.next })).items[0].runId, failed.runId);
  await create(schedule, { id, requireExisting: true, threadId: randomUUID() });
  assert.equal((await c.runScheduledTaskNow({ id })).task.lastRunStatus, "failed");
  const rejected = (await history()).items[0];
  assert(rejected.dispatchStatus === "failed" && !rejected.canLocate && rejected.runStatus === null);
  const auto = await create({ type: "cron", expression: "* * * * *" }, { enabled: true, prompt: "定时执行" });
  console.log("Cron 表达式、间隔与星期调度、暂停试跑、派发失败、驱动终态与分页定位通过");
  return { id, autoId: auto.task.id };
}

export async function checkRecovery(p, c, projectId, { id, autoId }) {
  const { tasks } = await c.listScheduledTasks();
  assert.equal(tasks.find((task) => task.id === id).enabled, false);
  assert.equal(tasks.find((task) => task.id === autoId).schedule.expression, "* * * * *");
  assert.equal((await p.taskHistory({ projectId, id })).items.length, 3);
  const fired = await until(
    async () => {
      const [item] = (await p.taskHistory({ projectId, id: autoId })).items;
      return item?.runStatus === "completed" && item;
    },
    "重启后没有按 Cron 触发",
    76000,
  );
  assert(fired.trigger === "scheduled" && fired.dispatchStatus === "succeeded" && fired.canLocate);
  await c.deleteScheduledTask({ id });
  await c.deleteScheduledTask({ id: autoId });
  await assert.rejects(p.taskHistory({ projectId, id }));
  console.log("发行宿主重启后读取历史、暂停保持、原生调度器实际按分钟触发通过");
}
