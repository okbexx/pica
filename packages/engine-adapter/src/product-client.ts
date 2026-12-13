import type { ProductInput } from "./product-contract.ts";
import type { ProductOutput } from "./product-router.ts";

export type { ProductInput, ProductSkill, ProductAction } from "./product-contract.ts";
export type { ProductSnapshot } from "./product-workspace.ts";
export type { Preferences, Connector, DeliveryAction } from "./product-settings.ts";
export type { ProductOutput } from "./product-router.ts";

// 预载只转发业务方法。文件选择、凭据写入留在可信主进程。
export const productCommands = [
  "companionSettings",
  "companionConfigure",
  "companionStart",
  "companionCancel",
  "companionApprove",
  "companionRevoke",
  "providerAccounts",
  "providerInstall",
  "snapshot",
  "sceneAt",
  "edit",
  "search",
  "inspectSources",
  "delivery",
  "publish",
  "mergeLocal",
  "gitIdentity",
  "setGitIdentity",
  "gitAccounts",
  "loginGitAccount",
  "trace",
  "taskHistory",
  "preferences",
  "configure",
  "context",
  "launch",
  "entry",
  "capture",
  "image",
  "discover",
  "share",
] as const satisfies readonly (keyof ProductInput)[];
export type ProductHost = Pick<ProductClient, (typeof productCommands)[number]>;
export type ProductClient = {
  [K in keyof ProductInput]: (input: ProductInput[K]) => Promise<ProductOutput[K]>;
};

export function connectProduct({ port, token }: { port: number; token: string }): ProductClient {
  async function call<K extends keyof ProductInput>(
    method: K,
    input: ProductInput[K],
  ): Promise<ProductOutput[K]> {
    const response = await fetch(`http://127.0.0.1:${port}/product`, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ method, input }),
    });
    if (response.status === 401) throw new Error("宿主连接已失效");
    const result = (await response.json()) as { value: ProductOutput[K] } | { error: string };
    if ("error" in result) throw new Error(result.error);
    return result.value;
  }
  const commands = [
    ...productCommands,
    "importHistory",
    "setConnectorToken",
    "providerAuth",
    "setProviderSecret",
  ] as const;
  const methods = Object.fromEntries(
    commands.map((method) => [method, (input: ProductInput[typeof method]) => call(method, input)]),
  );
  return methods as ProductClient;
}
