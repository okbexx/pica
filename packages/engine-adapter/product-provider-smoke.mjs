import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { productCommands } from "./src/product-client.ts";
import { until } from "./product-turn-smoke.mjs";

export async function checkProviders(p, c, projectId, data) {
  const instanceId = "local-gateway";
  const account = async (id) => (await p.providerAccounts({})).instances.find((row) => row.instanceId === id);
  assert(!productCommands.includes("providerAuth") && !productCommands.includes("setProviderSecret"));
  await assert.rejects(p.providerAuth({ instanceId: "claudeAgent", action: "start" }));
  const codex = await until(
    async () => (await account("codex"))?.canLogin && (await account("codex")),
    "缺少官方 CLI 登录入口",
  );
  assert(!codex.usable && codex.methods.some(({ id }) => id === "cli"));
  const auth = (action, extra = {}) => p.providerAuth({ instanceId: "codex", action, ...extra });
  await auth("start", { methodId: "cli" });
  const login = await until(async () => {
    const state = await auth("read");
    return (
      state.interaction?.type === "terminal" && state.interaction.output.includes("offline-login") && state
    );
  }, "未进入隔离 CLI 登录");
  await auth("respond", {
    flowId: login.flowId,
    interactionId: login.interaction.id,
    response: { type: "terminal", data: "accept\r" },
  });
  await until(async () => {
    const result = await auth("read");
    if (result.phase === "failed") assert.fail("离线 CLI 未通过账号复核");
    return result.phase === "succeeded";
  }, "登录未结束");
  await until(async () => (await account("codex")).auth === "authenticated", "未刷新登录状态");
  const secret = randomBytes(30).toString("base64url");
  const bad = randomBytes(30).toString("base64url");
  const forbidden = (value) => [secret, bad].some((key) => value.includes(key));
  await p.setProviderSecret({ instanceId: "claudeAgent", value: bad });
  const native = await account("claudeAgent");
  assert(native.hasSecret && !native.enabled && !native.canLogin && !native.usable);
  const variable = (await c.getSettings()).providerInstances.claudeAgent.environment[0];
  assert(variable.name === "ANTHROPIC_API_KEY" && variable.valueRedacted && !variable.value);
  assert(!forbidden(readFileSync(join(data, "settings.json"))));
  await p.setProviderSecret({ instanceId: "claudeAgent", value: null });
  assert(!(await account("claudeAgent")).hasSecret);
  const posts = [];
  let denyChat = false;
  const server = createServer(async (request, response) => {
    const { authorization } = request.headers;
    if (authorization !== `Bearer ${secret}` || (denyChat && request.method === "POST")) {
      response.writeHead(401);
      response.end(JSON.stringify({ error: { message: authorization } }));
      return;
    }
    if (request.method === "GET" && request.url === "/v1/models") {
      response.writeHead(200, {
        "content-type": "application/json",
        "x-ratelimit-limit-requests": 100,
        "x-ratelimit-remaining-requests": 63,
      });
      response.end(JSON.stringify({ data: [{ id: "local-one" }, { id: "local-two" }] }));
      return;
    }
    assert(request.url === "/v1/chat/completions" && request.method === "POST");
    let body = "";
    for await (const buf of request) body += buf;
    assert(!forbidden(body));
    const payload = JSON.parse(body);
    posts.push(payload);
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "x-ratelimit-limit-tokens": 100,
      "x-ratelimit-remaining-tokens": 15,
    });
    const event = (delta, finish_reason = null) =>
      `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\r\n\r\n`;
    if (payload.messages.at(-1).content === "工具样例") {
      const fn = { name: "pica_propose_feedback", arguments: JSON.stringify({ text: "样例反馈" }) };
      response.end(
        event({ tool_calls: [{ index: 0, id: "call", type: "function", function: fn }] }, "tool_calls") +
          "data: [DONE]\n\n",
      );
      return;
    }
    const first = Buffer.from(event({ role: "assistant", content: "样例\n\n" }));
    response.write(first.subarray(0, first.indexOf("样") + 1));
    response.write(first.subarray(first.indexOf("样") + 1));
    if (payload.messages.at(-1).content === "停止") return;
    await wait(350);
    response.end(event({ content: "回复" }) + event({}, "stop") + "data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  const set = (value) => p.setProviderSecret({ instanceId, baseUrl, value });
  try {
    for (const config of [
      { baseUrl, apiKey: bad },
      { baseUrl: `${baseUrl}?token=${bad}` },
      { baseUrl: "http://example.invalid/v1" },
    ]) {
      await assert.rejects(
        c.updateSettings({
          patch: {},
          providerInstanceMutation: {
            operation: "create",
            instanceId,
            instance: { driver: "openai-compatible", enabled: true, config },
          },
        }),
        (error) => !forbidden(String(error)),
      );
    }
    await c.updateSettings({
      patch: {},
      providerInstanceMutation: {
        operation: "create",
        instanceId,
        instance: {
          driver: "openai-compatible",
          displayName: "回环网关",
          enabled: true,
          config: { baseUrl },
        },
      },
    });
    const state = await until(() => account(instanceId), "实例未发现");
    assert(!state.usable && !state.hasSecret && !state.canLogin && state.canSetSecret);
    await assert.rejects(p.setProviderSecret({ instanceId, baseUrl: baseUrl + "/two", value: secret }));
    await set(bad);
    await until(async () => (await account(instanceId)).auth === "unauthenticated", "鉴权错误被误判");
    await set(secret);
    const ready = await until(async () => {
      const row = await account(instanceId);
      return row.usable && row;
    }, "未通过发现和认证");
    assert.deepEqual(
      ready.models.map((model) => model.slug),
      ["local-one", "local-two"],
    );
    assert.equal(ready.usageLimits.windows[0].usedPercent, 37);
    const threadId = randomUUID();
    const modes = { runtimeMode: "approval-required", interactionMode: "default" };
    await c.launchThread({
      commandId: randomUUID(),
      projectId,
      threadId,
      title: "本机网关",
      generateTitle: false,
      modelSelection: { instanceId, model: "local-one" },
      workspaceStrategy: { type: "root" },
      ...modes,
    });
    const run = async (text, model, expected = "completed") => {
      const messageId = randomUUID();
      await c.startThreadTurn({
        threadId,
        ...modes,
        modelSelection: { instanceId, model },
        message: { messageId, text, role: "user", attachments: [] },
      });
      let partial = false;
      const projection = await until(async () => {
        const current = await c.getThreadProjection({ threadId });
        assert(!forbidden(JSON.stringify(current)));
        const item = current.runs.find((row) => row.userMessageId === messageId);
        if (item?.status === "failed" && expected !== "failed") assert.fail("网关驱动回合失败");
        if (
          !partial &&
          current.messages.some((msg) => msg.runId === item?.id && msg.streaming && msg.text === "样例\n\n")
        ) {
          partial = true;
          if (expected === "interrupted") await c.interruptThreadTurn({ threadId, runId: item.id });
        }
        return item?.status === expected && current;
      }, "网关回合未按预期结束");
      if (expected === "completed") {
        assert(partial);
        assert.equal(projection.messages.at(-1).text, "样例\n\n回复");
      }
    };
    await run("保持原文", "local-two");
    assert.equal(posts.length, 1);
    assert(
      posts[0].stream && posts[0].model === "local-two" && posts[0].messages.at(-1).content === "保持原文",
    );
    assert(posts[0].tools.some(({ function: fn }) => fn.name === "delegate_task"));
    assert.equal(
      (await account(instanceId)).usageLimits.windows.find((entry) => entry.id === "tokens").usedPercent,
      85,
    );
    await run("工具样例", "local-one");
    assert.equal(posts.at(-1).messages.at(-1).role, "tool");
    assert(posts.at(-1).messages.some((msg) => msg.role === "assistant" && msg.content === "样例\n\n回复"));
    await run("停止", "local-one", "interrupted");
    denyChat = true;
    await run("拒绝", "local-one", "failed");
    await until(async () => (await account(instanceId)).auth === "unauthenticated", "聊天鉴权错误被误判");
    for (const value of [await c.getSettings(), await c.getConfig(), await p.providerAccounts({})])
      assert(!forbidden(JSON.stringify(value)));
    for (const name of readdirSync(data, { recursive: true, withFileTypes: true })) {
      if (name.isFile()) assert(!forbidden(readFileSync(join(name.parentPath, name.name))));
    }
    await set(null);
    assert(!(await account(instanceId)).hasSecret);
    await c.updateSettings({ patch: {}, providerInstanceMutation: { operation: "remove", instanceId } });
    console.log("登录流、回环网关、模型选择、流式输出、历史、真实工具、限额、打断、鉴权失败与密钥隔离通过");
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
