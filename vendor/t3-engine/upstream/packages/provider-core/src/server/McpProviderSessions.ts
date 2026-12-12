/**
 * The T3 MCP credential each thread's provider session should expose to its
 * agent. The session manager writes it before a session starts; adapters read
 * it when they build provider launch options.
 *
 * @module provider-core/server/McpProviderSessions
 */
import type { ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";

import type { McpProviderSessionConfig } from "./mcpSession.ts";
import type { ProviderProjectContext } from "./ProviderAdapter.ts";

export class McpProviderSessions extends Context.Service<
  McpProviderSessions,
  {
    readonly set: (config: McpProviderSessionConfig) => Effect.Effect<void>;
    readonly read: (threadId: ThreadId) => Effect.Effect<McpProviderSessionConfig | undefined>;
    readonly clear: (threadId: ThreadId) => Effect.Effect<void>;
    readonly stagePiContext: (sessionId: string, context?: ProviderProjectContext) => void;
    readonly takePiContext: (sessionId: string) => ProviderProjectContext | undefined;
  }
>()("@t3tools/provider-core/server/McpProviderSessions") {}

const make = Effect.gen(function* () {
  const sessions = yield* Ref.make(new Map<ThreadId, McpProviderSessionConfig>());
  // Pi 扩展运行在另一进程。仅为其本次已授权会话保留一份内存上下文，领取即删除。
  const pending = new Map<string, ProviderProjectContext>();
  return McpProviderSessions.of({
    stagePiContext: (id, context) => {
      if (context) pending.set(id, context);
      else pending.delete(id);
    },
    takePiContext: (id) => {
      const context = pending.get(id);
      pending.delete(id);
      return context;
    },
    set: (config) =>
      Ref.update(sessions, (current) => new Map(current).set(config.threadId, config)),
    read: (threadId) => Ref.get(sessions).pipe(Effect.map((current) => current.get(threadId))),
    clear: (threadId) =>
      Ref.update(sessions, (current) => {
        const session = current.get(threadId);
        if (session) pending.delete(session.providerSessionId);
        const next = new Map(current);
        next.delete(threadId);
        return next;
      }),
  });
});

export const layer = Layer.effect(McpProviderSessions, make);
