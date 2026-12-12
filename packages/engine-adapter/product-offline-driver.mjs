// 冒烟专用的本地标准输入输出对端。只记隔离样例文本、项目字段、工具名和回执，不记录认证头。
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";

const login = join(process.env.HOME, "login-fixture");
if (process.argv[2] === "login") {
  console.log("offline-login");
  for await (const line of createInterface({ input: process.stdin })) {
    if (line === "accept") writeFileSync(login, "accepted");
    process.exit(0);
  }
}
if (!process.argv.includes("app-server") || process.argv.includes("--help")) {
  console.log("codex-cli 0.0.1");
  process.exit(0);
}
const dir = process.env.HOME;
const now = () => Math.floor(Date.now() / 1000);
const send = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const sessions = new Map();
const channels = new Map();
async function probe(channel, role) {
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...channel.http_headers,
  };
  async function send(method, params, id) {
    const res = await fetch(channel.url, {
      method: "POST",
      headers,
      redirect: "error",
      body: JSON.stringify({ jsonrpc: "2.0", method, params, id }),
    });
    if (!res.ok) throw new Error("离线工具调用失败");
    const session = res.headers.get("mcp-session-id");
    if (session) headers["mcp-session-id"] = session;
    const body = await res.text();
    if (id === undefined) return;
    const line = body.split("\n").find((entry) => entry.startsWith("data:"));
    return JSON.parse(line?.slice(5) ?? body).result;
  }
  await send(
    "initialize",
    { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "offline", version: "1" } },
    1,
  );
  await send("notifications/initialized", {});
  const tools = (await send("tools/list", {}, 2)).tools.map(({ name }) => name);
  const calls = [];
  if (role) {
    await send("tools/call", { name: "orchestrator_capabilities", arguments: {} }, 3);
    const args = {
      task: "独立离线复审",
      role: role.role,
      target: role.target,
      isolation: role.isolation,
      clientRequestId: randomUUID(),
      mode: "async",
    };
    for (const id of [4, 5]) {
      const result = await send("tools/call", { name: "delegate_task", arguments: args }, id);
      calls.push(result?.structuredContent?.taskId ?? null);
    }
  } else {
    const args = { text: "纠偏", topic: "paper", suggestion: "保留纸面", scope: "页面" };
    for (const id of [3, 4]) {
      const result = await send("tools/call", { name: "pica_propose_feedback", arguments: args }, id);
      calls.push(result?.structuredContent ?? null);
    }
  }
  return { tools, calls };
}
for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params = {} } = JSON.parse(line);
  if (id === undefined) continue;
  const reply = (result) => send({ id, result });
  switch (method) {
    case "initialize":
      reply({ codexHome: dir, platformFamily: "unix", platformOs: process.platform, userAgent: "offline" });
      break;
    case "account/read":
      reply({ account: existsSync(login) ? { type: "apiKey" } : null, requiresOpenaiAuth: false });
      break;
    case "thread/start":
    case "thread/resume": {
      const cwd = params.cwd ?? dir;
      const thread = {
        id: params.threadId ?? randomUUID(),
        sessionId: randomUUID(),
        cwd,
        source: "appServer",
        modelProvider: "offline",
        cliVersion: "0.0.1",
        createdAt: now(),
        updatedAt: now(),
        ephemeral: false,
        preview: "",
        projectId: null,
        status: { type: "idle" },
        turns: [],
      };
      sessions.set(thread.id, thread);
      channels.set(thread.id, params.config?.mcp_servers?.["t3-code"]);
      reply({
        thread,
        cwd,
        approvalPolicy: "on-request",
        approvalsReviewer: "user",
        model: "offline",
        modelProvider: "offline",
        sandbox: { type: "readOnly" },
      });
      break;
    }
    case "thread/read":
      reply({ thread: sessions.get(params.threadId) });
      break;
    case "thread/compact/start":
    case "turn/start": {
      const { threadId, input, additionalContext = {} } = params;
      const compact = method === "thread/compact/start";
      const text = compact
        ? "/compact"
        : input
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n");
      const turn = { id: randomUUID(), status: "inProgress", startedAt: now(), items: [] };
      const mcp = text.startsWith("纠偏样例")
        ? await probe(channels.get(threadId))
        : text === "派单样例"
          ? await probe(channels.get(threadId), JSON.parse(additionalContext.pica_data.value).preset.roles[0])
          : undefined;
      appendFileSync(
        join(dir, "turns.jsonl"),
        JSON.stringify({
          method,
          text,
          mcp,
          guidance: additionalContext.pica_guidance,
          data: additionalContext.pica_data,
        }) + "\n",
      );
      reply(compact ? {} : { turn });
      send({ method: "turn/started", params: { threadId, turn } });
      if (text === "扫描生成产品初版") break;
      const fail = text === "离线巡检";
      setTimeout(
        () =>
          send({
            method: "turn/completed",
            params: {
              threadId,
              turn: {
                ...turn,
                status: fail ? "failed" : "completed",
                completedAt: now(),
                ...(fail ? { error: { message: "离线验证失败终态" } } : {}),
              },
            },
          }),
        text.includes("独立离线复审") ? 550 : 80,
      );
      break;
    }
    case "turn/interrupt":
      reply({});
      send({
        method: "turn/completed",
        params: {
          threadId: params.threadId,
          turn: { id: params.turnId, status: "interrupted", items: [], completedAt: now() },
        },
      });
      break;
    case "thread/unsubscribe":
      reply({ status: "unsubscribed" });
      break;
    default:
      reply({ data: [], nextCursor: null });
  }
}
