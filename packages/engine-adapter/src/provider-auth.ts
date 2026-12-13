import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import {
  gatewayBase,
  ProviderAuthRespondInput,
  ProviderInstanceId,
  ProviderSetupError,
  type ProviderInstanceConfig,
} from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as AuthFlow from "@t3tools/provider-core/server/providerAuthFlow";
import { PtyAdapter } from "@t3tools/shared/PtyAdapter";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { type BUILT_IN_DRIVERS } from "t3/provider/builtInDrivers.ts";
import { makeClaudeEnvironment } from "t3/provider/Drivers/ClaudeHome.ts";
import { resolveCodexHomeLayout } from "t3/provider/Drivers/CodexHomeLayout.ts";
import { AntigravityInstallation } from "t3/provider/AntigravityInstallation.ts";
import { CodexInstallation } from "t3/provider/CodexInstallation.ts";
import { ProviderAuthService } from "t3/provider/ProviderAuthService.ts";
import { ProviderInstanceRegistry } from "t3/provider/ProviderInstanceRegistry.ts";
import { deriveProviderInstanceConfigMap } from "t3/provider/ProviderInstanceRegistryHydration.ts";
import { ProviderRegistry } from "t3/provider/ProviderRegistry.ts";
import { ServerSettingsService } from "t3/serverSettings.ts";
import { UsageLimitSources } from "t3/usage/UsageLimitSources.ts";
import type { ProductInput } from "./product-contract.ts";
import { gatewayCredentials, gatewayKind } from "./gateway.ts";

const commands = new Map([
  ["codex", ["login"]],
  ["claudeAgent", ["auth", "login"]],
  ["opencode", ["auth", "login"]],
  ["grok", ["login"]],
  ["muse", ["login"]],
  ["pi", []],
]);

// 仅为没有原生认证控制器的本地驱动补上官方 CLI。交互走现有登录流，不写工作终端历史。
export function withCli(driver: (typeof BUILT_IN_DRIVERS)[number]): (typeof BUILT_IN_DRIVERS)[number] {
  const args = commands.get(driver.driverKind);
  if (!args) return driver;
  return {
    ...driver,
    create: (input) =>
      Effect.gen(function* () {
        const instance = yield* driver.create(input);
        const { config, instanceId } = input;
        if (!instance.enabled || instance.auth || config.serverUrl) return instance;
        const pty = yield* Effect.serviceOption(PtyAdapter);
        if (Option.isNone(pty)) return instance;
        let env = yield* mergeProviderInstanceEnvironment(input.environment);
        if (instance.driverKind === "codex") {
          const layout = yield* resolveCodexHomeLayout(config);
          if (layout.effectiveHomePath) env = { ...env, CODEX_HOME: layout.effectiveHomePath };
        }
        if (instance.driverKind === "claudeAgent") env = yield* makeClaudeEnvironment(config, env);
        const binary = expandHomePath(config.binaryPath, homedir());
        const command = yield* resolveSpawnCommand(binary, args, { env });
        const name = [binary, ...args].join(" ") + (instance.driverKind === "pi" ? " → /login" : "");
        const auth = yield* AuthFlow.make({
          instanceId,
          credentialBinding: {
            owner: "provider",
            key:
              instance.driverKind === "codex" && env.CODEX_HOME
                ? `codex:home:${env.CODEX_HOME}`
                : instance.continuationIdentity.continuationKey,
          },
          methods: Effect.succeed([{ id: "cli", type: "terminal", name, description: null }]),
          authenticate: (_, context) =>
            Effect.gen(function* () {
              yield* AuthFlow.runTerminal(
                pty,
                instanceId,
                {
                  shell: command.command,
                  args: [...command.args],
                  cwd: homedir(),
                  cols: 80,
                  rows: 24,
                  env,
                },
                context,
              ).pipe(Effect.scoped);
              yield* context.verifying;
              yield* instance.invalidateCaches ?? Effect.void;
              const snapshot = yield* instance.snapshot.refresh;
              if (snapshot.auth.status !== "authenticated")
                return yield* new ProviderSetupError({
                  instanceId,
                  operation: "verify",
                  detail: "官方工具尚未确认登录，请刷新账号状态。",
                });
            }),
          logout: Effect.fail(
            new ProviderSetupError({ instanceId, operation: "logout", detail: "请在官方工具中退出登录。" }),
          ),
        });
        return { ...instance, auth };
      }),
  };
}

const environmentKeys = new Map([
  ["claudeAgent", "ANTHROPIC_API_KEY"],
  ["grok", "XAI_API_KEY"],
  ["cursor", "CURSOR_API_KEY"],
]);
function credentialField(instance: ProviderInstanceConfig) {
  const config = instance.config as Record<string, unknown> | undefined;
  if (instance.driver === gatewayKind) return "gateway";
  if (
    instance.driver === "antigravity" &&
    ["gemini-api-key", "agent-platform"].includes(String(config?.authMethod))
  )
    return "apiKey";
  if (instance.driver === "opencode" && config?.serverUrl) return "serverPassword";
  return environmentKeys.get(instance.driver) ?? null;
}

export const providerAccounts = Effect.fn(function* () {
  const registry = yield* ProviderInstanceRegistry;
  const config = deriveProviderInstanceConfigMap(yield* (yield* ServerSettingsService).getSettings);
  const providers = yield* (yield* ProviderRegistry).getProviders;
  const instances = yield* Effect.forEach(providers, (snapshot) =>
    Effect.gen(function* () {
      const {
        instanceId,
        driver,
        displayName,
        auth,
        status,
        installed,
        enabled,
        models,
        usageLimits,
        checkedAt,
      } = snapshot;
      const instance = yield* registry.getInstance(instanceId);
      const entry = config[instanceId];
      const field = entry ? credentialField(entry) : null;
      const fields = entry?.config as Record<string, unknown> | undefined;
      const baseUrl = driver === gatewayKind ? gatewayBase(fields?.baseUrl) : null;
      const hasSecret =
        field === "gateway" && baseUrl
          ? Option.isSome(yield* (yield* gatewayCredentials(instanceId, baseUrl)).get)
          : !!field &&
            (!!fields?.[field] ||
              !!entry?.environment?.some((item) => item.name === field && item.sensitive && item.value));
      const methods =
        instance?.auth && enabled
          ? ((yield* instance.auth
              .subscribe("status")
              .pipe(Stream.runHead, Effect.map(Option.getOrUndefined)))?.methods ?? [])
          : [];
      return {
        instanceId,
        driver,
        displayName,
        installed,
        enabled,
        status,
        checkedAt,
        models,
        baseUrl,
        auth: auth.status,
        account: auth.email ?? auth.label ?? null,
        canLogin:
          !!instance?.auth &&
          enabled &&
          installed &&
          field !== "apiKey" &&
          snapshot.setup?.canAuthenticate !== false &&
          (methods.length > 0 || driver === "antigravity"),
        methods: methods.map(({ id, type, name }) => ({ id, type, name })),
        canLogout:
          !!instance?.auth &&
          auth.status === "authenticated" &&
          (auth.canLogout === true ||
            (driver === "antigravity" && field !== "apiKey") ||
            (driver === "codex" && fields?.setupMode === "managed")),
        canSetSecret: !!field && (field !== "gateway" || !!baseUrl),
        hasSecret,
        usable:
          !!instance &&
          enabled &&
          installed &&
          status === "ready" &&
          auth.status === "authenticated" &&
          models.length > 0,
        usageLimits: usageLimits
          ? {
              checkedAt: usageLimits.checkedAt,
              windows: usageLimits.windows,
              externalUsage: usageLimits.externalUsage,
              unavailable: usageLimits.unavailable?.reason,
            }
          : null,
      };
    }),
  );
  return { instances, sources: yield* (yield* UsageLimitSources).current };
});

// 安装由上游驱动校验包与签名。工作台只收到进度，不接收本机路径，也不能指定下载来源。
export const providerInstall = Effect.fn(function* (input: ProductInput["providerInstall"]) {
  const entry = yield* (yield* ProviderInstanceRegistry).getInstance(ProviderInstanceId.make(input.instanceId));
  if (!entry?.enabled || !(yield* entry.snapshot.getSnapshot).setup?.canInstall)
    return yield* Effect.fail(new Error("当前实例不支持安装"));
  const installer = entry.driverKind === "antigravity" ? yield* AntigravityInstallation
    : entry.driverKind === "codex" ? yield* CodexInstallation : null;
  if (!installer) return yield* Effect.fail(new Error("当前驱动不支持安装"));
  const state = yield* (input.action === "start" ? installer.start
    : input.action === "cancel" ? installer.cancel(input.operationId) : installer.state);
  const { phase, message, operationId, downloadedBytes, totalBytes } = state;
  return { phase, message, operationId, downloadedBytes, totalBytes };
});

// 登录 URL、终端和口令交互仅返回给已认证的宿主。宿主令牌不作为控制器的会话标识。
export function makeProviderAuth() {
  const owner = randomUUID();
  return Effect.fn(function* (input: ProductInput["providerAuth"]) {
    const instanceId = ProviderInstanceId.make(input.instanceId);
    const service = yield* ProviderAuthService;
    const entry = yield* (yield* ProviderInstanceRegistry).getInstance(instanceId);
    if (!entry?.enabled || !entry.auth) return yield* Effect.fail(new Error("此实例不支持交互登录"));
    const state = { instanceId };
    switch (input.action) {
      case "read":
        return yield* service.subscribe(state, owner).pipe(Stream.runHead, Effect.map(Option.getOrThrow));
      case "start": {
        const snapshot = yield* entry.snapshot.getSnapshot;
        if (!snapshot.installed || snapshot.setup?.canAuthenticate === false)
          return yield* Effect.fail(new Error("请先检查实例安装和登录方式"));
        return yield* service.start(
          { ...state, ...(input.methodId ? { methodId: input.methodId } : {}) },
          owner,
        );
      }
      case "respond":
        return yield* service.respond(Schema.decodeUnknownSync(ProviderAuthRespondInput)(input), owner);
      case "complete":
        return yield* service.complete(
          { ...state, flowId: input.flowId, callbackUrl: input.callbackUrl },
          owner,
        );
      case "cancel":
        return yield* service.cancel({ ...state, flowId: input.flowId }, owner);
      case "logout":
        return yield* service.logout(state);
    }
  });
}

export const setProviderSecret = Effect.fn(function* (input: ProductInput["setProviderSecret"]) {
  const settings = yield* ServerSettingsService;
  const instanceId = ProviderInstanceId.make(input.instanceId);
  const current = yield* settings.getSettings;
  const entry = current.providerInstances[instanceId] ?? deriveProviderInstanceConfigMap(current)[instanceId];
  const field = entry && credentialField(entry);
  if (!entry || !field) return yield* Effect.fail(new Error("此实例使用官方工具登录"));
  const config = entry.config as Record<string, unknown> | undefined;
  const { value } = input;
  if (input.baseUrl !== undefined && field !== "gateway")
    return yield* Effect.fail(new Error("模型服务已变化，请重新确认"));
  if (field === "gateway") {
    const base = gatewayBase(config?.baseUrl);
    if (!base || base !== gatewayBase(input.baseUrl))
      return yield* Effect.fail(new Error("网关地址已变化，请重新确认"));
    const credentials = yield* gatewayCredentials(instanceId, base);
    yield* value === null ? credentials.remove : credentials.set(Buffer.from(value));
    yield* (yield* ProviderRegistry).refreshInstance(instanceId);
  } else {
    const environment = (entry.environment ?? []).filter((item) => item.name !== field);
    if (value !== null) environment.push({ name: field, value, sensitive: true });
    const instance = environmentKeys.has(entry.driver)
      ? { ...entry, environment }
      : { ...entry, config: { ...config, [field]: value ?? "" } };
    yield* settings.updateProviderInstance({ operation: "upsert", instanceId, instance });
  }
  return { instanceId, hasSecret: value !== null };
});
