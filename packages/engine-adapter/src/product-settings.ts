import type { ProductStore } from "@pica/product-store";
import { ClientSettingsPatch, DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { z } from "zod";

export const key = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\0\r\n]+$/u);
export const text = z
  .string()
  .min(1)
  .max(120_000)
  .refine((s) => s.trim().length > 0);
export const model = z.strictObject({
  instanceId: key,
  model: key,
  options: z.array(z.strictObject({ id: key, value: z.union([key, z.boolean()]) })).optional(),
});
export const actionId = z.enum(["save", "commit", "push", "pull-request", "merge"]);
export type DeliveryAction = z.infer<typeof actionId>;
const role = z.strictObject({
  id: key,
  name: key,
  task: text,
  role: z.enum(["research", "implementation", "review", "test", "design", "general"]),
  modelSelection: model.optional(),
});
const preset = z.strictObject({ id: key, name: key, roles: z.array(role).refine(uniqueIds) });
function uniqueIds(items: { id: string }[]) {
  return new Set(items.map((item) => item.id)).size === items.length;
}
const connector = z.strictObject({
  id: key,
  name: key,
  enabled: z.boolean(),
  shareTools: z.array(key),
  endpoint: z.url().refine((s) => {
    const url = URL.parse(s);
    return (
      !!url &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)))
    );
  }),
});
export type Connector = z.infer<typeof connector>;

const workflow = z
  .strictObject({
    active: key,
    presets: z.array(preset).min(1).refine(uniqueIds),
  })
  .refine((v) => v.presets.some((p) => p.id === v.active));
const builtins: z.infer<typeof workflow> = {
  active: "flow",
  presets: [
    { id: "direct", name: "极简直连", roles: [] },
    {
      id: "flow",
      name: "Pica Flow",
      roles: [
        { id: "plan", name: "规划", role: "research", task: "明确用户目标、边界和验收方法" },
        { id: "build", name: "开发", role: "implementation", task: "根据已确认范围实施并交付变更" },
        {
          id: "review",
          name: "独立复审",
          role: "review",
          task: "独立检查实际改动，指出回归和不符合意图之处",
        },
        { id: "verify", name: "验证", role: "test", task: "执行项目配置的检查并报告真实证据" },
      ],
    },
  ],
};

// 这些字段是上游仅定义在客户端的偏好，沿用原有类型、取值范围和默认值。
function clientField<K extends keyof typeof ClientSettingsPatch.fields>(name: K) {
  const schema = ClientSettingsPatch.fields[name];
  return z.custom<NonNullable<(typeof ClientSettingsPatch.Type)[K]>>(Schema.is(schema));
}
const properties = {
  locale: z.enum(["zh-CN", "en"]),
  theme: z.enum(["system", "light", "dark"]),
  quietHours: z
    .strictObject({ start: z.iso.time({ precision: -1 }), end: z.iso.time({ precision: -1 }) })
    .nullable(),
  voice: z.strictObject({
    device: z.string(),
    language: key,
    cleanFiller: z.boolean(),
    hotwords: z.array(key),
  }),
  confirmRiskyActions: z.boolean(),
  shortcuts: z.strictObject({ rewind: key, product: key, lens: key }),
  toolDensity: z.enum(["compact", "expanded"]),
  workflow,
  seenThreshold: z.int().min(2),
  suggestRules: z.boolean(),
  checks: z.array(key),
  sectionTemplate: z.array(key),
  canvas: z.enum(["auto", "pages", "commands"]),
  deliveryActions: z
    .array(actionId)
    .refine((list) => list.includes("save") && new Set(list).size === list.length),
  preferredDelivery: actionId.nullable(),
  mergeTarget: key.nullable(),
  connectors: z.array(connector).refine(uniqueIds),
  memoryEnabled: z.boolean(),
  sendShortcut: clientField("sendShortcut"),
  followUpBehavior: clientField("followUpBehavior"),
  notificationMode: clientField("notificationMode"),
  inAppNotificationsEnabled: clientField("inAppNotificationsEnabled"),
  appearanceContrast: clientField("appearanceContrast"),
  panelAnimationDurationMs: clientField("panelAnimationDurationMs"),
  fontSizeInterface: clientField("fontSizeInterface"),
  fontSizePrompt: clientField("fontSizePrompt"),
  fontSizeCode: clientField("fontSizeCode"),
  fontSizeTerminal: clientField("fontSizeTerminal"),
  fontFamilyCode: clientField("fontFamilyCode"),
  fontFamilyComposer: clientField("fontFamilyComposer"),
  fontFamilySans: clientField("fontFamilySans"),
  fontFamilyTerminal: clientField("fontFamilyTerminal"),
  diffLayout: clientField("diffLayout"),
  diffColorScheme: clientField("diffColorScheme"),
  browserDefaultViewport: clientField("browserDefaultViewport"),
  browserDefaultZoomFactor: clientField("browserDefaultZoomFactor"),
  browserProfiles: clientField("browserProfiles"),
  browserDefaultProfileId: clientField("browserDefaultProfileId"),
  browserRecordingFrameRate: clientField("browserRecordingFrameRate"),
  browserRecordingShowMousePresses: clientField("browserRecordingShowMousePresses"),
  browserRecordingShowKeyPresses: clientField("browserRecordingShowKeyPresses"),
};
const preferenceSchema = z.strictObject(properties);
export type Preferences = z.infer<typeof preferenceSchema>;
export const configureSchema = z.strictObject({
  projectId: key.optional(),
  patch: preferenceSchema.partial().optional(),
  reset: z.array(preferenceSchema.keyof()).optional(),
});
const defaults = preferenceSchema.parse({
  ...Object.fromEntries(
    Object.keys(properties)
      .filter((k) => Object.hasOwn(DEFAULT_CLIENT_SETTINGS, k))
      .map((k) => [k, DEFAULT_CLIENT_SETTINGS[k as keyof typeof DEFAULT_CLIENT_SETTINGS]]),
  ),
  locale: "zh-CN",
  theme: "system",
  quietHours: null,
  voice: { device: "", language: "auto", cleanFiller: false, hotwords: [] },
  confirmRiskyActions: true,
  shortcuts: { rewind: "Space", product: "Mod+Shift+P", lens: "Mod+Shift+L" },
  toolDensity: "compact",
  workflow: builtins,
  seenThreshold: 2,
  suggestRules: true,
  checks: [],
  sectionTemplate: [],
  canvas: "auto",
  deliveryActions: ["pull-request", "merge", "push", "commit", "save"],
  preferredDelivery: null,
  mergeTarget: null,
  connectors: [],
  memoryEnabled: true,
});
export function preferences(store: ProductStore, projectId?: string) {
  const global = store.preferences().read();
  const project = projectId ? store.preferences(projectId).read() : {};
  const values = { ...defaults, ...global, ...project };
  const sources = Object.fromEntries(
    Object.keys(values).map((k) => [
      k,
      Object.hasOwn(project, k) ? "project" : Object.hasOwn(global, k) ? "global" : "default",
    ]),
  ) as Record<keyof Preferences, "project" | "global" | "default">;
  return { values, sources };
}
