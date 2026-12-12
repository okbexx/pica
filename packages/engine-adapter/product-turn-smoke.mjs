import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const turns = () => {
  const file = join(process.env.HOME, "turns.jsonl");
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map((row) => JSON.parse(row))
    : [];
};
export async function until(check, reason, timeout = 14000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await wait(60);
  }
  assert.fail(reason);
}
const modes = { runtimeMode: "approval-required", interactionMode: "default" };
export async function verifyTurn(c, threadId, text = "执行") {
  const count = turns().length;
  const messageId = randomUUID();
  await c.startThreadTurn({
    threadId,
    ...modes,
    message: { messageId, text, role: "user", attachments: [] },
  });
  const projection = await until(async () => {
    const snapshot = await c.getThreadProjection({ threadId });
    const run = snapshot.runs.find((row) => row.userMessageId === messageId);
    if (run?.status === "failed") assert.fail(`离线驱动派发失败，已收到 ${turns().length} 条输入`);
    return run?.status === "completed" && snapshot;
  }, "普通回合未结束");
  assert.equal(projection.messages.find((item) => item.id === messageId).text, text);
  assert(!JSON.stringify(projection).includes("Pica 项目资料"));
  assert.equal(turns().length, count + 1);
  const captured = turns().at(-1);
  assert.equal(captured.text, text);
  if (text.startsWith("/")) {
    assert(!captured.guidance && !captured.data);
    if (text === "/compact") assert.equal(captured.method, "thread/compact/start");
    return;
  }
  assert.equal(captured.guidance.kind, "application");
  const data = JSON.parse(captured.data.value);
  assert.equal(captured.guidance.value.includes("delegate_task"), data.preset.roles.length > 0);
  assert.equal(captured.guidance.value.includes("pica_propose_feedback"), !!data.seenThreshold);
  assert.equal(captured.data.kind, "untrusted");
  return data;
}
export async function checkTurns(p, c, projectId, second, modelSelection, id, plan, suggestion) {
  const open = async (projectId) => {
    const threadId = randomUUID();
    await c.launchThread({
      ...modes,
      commandId: randomUUID(),
      projectId,
      threadId,
      modelSelection,
      title: "隔离验证",
      workspaceStrategy: { type: "root" },
    });
    return threadId;
  };
  const edit = (action) => p.edit({ projectId, action });
  const threadId = await open(projectId);
  await edit({ type: "plan.bind", threadId, changeId: "c", version: 1 });
  const first = await verifyTurn(c, threadId);
  assert.deepEqual(first.contract, {
    changeId: "c",
    version: 1,
    intent: plan.intent,
    constraints: plan.constraints,
    outOfScope: plan.outOfScope,
  });
  assert.equal(first.rules[0].text, suggestion);
  assert(first.preset.roles.every((role) => role.isolation === "shared"));
  await p.edit({
    projectId: second,
    action: { type: "rule.suggest", id: "pending", text: "未经确认", scope: "项目" },
  });
  const isolated = await verifyTurn(c, await open(second));
  assert.equal(isolated.contract, null);
  assert.deepEqual(isolated.rules, []);
  assert.equal(isolated.seenThreshold, 2);
  assert.equal(isolated.preset.roles.length, 4);
  await verifyTurn(c, threadId, "纠偏样例一");
  const { tools, calls } = turns().at(-1).mcp;
  for (const tool of ["pica_propose_feedback", "delegate_task", "orchestrator_capabilities"])
    assert(tools.includes(tool));
  assert.deepEqual(
    calls.map((call) => call.seen),
    [1, 1],
  );
  const next = await verifyTurn(c, threadId, "纠偏样例二");
  assert.equal(next.topics.find(({ topic }) => topic === "paper").seen, 1);
  assert.deepEqual(
    turns()
      .at(-1)
      .mcp.calls.map(({ seen, proposed }) => [seen, proposed]),
    [
      [2, true],
      [2, false],
    ],
  );
  assert.equal((await p.snapshot({ projectId })).suggestions.filter((s) => s.text === "保留纸面").length, 1);
  const { workflow } = (await p.preferences({ projectId })).values;
  await p.configure({
    projectId,
    patch: { suggestRules: false, workflow: { ...workflow, active: "direct" } },
  });
  const direct = await verifyTurn(c, threadId, "纠偏样例三");
  assert.equal(direct.topics, undefined);
  assert.deepEqual(direct.preset.roles, []);
  assert.equal((await p.snapshot({ projectId })).corrections.find(({ topic }) => topic === "paper").seen, 2);
  await p.configure({ projectId, reset: ["suggestRules", "workflow"] });
  await edit({ type: "plan.bind", threadId, changeId: "c", version: 2 });
  await edit({ type: "rule.enable", id, enabled: false });
  const updated = await verifyTurn(c, threadId);
  assert.equal(updated.contract.intent, "已批准的目标");
  assert.equal(updated.contract.version, 2);
  assert.deepEqual(updated.rules, []);
  await edit({ type: "rule.enable", id, enabled: true });
  assert.equal((await verifyTurn(c, threadId)).rules[0].text, suggestion);
  await verifyTurn(c, threadId, "/help");
  await verifyTurn(c, threadId, "/compact");
  return threadId;
}
export async function checkScan(p, c, projectId, scan) {
  const turn = await until(
    () => turns().find((item) => item.text === "扫描生成产品初版"),
    "没有收到扫描回合",
  );
  assert.equal(turn.guidance.value.match(/内置 Skill pica-bootstrap-product/g).length, 1);
  assert(turn.guidance.value.includes("pica_propose_section"));
  assert(!turn.guidance.value.includes("人工正文"));
  assert.equal(JSON.parse(turn.data.value).preset.roles[0].target.model, "offline");
  const queuedId = randomUUID();
  await c.startThreadTurn({
    threadId: scan.threadId,
    ...modes,
    dispatchMode: "queue",
    message: { messageId: queuedId, text: "排队请求", role: "user", attachments: [] },
  });
  const queued = await c.getThreadProjection({ threadId: scan.threadId });
  assert(queued.runs.some((run) => run.userMessageId === queuedId && run.status === "queued"));
  assert.equal(queued.messages.find((item) => item.id === queuedId).text, "排队请求");
  await p.edit({
    projectId,
    action: { type: "plan.bind", threadId: scan.threadId, changeId: "c", version: 1 },
  });
  await c.interruptThreadTurn(scan);
  await until(
    async () => (await c.getThreadProjection({ threadId: scan.threadId })).runs[0]?.status === "interrupted",
    "扫描没有中断",
  );
  await c.resumeThreadQueue({ threadId: scan.threadId });
  const queuedTurn = await until(() => turns().find((item) => item.text === "排队请求"), "没有收到排队请求");
  assert.equal(JSON.parse(queuedTurn.data.value).contract.version, 1);
  assert(!queuedTurn.guidance.value.includes("pica-bootstrap-product"));
  assert(queuedTurn.guidance.value.includes("pica-flow"));
  await until(
    async () => (await c.getThreadProjection({ threadId: scan.threadId })).runs[1]?.status === "completed",
    "队列未完成",
  );
  await verifyTurn(c, scan.threadId, "普通后续");
  assert(!turns().at(-1).guidance.value.includes("pica-bootstrap-product"));
  const sync = await p.launch({ projectId, skill: "pica-sync-drift", task: "核实差异", changeId: "c" });
  const drift = await until(() => turns().find((item) => item.text === "核实差异"), "没有收到漂移回合");
  assert(drift.data.value.includes("人工正文") && drift.data.value.includes("index.ts"));
  assert.equal(JSON.parse(drift.data.value).contract.version, 2);
  assert(drift.guidance.value.includes("pica-sync-drift"));
  assert.equal((await c.getThreadProjection({ threadId: sync.threadId })).messages[0].text, "核实差异");
  assert.equal(turns().filter((item) => item.guidance?.value.includes("pica-bootstrap-product")).length, 1);
  console.log("离线 Provider 边界、项目隔离、规则启停、原文、方案版本、单次扫描与中断通过");
}

export async function checkDelegation(p, c, projectId, threadId) {
  const count = turns().length;
  await c.startThreadTurn({
    threadId,
    ...modes,
    message: { messageId: randomUUID(), text: "派单样例", role: "user", attachments: [] },
  });
  const parent = await until(
    () =>
      turns()
        .slice(count)
        .find((item) => item.text === "派单样例"),
    "未派发普通任务",
  );
  assert(parent.mcp.calls[0] && parent.mcp.calls[0] === parent.mcp.calls[1]);
  const step = await until(async () => {
    const trace = await p.trace({ projectId, threadId });
    return trace.steps.length === 1 && trace.steps[0].status === "completed" && trace.steps[0];
  }, "重复请求没有落为一次已完成的复审");
  assert.equal(step.modelSelection.model, "offline");
  await until(async () => {
    const { runs, subagents } = await c.getThreadProjection({ threadId });
    const wake = runs.at(-1);
    return (
      subagents.find((item) => item.id === step.id)?.completionDelivery?.state === "delivered" &&
      wake?.workStartedAt &&
      wake.status === "completed"
    );
  }, "父任务未被结果自动唤醒");
  const rows = turns().slice(count);
  assert.equal(rows.length, 3);
  const child = rows.find((item) => item.guidance.value.includes("仅完成分配给你的步骤"));
  assert.equal(JSON.parse(child.data.value).contract.version, 2);
  assert(!child.guidance.value.includes("delegate_task") && !child.guidance.value.includes("pica-seen"));
  const wake = rows.at(-1);
  assert(!wake.guidance.value.includes("delegate_task") && !wake.guidance.value.includes("pica-seen"));
  console.log("普通回合按角色共享工作区派单、同请求去重、子任务继承方案与自动唤醒通过");
}
