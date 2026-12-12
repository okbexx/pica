import {
  gatewayBase,
  ProviderDriverKind,
  TextGenerationError,
  type ServerProvider,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
} from "@t3tools/provider-core/server/driver";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import { ProviderHost } from "@t3tools/provider-core/server/ProviderHost";
import { McpProviderSessions } from "@t3tools/provider-core/server/McpProviderSessions";
import { buildServerProvider } from "@t3tools/provider-core/server/snapshotProbe";
import {
  decodeJsonReply,
  fromRunner,
  withoutInvestigation,
} from "@t3tools/provider-core/server/textGenerationOperations";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as CredentialStore from "t3/provider/ProviderCredentialStore.ts";
import type { BuiltInDriversEnv } from "t3/provider/builtInDrivers.ts";
import type { ProjectionStoreV2Shape } from "t3/orchestration-v2/ProjectionStore.ts";
import { complete, credentialId, discoverModels, GatewayError, type Request } from "./gateway-protocol.ts";
import { gatewayAdapter } from "./gateway-session.ts";

export const gatewayKind = ProviderDriverKind.make("openai-compatible");
// 修改地址或改用其他实例时不得把旧密钥带到新网关。
export const gatewayCredentials = (id: ProviderInstanceId, base: string) =>
  CredentialStore.make(gatewayKind, `${id}\0${base}`);
const schema = Schema.Struct({ baseUrl: Schema.String });
const asGatewayError = (error: unknown) => (error instanceof GatewayError ? error : new GatewayError());

export function gatewayDriver(
  projections: ProjectionStoreV2Shape,
): ProviderDriver<typeof schema.Type, BuiltInDriversEnv> {
  return {
    driverKind: gatewayKind,
    metadata: { displayName: "OpenAI-compatible", hasDefaultInstance: false },
    configSchema: schema,
    defaultConfig: () => ({ baseUrl: "" }),
    create: ({ instanceId, enabled, displayName, accentColor, config }) =>
      Effect.gen(function* () {
        const driver = gatewayKind;
        const base = gatewayBase(config.baseUrl);
        if (!base)
          return yield* new ProviderDriverError({
            driver,
            instanceId,
            detail: "网关地址必须使用 HTTPS 或本机回环 HTTP",
          });
        const host = yield* ProviderHost;
        const sessions = yield* McpProviderSessions;
        const credentials = yield* gatewayCredentials(instanceId, base);
        const secret = credentials.get.pipe(
          Effect.map((value) => (Option.isSome(value) ? Buffer.from(value.value).toString() : "")),
          Effect.mapError(asGatewayError),
        );
        let denied: string | undefined;
        const status = (
          auth: ServerProvider["auth"]["status"],
          message?: string,
          inventory?: Awaited<ReturnType<typeof discoverModels>>,
        ): ServerProvider => ({
          driver,
          instanceId,
          ...(accentColor ? { accentColor } : {}),
          ...buildServerProvider({
            presentation: {
              displayName: displayName ?? "OpenAI-compatible",
              supportsConversationRollback: false,
            },
            enabled,
            checkedAt: new Date().toISOString(),
            models: inventory?.models ?? [],
            probe: {
              installed: true,
              status: inventory ? "ready" : message ? "error" : "warning",
              version: null,
              auth: { status: auth, type: "api-key" },
              ...(message ? { message } : {}),
              ...(inventory?.usageLimits ? { usageLimits: inventory.usageLimits } : {}),
            },
          }),
        });
        const checkProvider = Effect.gen(function* () {
          if (!enabled) return status("unknown");
          const value = yield* secret;
          if (!value) return status("unauthenticated", "请添加网关密钥");
          if (credentialId(value) === denied) return status("unauthenticated", "网关拒绝了凭据");
          const inventory = yield* Effect.tryPromise({
            try: (signal) => discoverModels(base, value, signal),
            catch: asGatewayError,
          });
          return status("authenticated", undefined, inventory);
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              status([401, 403].includes(error.status) ? "unauthenticated" : "unknown", error.message),
            ),
          ),
        );
        const snapshot = yield* makeManagedServerProvider({
          resolveMaintenance: () => Effect.succeed({ provider: driver, packageName: null, update: null }),
          getSettings: Effect.succeed(config),
          streamSettings: Stream.empty,
          haveSettingsChanged: () => false,
          initialSnapshot: () => Effect.succeed(status("unknown")),
          checkProvider,
        }).pipe(
          Effect.mapError(() => new ProviderDriverError({ driver, instanceId, detail: "无法读取网关设置" })),
        );
        const send = Effect.fn(function* (request: Request, signal?: AbortSignal) {
          const value = yield* secret;
          if (!enabled || !value) return yield* Effect.fail(new GatewayError(401));
          const result = yield* Effect.tryPromise({
            try: (scope) => complete(base, value, request, signal ? AbortSignal.any([scope, signal]) : scope),
            catch: asGatewayError,
          }).pipe(
            Effect.tapError((error) => {
              if (![401, 403].includes(error.status)) return Effect.void;
              denied = credentialId(value);
              return snapshot.refresh;
            }),
          );
          if (result.usageLimits) yield* snapshot.applyUsageLimits(result.usageLimits);
          return result.text;
        });
        return {
          instanceId,
          enabled,
          driverKind: driver,
          displayName,
          accentColor,
          snapshot,
          continuationIdentity: defaultProviderContinuationIdentity({ driverKind: driver, instanceId }),
          orchestrationAdapter: gatewayAdapter(driver, instanceId, host, projections, sessions, send),
          textGeneration: fromRunner(
            "PicaGateway",
            withoutInvestigation(driver, (request) =>
              send({
                model: request.modelSelection.model,
                messages: [{ role: "user", content: request.prompt }],
              }).pipe(
                Effect.mapError(
                  (error) => new TextGenerationError({ operation: request.operation, detail: error.message }),
                ),
                Effect.flatMap((text) => decodeJsonReply(request, driver, text)),
              ),
            ),
          ),
        };
      }),
  };
}
