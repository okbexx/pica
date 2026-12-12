import { createHash } from "node:crypto";
import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/mcpSession";
import { sseDataLines } from "@t3tools/shared/mcpResponsePayloads";
import * as Effect from "effect/Effect";
import { requestMcpTools } from "t3/mcp/AcpMcpStdioBridge.ts";
import { z } from "zod";

export class GatewayError extends Error {
  readonly status: number;
  constructor(status = 0) {
    super(
      status === 401 || status === 403
        ? "网关拒绝了凭据"
        : status === 429
          ? "网关限额已用尽"
          : "网关未返回有效结果",
    );
    this.status = status;
  }
}

export const credentialId = (value: string) => createHash("sha256").update(value).digest("hex");
export type Message = { role: "system" | "user" | "assistant"; content: unknown };
export type Request = {
  model: string;
  messages: Message[];
  mcp?: McpProviderSessionConfig | undefined;
  allowed?: readonly string[] | undefined;
  onText?: (text: string) => void;
};

function limits(headers: Headers) {
  const windows: ServerProviderUsageWindow[] = [];
  for (const id of ["requests", "tokens"]) {
    const limit = Number(headers.get(`x-ratelimit-limit-${id}`));
    const remaining = headers.get(`x-ratelimit-remaining-${id}`);
    if (
      limit > 0 &&
      Number.isFinite(limit) &&
      remaining !== null &&
      remaining.trim() &&
      Number(remaining) >= 0 &&
      Number(remaining) <= limit
    ) {
      windows.push({
        id,
        kind: "other",
        label: id === "requests" ? "请求" : "词元",
        usedPercent: (100 * (limit - Number(remaining))) / limit,
      });
    }
  }
  return windows.length ? { windows, checkedAt: new Date().toISOString() } : undefined;
}

async function send(url: string, secret: string, signal: AbortSignal, body?: unknown) {
  const response = await fetch(url, {
    redirect: "error",
    signal,
    headers: {
      authorization: `Bearer ${secret}`,
      accept: body ? "text/event-stream" : "application/json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    // 错误页可能回显整个请求（包括认证头）。只保留状态码。
    await response.body?.cancel();
    throw new GatewayError(response.status);
  }
  return response;
}
const inventory = z.object({ data: z.array(z.object({ id: z.string().trim().min(1).max(512) })) });
export async function discoverModels(base: string, secret: string, signal: AbortSignal) {
  const response = await send(
    `${base}/models`,
    secret,
    AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  );
  const { data } = inventory.parse(await response.json());
  const slugs = [...new Set(data.map(({ id }) => id))];
  if (!slugs.length || slugs.some((id) => id.includes(secret))) throw new GatewayError();
  return {
    models: slugs.map((slug) => ({ slug, name: slug, isCustom: true, capabilities: null })),
    usageLimits: limits(response.headers),
  };
}

const catalog = z.object({
  tools: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
      inputSchema: z.unknown(),
    }),
  ),
});
const chunk = z.object({
  choices: z.array(
    z.object({
      delta: z.object({
        content: z.string().nullish(),
        tool_calls: z
          .array(
            z.object({
              index: z.int().nonnegative(),
              id: z.string().optional(),
              function: z
                .object({ name: z.string().optional(), arguments: z.string().optional() })
                .optional(),
            }),
          )
          .nullish(),
      }),
      finish_reason: z.string().nullish(),
    }),
  ),
});
type Call = { id: string; type: "function"; function: { name: string; arguments: string } };

// 只向网关提供本回合需要的工具定义，线程凭据仅用于本机 MCP 调用。
export async function complete(base: string, secret: string, request: Request, signal: AbortSignal) {
  const { model, mcp, allowed, onText } = request;
  const messages: unknown[] = [...request.messages];
  const channel = mcp && {
    endpoint: mcp.endpoint,
    authorization: mcp.authorizationHeader,
    fetchImplementation: (url: string, options?: RequestInit) =>
      fetch(url, { ...options, signal, redirect: "error" }),
  };
  const definitions =
    channel && allowed?.length
      ? catalog
          .parse(await Effect.runPromise(requestMcpTools(channel), { signal }))
          .tools.filter((tool) => allowed.includes(tool.name))
      : [];
  const tools = definitions.map(({ name, description, inputSchema }) => ({
    type: "function",
    function: { name, description, parameters: inputSchema },
  }));
  let text = "";
  for (;;) {
    const response = await send(`${base}/chat/completions`, secret, signal, {
      model,
      messages,
      stream: true,
      ...(tools.length ? { tools } : {}),
    });
    const calls = new Map<number, Call>();
    let part = "",
      finished = false;
    for await (const raw of sseDataLines(response)) {
      if (raw.trim() === "[DONE]") {
        finished = true;
        break;
      }
      const choice = chunk.parse(JSON.parse(raw)).choices[0];
      if (!choice) continue;
      if (choice.finish_reason) finished = true;
      if (choice.delta.content) {
        part += choice.delta.content;
        if (part.includes(secret)) throw new GatewayError();
        onText?.(text + part);
      }
      for (const item of choice.delta.tool_calls ?? []) {
        const call: Call = calls.get(item.index) ?? {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        };
        if (item.id) call.id = item.id;
        call.function.name += item.function?.name ?? "";
        call.function.arguments += item.function?.arguments ?? "";
        calls.set(item.index, call);
      }
    }
    if (!finished) throw new GatewayError();
    text += part;
    if (!calls.size) {
      if (!text) throw new GatewayError();
      return { text, usageLimits: limits(response.headers) };
    }
    if (!channel) throw new GatewayError();
    messages.push({ role: "assistant", content: part || null, tool_calls: [...calls.values()] });
    for (const { id, function: fn } of calls.values()) {
      if (
        !id ||
        !definitions.some((definition) => definition.name === fn.name) ||
        fn.arguments.includes(secret)
      )
        throw new GatewayError();
      const args = z.record(z.string(), z.unknown()).parse(JSON.parse(fn.arguments));
      const result = await Effect.runPromise(requestMcpTools(channel, { name: fn.name, arguments: args }), {
        signal,
      });
      messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(result) });
    }
  }
}
