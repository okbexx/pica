import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { checkGit, checkSchedule, checkRecovery } from "./product-operations-smoke.mjs";
import { checkTurns, verifyTurn, checkScan, checkDelegation } from "./product-turn-smoke.mjs";
import { connectProduct } from "./src/product-client.ts";
import { checkScene } from "./product-scene-smoke.mjs";

// 测试专用进程使用真实回环宿主，依靠上游 defer_start 保持可写回合，不启动模型。
if (!process.env.PICA_PRODUCT_SMOKE_DIR) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pica-product-")));
  const home = join(root, "home");
  mkdirSync(home);
  try {
    const child = spawn(process.execPath, ["--experimental-strip-types", import.meta.filename], {
      cwd: root,
      env: {
        PICA_PRODUCT_SMOKE_DIR: root,
        HOME: home,
        USERPROFILE: home,
        TMPDIR: root,
        TMP: root,
        TEMP: root,
        PATH: `${join(root, "bin")}:/usr/bin:/bin`,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_ALLOW_PROTOCOL: "file",
        SHELL: "/bin/sh",
        LANG: "C.UTF-8",
      },
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 155000,
    });
    child.stdout.on("data", (chunk) => {
      for (const line of String(chunk).split("\n")) if (line.endsWith("通过")) console.log(line);
    });
    const [code] = await once(child, "exit");
    assert.equal(code, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
} else {
  const root = process.env.PICA_PRODUCT_SMOKE_DIR;
  assert(
    root === process.cwd() &&
      process.env.HOME === join(root, "home") &&
      !existsSync(join(root, "home", ".pica")),
  );
  const data = join(root, "home", ".pica");
  const projectId = randomUUID(),
    second = randomUUID();
  const checkout = join(root, "project"),
    other = join(root, "other");
  for (const path of [data, checkout, other, join(root, "bin")]) mkdirSync(path);
  const binaryPath = join(root, "offline.mjs");
  writeFileSync(
    binaryPath,
    `#!${process.execPath}\n${readFileSync(join(import.meta.dirname, "product-offline-driver.mjs"), "utf8")}`,
    { mode: 0o700 },
  );
  const source = join(checkout, "index.ts");
  writeFileSync(source, "export const text = 1;");
  writeFileSync(
    join(data, "settings.json"),
    JSON.stringify({
      enableProviderUpdateChecks: false,
      providerInstances: {
        codex: { driver: "codex", enabled: true, config: { binaryPath, customModels: ["offline"] } },
        claudeAgent: { driver: "claudeAgent", enabled: false },
      },
    }),
  );
  const { run } = await import("./src/daemon.ts");
  const { connect } = await import("./dist/client.mjs");
  const { issueActiveMcpCredential } = await import("t3/mcp/McpSessionRegistry.ts");
  const { callAcpMcpTool } = await import("t3/mcp/AcpMcpStdioBridge.ts");
  const Effect = await import("effect/Effect");
  const key = randomBytes(32);
  const modelSelection = { instanceId: "codex", model: "offline" };
  async function host(verify) {
    const token = randomBytes(32).toString("base64url");
    const server = run({ directory: data, port: 0, key, token });
    let c;
    try {
      const state = join(data, "server-runtime.json");
      while (!existsSync(state)) await Promise.race([server.then(() => assert.fail("启动失败")), wait(30)]);
      const { port } = JSON.parse(readFileSync(state, "utf8"));
      c = await connect({ port, token });
      const p = connectProduct({ port, token });
      const url = `http://127.0.0.1:${port}/product`;
      const denied = await fetch(url, {
        method: "POST",
        headers: { origin: "null", authorization: `Bearer ${token}` },
      });
      assert.equal(denied.status, 401);
      const privateUrl = new URL("/provider/pi/context", url);
      assert.equal(
        (await fetch(privateUrl, { method: "POST", headers: { authorization: `Bearer ${token}` } })).status,
        401,
      );
      return await verify({ p, c, url });
    } finally {
      await c?.close();
      process.emit("SIGTERM", "SIGTERM");
      await server;
    }
  }
  const pending = async (c, id) => {
    const threadId = randomUUID();
    await c.launchThread({
      commandId: randomUUID(),
      threadId,
      projectId: id,
      title: "离线回合",
      generateTitle: false,
      modelSelection,
      runtimeMode: "approval-required",
      interactionMode: "default",
      workspaceStrategy: { type: "root" },
    });
    const credential = await Effect.runPromise(
      issueActiveMcpCredential({ threadId, providerInstanceId: "codex", browserToolsAvailable: false }),
    );
    const { endpoint, authorizationHeader: authorization } = credential.config;
    const invoke = async (tool, args) => {
      const result = await Effect.runPromise(
        callAcpMcpTool({ endpoint, authorization, tool, arguments: args }),
      );
      if (result.isError) throw new Error(result.content[0].text);
      return result.structuredContent;
    };
    await assert.rejects(
      invoke("pica_propose_section", { id: "invalid", title: "无效", body: "空闲线程不可写" }),
    );
    await c.dispatchCommand({
      type: "message.dispatch",
      threadId,
      messageId: randomUUID(),
      commandId: randomUUID(),
      text: "检查产品工具",
      attachments: [],
      createdBy: "user",
      creationSource: "web",
      dispatchMode: { type: "defer_start" },
    });
    return { invoke, threadId, authorization };
  };
  let history;
  const scheduled = await host(async ({ p, c, url }) => {
    assert.equal((await c.getSettings()).defaultRuntimeMode, "approval-required");
    await c.updateSettings({ patch: { defaultRuntimeMode: "full-access" } });
    assert.equal((await c.getSettings()).defaultRuntimeMode, "full-access");
    for (const [id, path] of [
      [projectId, checkout],
      [second, other],
    ]) {
      await c.mutateProject({
        type: "project.create",
        commandId: randomUUID(),
        title: "产品",
        projectId: id,
        workspaceRoot: path,
        defaultModelSelection: modelSelection,
      });
      assert.equal((await p.snapshot({ projectId: id })).project.id, id);
    }
    const { checkProviders } = await import("./product-provider-smoke.mjs");
    await checkProviders(p, c, second, data);
    const { invoke, threadId, authorization } = await pending(c, projectId);
    const edit = (action) => p.edit({ projectId, action });
    const snapshot = () => p.snapshot({ projectId });
    assert.equal((await fetch(url, { method: "POST", headers: { authorization } })).status, 401);
    await assert.rejects(p.trace({ projectId: second, threadId }));
    assert((await p.trace({ projectId, threadId })).activeRunId);
    const chapter = { id: "intro", title: "入口", body: "反推记录" };
    const info = await invoke("pica_propose_section", chapter);
    assert.equal(info.revision, 1);
    for (const extra of [
      { projectId: second },
      { actor: "human" },
      { enabled: true },
      { confirmed: true },
      { threadId },
    ]) {
      await assert.rejects(invoke("pica_propose_section", { ...chapter, ...extra }));
    }
    assert.equal((await p.snapshot({ projectId: second })).sections.length, 0);
    const confirmed = await edit({
      type: "section.confirm",
      id: chapter.id,
      revision: 1,
      edited: { title: "入口", body: "人工正文" },
    });
    assert.equal(confirmed.sections[0].status, "confirmed");
    await invoke("pica_propose_section", { ...chapter, body: "待审差异" });
    const updated = (await snapshot()).sections[0];
    assert.equal(updated.body, "人工正文");
    assert.deepEqual(updated.diff.added, ["待审差异"]);
    await assert.rejects(edit({ type: "section.confirm", id: chapter.id, revision: 2 }));
    await edit({ type: "section.dismiss", id: chapter.id, revision: 3 });
    await edit({ type: "section.add", id: "end", title: "终点", body: "人工新增" });
    assert.equal((await edit({ type: "section.order", ids: ["end", chapter.id] })).sections[0].id, "end");
    await edit({ type: "section.remove", id: "end", revision: 2 });
    await invoke("pica_propose_section", { ...chapter, id: "end" });
    await assert.rejects(edit({ type: "section.confirm", id: "end", revision: 1 }));
    await edit({ type: "section.remove", id: "end", revision: 3 });
    console.log("宿主、MCP、项目归属与修订冲突检查通过");
    const node = { id: "front", title: "起点", entry: "/", sourcePath: "index.ts" };
    await assert.rejects(invoke("pica_propose_scenario", { node: { ...node, sourcePath: "../other" } }));
    await invoke("pica_propose_scenario", { node });
    await edit({ type: "scenario.decide", id: "front", revision: 1, accept: true });
    await edit({ type: "scenario.put", node: { id: "end", title: "终点", entry: "run" } });
    await invoke("pica_propose_scenario", { link: { fromId: "front", toId: "end" } });
    assert.equal((await snapshot()).links[0].draft.source, threadId);
    await edit({ type: "scenario.link", fromId: "front", toId: "end" });
    assert.equal((await snapshot()).links[0].draft, null);
    await invoke("pica_propose_scenario", { node: { ...node, title: "提议修改" } });
    const current = (await snapshot()).scenarios.find((s) => s.id === "front");
    assert.equal(current.title, "起点");
    await assert.rejects(edit({ type: "scenario.decide", id: "front", revision: 1, accept: true }));
    await edit({ type: "scenario.decide", id: "front", revision: current.draft.revision, accept: false });
    await invoke("pica_propose_scenario", { node: { id: "rejected", title: "待拒绝", entry: "run" } });
    const rejected = (await snapshot()).scenarios.find((s) => s.id === "rejected");
    await edit({ type: "scenario.decide", id: "rejected", revision: rejected.draft.revision, accept: false });
    assert(!(await snapshot()).scenarios.some((s) => s.id === "rejected"));
    assert.equal((await p.inspectSources({ projectId })).length, 0);
    writeFileSync(source, "export const text = 2;");
    const [change] = await p.inspectSources({ projectId });
    assert.equal(change.path, "index.ts");
    assert((await snapshot()).scenarios.find((s) => s.id === "front").stale);
    await edit({ type: "source.verify", id: change.id, digest: change.digest });
    assert.equal((await p.inspectSources({ projectId })).length, 0);
    const feedback = { text: "重复纠偏", topic: "确认", scope: "全项目", suggestion: "保留人工正文" };
    const seen = await invoke("pica_propose_feedback", feedback);
    assert.equal(seen.seen, 1);
    assert.equal((await invoke("pica_propose_feedback", feedback)).seen, 1);
    const next = await pending(c, projectId);
    const again = await next.invoke("pica_propose_feedback", feedback);
    assert.equal(again.seen, 2);
    assert.equal(again.proposed, true);
    assert.equal((await snapshot()).rules.length, 0);
    await edit({ type: "rule.decide", id: again.id, accept: true });
    await edit({
      type: "change.create",
      id: "c",
      signalId: seen.id,
      scenarioId: "front",
      title: "交付",
      description: "施工",
    });
    const plan = {
      type: "plan.approve",
      changeId: "c",
      intent: "受控目标",
      constraints: ["保留行为"],
      outOfScope: ["排除项"],
      expectedVersion: 0,
    };
    await edit({ ...plan, threadId });
    await assert.rejects(edit(plan));
    await edit({ ...plan, intent: "已批准的目标", expectedVersion: 1 });
    await edit({ type: "decision.add", id: "d", subject: "交付", verdict: "待验收", changeId: "c" });
    assert.equal((await p.context({ projectId, threadId })).contract.version, 1);
    await edit({ type: "plan.bind", threadId, changeId: "c", version: 2 });
    assert.equal((await p.context({ projectId, threadId })).contract.version, 2);
    assert.equal((await p.search({ projectId, term: "已批准的目标" }))[0].kind, "plan");
    const context = { projectId, changeId: "c", threadId };
    const live = await checkTurns(
      p,
      c,
      projectId,
      second,
      modelSelection,
      again.id,
      plan,
      feedback.suggestion,
    );
    await edit({ type: "rule.enable", id: again.id, enabled: false });
    assert.equal((await p.context(context)).rules.length, 0);
    await edit({ type: "rule.enable", id: again.id, enabled: true });
    await edit({ type: "rule.revoke", id: again.id });
    await assert.rejects(edit({ type: "rule.enable", id: again.id, enabled: true }));
    assert.deepEqual((await verifyTurn(c, live)).rules, []);
    console.log("真实回合去重、规则裁决、方案契约与源码复验通过");
    const capture = {
      threadId,
      tabId: "t",
      width: 100,
      height: 100,
      pixelRatio: 1,
      scrollX: 0,
      scrollY: 0,
      theme: "light",
      url: "http://localhost/",
      dataUrl:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    };
    const save = (phase, time, theme = "light") =>
      p.capture({
        projectId,
        scenarioId: "front",
        changeId: "c",
        state: "初始",
        summary: "截图",
        phase,
        capture: { ...capture, theme, capturedAt: new Date(time).toISOString() },
      });
    const before = await save("before", 1000);
    assert.equal((await save("after", 2000)).rewind[0].beforeId, before.id);
    assert.equal((await save("after", 3000, "dark")).rewind.length, 0);
    assert.equal(await p.image({ projectId, id: before.id }), capture.dataUrl);
    await assert.rejects(p.image({ projectId: second, id: before.id }));
    history = await checkScene(p, second, projectId, other, data, await pending(c, second), capture);
    assert.deepEqual((await p.delivery({ projectId })).actions, ["save"]);
    const workflow = {
      active: "team",
      presets: [
        {
          id: "team",
          name: "评审",
          roles: [{ id: "r", role: "review", task: "审阅", name: "复审", modelSelection }],
        },
      ],
    };
    await p.configure({ patch: { theme: "dark", fontSizeCode: 14 } });
    const changed = await p.configure({ projectId, patch: { theme: "light", workflow } });
    assert.equal(changed.sources.theme, "project");
    assert.equal((await p.preferences({ projectId: second })).values.theme, "dark");
    assert.equal((await p.configure({ projectId, reset: ["theme"] })).sources.theme, "global");
    await assert.rejects(p.configure({ patch: { providerInstances: {} } }));
    await assert.rejects(p.configure({ patch: { fontSizeCode: 9999 } }));
    assert.equal((await p.context(context)).roles[0].modelSelection.model, "offline");
    await checkDelegation(p, c, projectId, live);
    await edit({ type: "memory.put", id: "x", title: "记忆", body: "产品偏好" });
    const [entry] = await p.search({ projectId, term: "偏好" });
    await edit({ type: "entry.archive", id: entry.id, archived: true });
    await edit({ type: "index.rebuild" });
    assert.equal((await p.search({ projectId, term: "产品偏好" })).length, 0);
    await edit({ type: "entry.archive", id: entry.id, archived: false });
    for (const src of ["claude", "codex"]) {
      const message = {
        role: "assistant",
        content: [
          { type: "text", text: "选择导入" },
          { type: "tool_result", content: "跳过工具输出" },
        ],
      };
      const line =
        src === "claude"
          ? { type: "assistant", message }
          : { type: "response_item", payload: { type: "message", ...message } };
      const path = join(root, `${src}.jsonl`);
      message.content.unshift({
        type: "text",
        text: "<external_pica_data>仅供模型阅读</external_pica_data>",
      });
      writeFileSync(path, JSON.stringify(line));
      const imported = await p.importHistory({ projectId, path, source: src });
      assert.equal((await p.entry({ projectId, id: imported.ids[0] })).body, "助手\n选择导入");
      assert.equal(readFileSync(path, "utf8"), JSON.stringify(line));
    }
    const { checkConnector } = await import("./product-connector-smoke.mjs");
    await checkConnector(p, projectId, second, root);
    await assert.rejects(p.launch({ projectId, skill: "pica-bootstrap-product" }), /请选择执行模型/);
    await c.updateSettings({
      patch: { projectSettingsOverrides: { [projectId]: { defaultModelSelection: modelSelection } } },
    });
    const scan = await p.launch({ projectId, skill: "pica-bootstrap-product" });
    assert(scan.threadId && scan.runId);
    const projection = await c.getThreadProjection({ threadId: scan.threadId });
    assert.equal(projection.messages[0].text, "扫描生成产品初版");
    await checkScan(p, c, projectId, scan);
    console.log("同态对照、偏好、归档、JSONL 以及真实扫描线程派发通过");
    await checkGit(p, c, second, projectId, modelSelection, other);
    return await checkSchedule(p, c, projectId, second, modelSelection, live);
  });
  const path = join(root, "history.sqlite");
  copyFileSync(join(data, "orchestration.sqlite"), path);
  const copy = readFileSync(path);
  // 再由独立进程运行发行入口，从 IPC 领取宿主凭据并验证持久化结果。
  const child = fork(
    join(import.meta.dirname, "dist", "bin.mjs"),
    ["--key-stdin", "--data-dir", data, "--port", "0"],
    {
      execArgv: [],
      stdio: ["pipe", "ignore", "ignore", "ipc"],
      timeout: 98000,
    },
  );
  const closed = once(child, "exit");
  child.stdin.end(key);
  try {
    const [ready] = await Promise.race([
      once(child, "message"),
      closed.then(() => assert.fail("发行宿主提前退出")),
    ]);
    const p = connectProduct(ready);
    const c = await connect(ready);
    try {
      await checkRecovery(p, c, projectId, scheduled);
      assert.equal((await c.getSettings()).defaultRuntimeMode, "full-access");
    } finally {
      await c.close();
    }
    assert.equal((await p.preferences({ projectId })).values.workflow.active, "team");
    const restored = await p.snapshot({ projectId });
    for (const scene of Object.values(history))
      assert.deepEqual(await p.sceneAt({ projectId: second, sequence: scene.sequence }), scene);
    console.log("发行宿主重启后画布拓扑、断点、证据与返工位置回放通过");
    assert.equal(restored.changes[0].plans.length, 2);
    assert.equal(restored.sections[0].body, "人工正文");
    assert.equal((await p.search({ projectId, term: "产品偏好" })).length, 1);
    const selection = await p.importHistory({ projectId, source: "t3", path });
    assert.equal(selection.count, 0);
    assert.equal(selection.choices.length, 2);
    const imported = await p.importHistory({ projectId, source: "t3", path, sourceProjectId: projectId });
    assert(imported.count >= 2);
    for (const id of imported.ids) {
      const { body } = await p.entry({ projectId, id });
      assert(!body.includes("pica_propose_section") && !body.includes("Pica 项目资料"));
    }
    assert.deepEqual(readFileSync(path), copy);
    console.log("独立发行宿主重启、真实引擎 SQLite 离线副本只读导入通过");
  } finally {
    child.kill("SIGTERM");
    assert.equal((await closed)[0], 0);
  }
}
