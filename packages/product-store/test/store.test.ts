import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { openProductStore, type ApplicationEvent, type HumanConfirmation } from "../src/index.ts";

const human: HumanConfirmation = { actor: "human", confirmed: true, by: "审核人" };
// 模拟越过类型检查直接调用的外部输入。
const agent = { actor: "agent", confirmed: true, by: "助手" } as unknown as HumanConfirmation;

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "pica-product-"));
  const dir = join(root, "data");
  let store = openProductStore(dir);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    dir,
    store,
    reopen() {
      store.close();
      store = openProductStore(dir);
      return store;
    },
  };
}

test("反推只能更新未确认章节，确认须匹配实际审阅的版本", (t) => {
  const { store, reopen } = fixture(t);
  const project = store.createProject({ id: "p", title: "甲" });
  const initial = project.proposeSection({ id: "a", title: "原题", body: "初次反推" });
  assert.equal(initial.status, "inferred");
  const next = project.proposeSection({ id: "a", title: "改题", body: "二次反推" });
  assert.equal(next.body, "二次反推");
  assert.throws(() => project.confirmSection("a", initial.revision, human), /章节已变化/);
  assert.throws(() => project.confirmSection("a", next.revision, agent), /人工确认/);
  const approved = project.confirmSection("a", next.revision, human);
  assert.equal(approved.status, "confirmed");
  assert.equal(approved.confirmedBy, human.by);

  const proposal = { title: "新题", body: "第三次反推" };
  const pending = project.proposeSection({ id: "a", ...proposal });
  assert.deepEqual(pending, { ...approved, revision: approved.revision + 1, proposal });
  const restored = reopen().project("p");
  assert.deepEqual(restored.getSection("a"), pending);
  assert.equal(restored.search("二次反推").length, 1);
  assert.equal(restored.search("第三次反推").length, 0);
  const revised = restored.confirmSection("a", pending.revision, human, { title: "手改", body: "人工修订" });
  assert.equal(revised.body, "人工修订");
  assert.equal(revised.proposal, null);
  assert.equal(restored.search("二次反推").length, 0);
  assert.equal(restored.search("人工修订").length, 1);
  const update = restored.proposeSection({ id: "a", ...proposal });
  assert.equal(restored.confirmSection("a", update.revision, human).body, proposal.body);
  assert.equal(restored.listSections().length, 1);
});

test("三字以上整句匹配，一两字按码点走字面量子串检索，项目间互不混入", (t) => {
  const { store, dir } = fixture(t);
  const first = store.createProject({ id: "a", title: "甲" });
  const second = store.createProject({ id: "b", title: "乙" });
  const body = '中文搜索词 "OR" %_ \\ 星🌙';
  first.proposeSection({ id: "same", title: "甲文档", body });
  second.proposeSection({ id: "same", title: "乙文档", body });
  first.addSignal({ id: "other", text: "无关内容", source: "原文" });
  for (const term of ["中文搜索词", "文搜索", "搜索", "索", "%", "_", "\\", "%_", '"OR"', "星🌙"]) {
    assert.deepEqual(first.search(term), [{ kind: "section", id: "same", title: "甲文档", body }], term);
    assert.equal(second.search(term)[0]?.title, "乙文档");
  }
  for (const term of ["", "  ", "字母 OR 文", '""*', "索_", "甲%"]) {
    assert.deepEqual(first.search(term), []);
  }
  const db = new DatabaseSync(join(dir, "pica.sqlite"), { readOnly: true });
  try {
    const schema = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'product_search'").get();
    assert.match(String(schema?.sql), /fts5[\s\S]*trigram/i);
  } finally {
    db.close();
  }
});

test("画布连线、改动来源与证据只能引用同一项目的对象", (t) => {
  const { store, reopen } = fixture(t);
  const p = store.createProject({ id: "p", title: "甲", definition: "项目定义" });
  const q = store.createProject({ id: "q", title: "乙" });
  p.putScenario({ id: "start", title: "起点", entry: "输入", sourcePath: "src/start.ts", symbol: "start" });
  q.putScenario({ id: "end", title: "终点", entry: "乙输出" });
  assert.throws(() => p.connectScenarios("start", "end"), /FOREIGN KEY/);
  p.putScenario({ id: "end", title: "终点", entry: "输出" });
  p.connectScenarios("start", "end");
  p.addSignal({ id: "s", source: "记录", text: "一条反馈" });
  const change = { id: "c", title: "一次改动", description: "范围说明", signalId: "s", scenarioId: "end" };
  assert.throws(() => q.createChange(change), /FOREIGN KEY/);
  p.createChange(change);
  const item = {
    id: "e",
    scenarioId: "end",
    changeId: "c",
    kind: "行为",
    reference: "result.txt",
    summary: "实际输出",
    conditions: "相同输入",
    capturedAt: new Date().toISOString(),
  };
  assert.throws(() => q.addEvidence(item), /FOREIGN KEY/);
  p.addEvidence(item);
  const saved = reopen();
  const first = saved.project("p");
  assert.equal(saved.getProject("p")?.definition, "项目定义");
  assert.equal(first.listScenarios().length, 2);
  assert.deepEqual(first.listLinks(), [{ fromId: "start", toId: "end" }]);
  assert.equal(first.listSignals()[0]?.text, "一条反馈");
  assert.deepEqual(first.listChanges(), [change]);
  assert.deepEqual(first.listEvidence(), [item]);
  assert.deepEqual(saved.project("q").listEvidence(), []);
  assert.equal(first.search("实际输出")[0]?.kind, "evidence");
});

test("规则只从人工确认产生，停用可恢复，撤销后保留溯源且不可激活", (t) => {
  const { store, reopen } = fixture(t);
  const p = store.createProject({ id: "p", title: "甲" });
  const rule = { id: "r", text: "一条规则", source: "人工提议", scope: "全项目" };
  assert.throws(() => p.confirmRule(rule, agent), /人工确认/);
  assert.throws(
    () => p.confirmRule(rule, { ...human, confirmed: false } as unknown as HumanConfirmation),
    /人工确认/,
  );
  assert.throws(() => p.confirmRule({ ...rule, source: "" }, human), /CHECK/);
  assert.deepEqual(p.listRules(), []);
  p.confirmRule(rule, human);
  assert.equal(p.search(rule.text)[0]?.kind, "rule");
  p.setRuleEnabled("r", false);
  assert.equal(p.listRules()[0]?.enabled, false);
  p.setRuleEnabled("r", true);
  assert.equal(p.listRules()[0]?.enabled, true);
  p.revokeRule("r");
  const restored = reopen().project("p");
  assert.throws(() => restored.setRuleEnabled("r", true), /已撤销/);
  assert.throws(() => restored.confirmRule(rule, human), /UNIQUE/);
  assert.deepEqual(restored.search(rule.text), []);
  const [row] = restored.listRules();
  assert.ok(row?.revokedAt);
  assert.equal(row.confirmedBy, human.by);
  assert.equal(row.source, rule.source);
  assert.equal(row.enabled, false);
});

test("裁决不可替换，已批准方案按项目和改动追加版本，旧契约不变", (t) => {
  const { store, dir, reopen } = fixture(t);
  const first = store.createProject({ id: "p", title: "甲" });
  const second = store.createProject({ id: "q", title: "乙" });
  for (const project of [first, second]) {
    project.createChange({ id: "c", title: "改动", description: "说明" });
  }
  const plan = { intent: "原意图", constraints: ["原约束"], outOfScope: ["排除项"] };
  const decision = { id: "d", subject: "范围", verdict: "维持", changeId: "c" };
  assert.throws(() => first.approvePlan("c", plan, agent), /人工确认/);
  assert.throws(() => first.recordDecision(decision, agent), /人工确认/);
  assert.equal(first.approvePlan("c", plan, human), 1);
  assert.equal(first.approvePlan("c", { ...plan, intent: "新意图" }, human), 2);
  assert.equal(second.approvePlan("c", plan, human), 1);
  first.recordDecision(decision, human);
  assert.throws(() => first.recordDecision({ ...decision, verdict: "变更" }, human), /UNIQUE/);
  const db = new DatabaseSync(join(dir, "pica.sqlite"));
  try {
    for (const table of ["decisions", "approved_plans"]) {
      assert.throws(() => db.exec(`UPDATE ${table} SET changeId = 'c'`), /只允许追加/);
      assert.throws(() => db.exec(`DELETE FROM ${table}`), /只允许追加/);
    }
  } finally {
    db.close();
  }
  const restored = reopen().project("p");
  assert.equal(restored.listDecisions()[0]?.verdict, "维持");
  const plans = restored.listPlans("c");
  assert.deepEqual(
    plans.map((p) => p.version),
    [1, 2],
  );
  assert.equal(plans[0]?.intent, plan.intent);
  assert.deepEqual(plans[0]?.constraints, plan.constraints);
  assert.deepEqual(plans[0]?.outOfScope, plan.outOfScope);
  assert.equal(plans[1]?.intent, "新意图");
});

test("全局游标跨重启补齐，重复读取不会回退标题或重复投影，不复制线程原文", (t) => {
  const { store, dir, reopen } = fixture(t);
  const events: ApplicationEvent[] = [
    { sequence: 1, type: "project.created", payload: { projectId: "p", title: "初始项目" } },
    { sequence: 3, event: { type: "thread.created", text: "线程私有原文" } },
    { sequence: 4, type: "project.meta-updated", payload: { projectId: "p", title: "更新项目" } },
    { sequence: 5, type: "project.meta-updated", payload: { projectId: "p" } },
    { sequence: 6, event: { type: "thread.removed" } },
  ];
  assert.equal(store.getLastEventSeq(), 0);
  assert.equal(store.consumeEvents(events.slice(0, 2)), 3);
  store.project("p").setDefinition("产品定义", human);
  store.project("p").addSignal({ id: "s", source: "来源", text: "保留数据" });
  const restored = reopen();
  assert.equal(restored.getLastEventSeq(), 3);
  const afterSequence = restored.getLastEventSeq();
  assert.equal(restored.consumeEvents(events.filter((event) => event.sequence > afterSequence)), 6);
  assert.equal(restored.consumeEvents(events), 6);
  assert.equal(restored.consumeEvents(events.slice(0, 1)), 6);
  assert.equal(restored.listProjects().length, 1);
  assert.equal(restored.getProject("p")?.title, "更新项目");
  assert.equal(restored.getProject("p")?.definition, "产品定义");
  const project = restored.project("p");
  assert.equal(project.search("更新项目").length, 1);
  assert.deepEqual(project.search("初始项目"), []);
  assert.deepEqual(project.search("线程私有原文"), []);
  const deletedAt = new Date().toISOString();
  restored.consumeEvents([{ sequence: 7, type: "project.deleted", payload: { projectId: "p", deletedAt } }]);
  assert.deepEqual(restored.listProjects(), []);
  assert.equal(restored.getProject("p")?.deletedAt, deletedAt);
  assert.equal(project.listSignals().length, 1);
  assert.ok(readdirSync(dir).every((name) => /^pica\.sqlite(?:-shm|-wal)?$/.test(name)));
});

test("投影失败时整批数据、搜索索引和游标一并回滚，修复后可重放", (t) => {
  const { store, reopen } = fixture(t);
  const created: ApplicationEvent = {
    sequence: 1,
    type: "project.created",
    payload: { projectId: "p", title: "项目原名" },
  };
  const renamed: ApplicationEvent = {
    sequence: 2,
    type: "project.meta-updated",
    payload: { projectId: "p", title: "项目新名" },
  };
  store.consumeEvents([created]);
  assert.throws(
    () =>
      store.consumeEvents([
        renamed,
        {
          sequence: 3,
          type: "project.deleted",
          payload: { projectId: "missing", deletedAt: new Date().toISOString() },
        },
      ]),
    /不存在/,
  );
  const restored = reopen();
  assert.equal(restored.getLastEventSeq(), 1);
  assert.equal(restored.getProject("p")?.title, "项目原名");
  assert.deepEqual(restored.project("p").search("项目新名"), []);
  assert.equal(restored.project("p").search("项目原名").length, 1);
  assert.throws(() => restored.consumeEvents([{ sequence: 3, event: {} }, renamed]), /升序/);
  assert.throws(() => restored.consumeEvents([{ sequence: 1.5, event: {} }]), /正整数/);
  assert.equal(restored.getLastEventSeq(), 1);
  assert.equal(restored.consumeEvents([created, renamed, renamed]), 2);
  assert.equal(restored.getProject("p")?.title, "项目新名");
});
