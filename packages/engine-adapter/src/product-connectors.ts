import { createHash } from "node:crypto";
import { responsePayloads } from "@t3tools/shared/mcpResponsePayloads";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { ServerSecretStore } from "t3/auth/ServerSecretStore.ts";
import { z } from "zod";
import type { ProductInput } from "./product-contract.ts";
import type { Connector } from "./product-settings.ts";

const listed = z.object({
  tools: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
      inputSchema: z.object({
        properties: z.record(z.string(), z.unknown()).optional(),
        required: z.array(z.string()).optional(),
      }),
    }),
  ),
  nextCursor: z.string().optional(),
});
const secretName = (projectId: string, server: Connector) =>
  "share-" +
  createHash("sha256")
    .update(JSON.stringify([projectId, server.id, server.endpoint]))
    .digest("hex");

export const setConnectorToken = Effect.fn(function* (
  servers: Connector[],
  input: ProductInput["setConnectorToken"],
) {
  const server = servers.find((s) => s.id === input.connectorId);
  if (!server) return yield* Effect.fail(new Error("未注册连接器"));
  const secrets = yield* ServerSecretStore;
  const key = secretName(input.projectId, server);
  if (input.token === null) yield* secrets.remove(key);
  else yield* secrets.set(key, Buffer.from(input.token));
  return { configured: input.token !== null };
});

// 只在用户打开连接器清单或确认分享时访问挂载端点。凭据绑定项目和完整端点，不跟随重定向。
async function withTools(server: Connector, token: string | undefined, share?: ProductInput["share"]) {
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  const signal = AbortSignal.timeout(15_000);
  let id = 0;
  async function send(method: string, params: unknown, notification = false) {
    const request = { jsonrpc: "2.0", method, params, ...(notification ? {} : { id: ++id }) };
    const response = await fetch(server.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      redirect: "error",
      signal,
    });
    const session = response.headers.get("mcp-session-id");
    if (session) headers.set("mcp-session-id", session);
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("连接器拒绝了请求");
    }
    const packets = responsePayloads(response, () => new Error("连接器未返回有效数据"));
    if (notification) {
      await response.body?.cancel();
      return;
    }
    const result = await Effect.runPromise(
      packets.pipe(
        Stream.filter((v) => typeof v === "object" && v !== null && "id" in v && v.id === request.id),
        Stream.runHead,
      ),
    );
    const envelope = z.object({ result: z.unknown() }).parse(Option.getOrUndefined(result));
    return envelope.result;
  }
  try {
    const init = await send("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "Pica", version: "1" },
    });
    headers.set(
      "mcp-protocol-version",
      z.object({ protocolVersion: z.string() }).parse(init).protocolVersion,
    );
    await send("notifications/initialized", {}, true);
    const tools: z.infer<typeof listed>["tools"] = [];
    let cursor: string | undefined;
    do {
      const page = listed.parse(await send("tools/list", cursor ? { cursor } : {}));
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    const installed = tools.map(({ name, description, inputSchema }) => {
      const props = inputSchema.properties ?? {};
      const compatible =
        Object.hasOwn(props, "markdown") &&
        (inputSchema.required ?? []).every((k) => k === "markdown" || k === "title");
      return {
        name,
        description: description ?? "",
        share: compatible && server.shareTools.includes(name),
        title: Object.hasOwn(props, "title"),
      };
    });
    if (!share) return { tools: installed, result: null };
    const target = installed.find((t) => t.name === share.tool && t.share);
    if (!target) throw new Error("未安装或未授权该分享工具");
    const result = await send("tools/call", {
      name: target.name,
      arguments: { markdown: share.markdown, ...(target.title ? { title: share.title } : {}) },
    });
    const output = z.object({ isError: z.boolean().optional(), content: z.array(z.unknown()) }).parse(result);
    if (output.isError) throw new Error("外部工具报告分享失败");
    const messages = output.content.flatMap((c) => {
      const part = z.object({ type: z.literal("text"), text: z.string() }).safeParse(c);
      return part.success ? [part.data.text] : [];
    });
    return { tools: installed, result: messages.join("\n") };
  } finally {
    if (headers.has("mcp-session-id")) {
      await fetch(server.endpoint, { method: "DELETE", headers, redirect: "error", signal })
        .then((r) => r.body?.cancel())
        .catch(() => {});
    }
  }
}

const call = Effect.fn(function* (projectId: string, server: Connector, share?: ProductInput["share"]) {
  const secrets = yield* ServerSecretStore;
  const saved = yield* secrets.get(secretName(projectId, server));
  const token = Option.isSome(saved) ? Buffer.from(saved.value).toString() : undefined;
  return yield* Effect.tryPromise({
    try: () => withTools(server, token, share),
    catch: () => new Error("请核对连接器、工具权限和返回结果"),
  });
});
export const discover = (servers: Connector[], projectId: string) =>
  Effect.forEach(
    servers.filter((s) => s.enabled),
    (server) =>
      call(projectId, server).pipe(
        Effect.map(({ tools }) => ({ id: server.id, name: server.name, tools, online: true })),
        Effect.catch(() => Effect.succeed({ id: server.id, name: server.name, tools: [], online: false })),
      ),
    { concurrency: 4 },
  );
export const share = Effect.fn(function* (servers: Connector[], input: ProductInput["share"]) {
  const server = servers.find(
    (s) => s.enabled && s.id === input.connectorId && s.shareTools.includes(input.tool),
  );
  if (!server) return yield* Effect.fail(new Error("未授权该分享工具"));
  const result = yield* call(input.projectId, server, input);
  return { text: result.result };
});
