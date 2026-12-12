import { type ClientGuardedRpcTag, ORCHESTRATION_V2_WS_METHODS, WS_METHODS } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type { WsRpcProtocolClient } from "./protocol.ts";
import type { RpcSession } from "./session.ts";

export class LocalSession extends Context.Service<LocalSession, RpcSession>()("pica/LocalSession") {}
export const getInitialServerConfig = () => Effect.flatMap(LocalSession, session => session.initialConfig);

export type EnvironmentRpcTag = keyof WsRpcProtocolClient & string;
type RpcMethod<TTag extends EnvironmentRpcTag> = WsRpcProtocolClient[TTag];

// 本机操作只用这些单次请求，订阅和管理命令由宿主显式连接。
export type EnvironmentUnaryRpcTag =
  | typeof ORCHESTRATION_V2_WS_METHODS.dispatchCommand
  | typeof ORCHESTRATION_V2_WS_METHODS.getThreadProjection
  | typeof ORCHESTRATION_V2_WS_METHODS.launchThread
  | typeof WS_METHODS.assetsPersistChatAttachments
  | typeof WS_METHODS.projectsMutate;

export type EnvironmentRpcInput<TTag extends EnvironmentRpcTag> = Parameters<RpcMethod<TTag>>[0];

export type EnvironmentRpcSuccess<TTag extends EnvironmentUnaryRpcTag> =
  RpcMethod<TTag> extends (input: any, options?: any) => Effect.Effect<infer A, any, any>
    ? A
    : never;

export type EnvironmentRpcFailure<TTag extends EnvironmentUnaryRpcTag> =
  RpcMethod<TTag> extends (input: any, options?: any) => Effect.Effect<any, infer E, any>
    ? E
    : never;

export const request = <TTag extends Exclude<EnvironmentUnaryRpcTag, ClientGuardedRpcTag>>(
  tag: TTag,
  input: EnvironmentRpcInput<TTag>,
) => Effect.flatMap(LocalSession, (session) => {
  const method = session.client[tag] as (
    input: EnvironmentRpcInput<TTag>,
  ) => Effect.Effect<EnvironmentRpcSuccess<TTag>, EnvironmentRpcFailure<TTag>>;
  return method(input);
});
