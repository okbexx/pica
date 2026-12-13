import { z } from "zod";
import { ProviderAuthResponse, ProviderInstanceId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { actionId, configureSchema, key, model, text } from "./product-settings.ts";

export const sourcePath = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (path) =>
      !/[\\:\0\r\n]/u.test(path) &&
      !path.split("/").some((p) => ["", ".", "..", ".t3", ".git"].includes(p.toLowerCase())),
  );
export const scenario = z.strictObject({
  id: key,
  title: key,
  entry: text,
  sourcePath: sourcePath.optional(),
  symbol: key.optional(),
});
const section = z.strictObject({ title: key, body: z.string().max(120_000) });
const revision = z.int().positive();
const action = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("definition"), definition: z.string().max(120_000) }),
  z.strictObject({ type: z.literal("section.add"), id: key, ...section.shape }),
  z.strictObject({ type: z.literal("section.propose"), id: key, ...section.shape }),
  z.strictObject({ type: z.literal("section.confirm"), id: key, revision, edited: section.optional() }),
  z.strictObject({ type: z.literal("section.dismiss"), id: key, revision }),
  z.strictObject({ type: z.literal("section.remove"), id: key, revision }),
  z.strictObject({ type: z.literal("section.order"), ids: z.array(key) }),
  z.strictObject({ type: z.literal("scenario.put"), node: scenario }),
  z.strictObject({ type: z.literal("scenario.decide"), id: key, revision, accept: z.boolean() }),
  z.strictObject({ type: z.literal("scenario.remove"), id: key }),
  z.strictObject({ type: z.literal("scenario.link"), fromId: key, toId: key }),
  z.strictObject({ type: z.literal("scenario.unlink"), fromId: key, toId: key }),
  z.strictObject({ type: z.literal("source.verify"), id: key, digest: z.string().nullable() }),
  z.strictObject({ type: z.literal("signal.add"), id: key, text, threadId: key.optional() }),
  z.strictObject({
    type: z.literal("change.create"),
    id: key,
    title: key,
    description: text,
    signalId: key.optional(),
    scenarioId: key.optional(),
  }),
  z.strictObject({ type: z.literal("plan.bind"), threadId: key, changeId: key, version: revision }),
  z.strictObject({
    type: z.literal("plan.approve"),
    threadId: key.optional(),
    changeId: key,
    intent: text,
    constraints: z.array(text),
    outOfScope: z.array(text),
    expectedVersion: z.int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal("decision.add"),
    id: key,
    subject: text,
    verdict: text,
    outcome: z.enum(["accept", "reject"]).optional(),
    changeId: key.optional(),
  }),
  z.strictObject({
    type: z.literal("evidence.add"),
    id: key,
    scenarioId: key,
    changeId: key.optional(),
    summary: text,
    conditions: text.optional(),
    reference: key,
  }),
  z.strictObject({ type: z.literal("rule.suggest"), id: key, text, scope: key }),
  z.strictObject({ type: z.literal("rule.decide"), id: key, accept: z.boolean() }),
  z.strictObject({ type: z.literal("rule.enable"), id: key, enabled: z.boolean() }),
  z.strictObject({ type: z.literal("rule.revoke"), id: key }),
  z.strictObject({ type: z.literal("memory.put"), id: key, ...section.shape }),
  z.strictObject({ type: z.literal("entry.archive"), id: key, archived: z.boolean() }),
  z.strictObject({ type: z.literal("entry.forget"), id: key }),
  z.strictObject({ type: z.literal("index.rebuild") }),
]);
const project = { projectId: key };
const provider = { instanceId: key.refine(Schema.is(ProviderInstanceId)) };
const skill = z.enum(["pica-bootstrap-product", "pica-sync-drift", "pica-flow", "pica-seen"]);
const context = { ...project, threadId: key.optional(), changeId: key.optional(), skill: skill.optional() };
const delivery = { ...project, threadId: key.optional(), allowed: z.array(actionId).optional() };
const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const identity = key.regex(/^[^<>\u0000-\u001f\u007f]+$/u);
const push = z.strictObject({
  source: key,
  sourceCommit: oid,
  remote: key,
  target: key,
  targetCommit: oid.nullable(),
  proof: key,
});
const pullRequest = push.extend({
  provider: z.enum(["github", "gitlab"]),
  baseRemote: key,
  base: key,
  baseCommit: oid,
});
export const inputs = {
  companionSettings: z.strictObject({}),
  companionConfigure: z.strictObject({ relayUrl: z.string().trim().max(2048) }),
  companionStart: z.strictObject({ projectIds: z.array(key).min(1).refine(ids => new Set(ids).size === ids.length) }),
  companionCancel: z.strictObject({ id: key }),
  companionApprove: z.strictObject({ id: key, fingerprint: key }),
  companionRevoke: z.strictObject({ id: key }),
  providerAccounts: z.strictObject({}),
  providerInstall: z.discriminatedUnion("action", [
    z.strictObject({ ...provider, action: z.literal("read") }),
    z.strictObject({ ...provider, action: z.literal("start") }),
    z.strictObject({ ...provider, action: z.literal("cancel"), operationId: key }),
  ]),
  providerAuth: z.discriminatedUnion("action", [
    z.strictObject({ ...provider, action: z.literal("read") }),
    z.strictObject({ ...provider, action: z.literal("start"), methodId: key.optional() }),
    z.strictObject({ ...provider, action: z.literal("cancel"), flowId: key }),
    z.strictObject({ ...provider, action: z.literal("complete"), flowId: key, callbackUrl: text }),
    z.strictObject({
      ...provider,
      action: z.literal("respond"),
      flowId: key,
      interactionId: key,
      response: z.custom<ProviderAuthResponse>(Schema.is(ProviderAuthResponse)),
    }),
    z.strictObject({ ...provider, action: z.literal("logout") }),
  ]),
  setProviderSecret: z.strictObject({
    ...provider,
    baseUrl: z.string().max(2048).optional(),
    value: z
      .string()
      .min(1)
      .max(8192)
      .regex(/^[^\0\r\n]+$/u)
      .nullable(),
  }),
  snapshot: z.strictObject(project),
  sceneAt: z.strictObject({ ...project, sequence: revision }),
  edit: z.strictObject({ ...project, action }),
  search: z.strictObject({ ...project, term: z.string().max(2048) }),
  inspectSources: z.strictObject(project),
  delivery: z.strictObject(delivery),
  publish: z.discriminatedUnion("action", [
    z.strictObject({ ...delivery, action: z.literal("push"), expected: push }),
    z.strictObject({ ...delivery, action: z.literal("pull-request"), expected: pullRequest }),
  ]),
  mergeLocal: z.strictObject({
    ...delivery,
    expected: z.strictObject({ source: key, sourceCommit: oid, target: key, targetCommit: oid, proof: key }),
  }),
  gitIdentity: z.strictObject(project),
  setGitIdentity: z.strictObject({ ...project, name: identity, email: identity.regex(/^[^\s@]+@[^\s@]+$/u) }),
  gitAccounts: z.strictObject({}),
  loginGitAccount: z.strictObject({ ...project, threadId: key, provider: z.enum(["github", "gitlab"]) }),
  trace: z.strictObject({ ...project, threadId: key }),
  taskHistory: z.strictObject({
    ...project,
    id: key,
    before: revision.optional(),
    limit: revision.max(100).optional(),
  }),
  preferences: z.strictObject({ projectId: key.optional() }),
  configure: configureSchema,
  context: z.strictObject(context),
  launch: z.strictObject({
    ...project,
    skill,
    changeId: key.optional(),
    modelSelection: model.optional(),
    task: text.optional(),
  }),
  entry: z.strictObject({ ...project, id: key }),
  importHistory: z.strictObject({
    ...project,
    path: text,
    source: z.enum(["codex", "claude", "t3"]),
    sourceProjectId: key.optional(),
  }),
  capture: z.strictObject({
    ...project,
    scenarioId: key,
    changeId: key,
    phase: z.enum(["before", "after"]),
    state: key,
    summary: text,
    capture: z.strictObject({
      threadId: key,
      tabId: key,
      dataUrl: z.string().max(24 * 1024 * 1024),
      capturedAt: z.iso.datetime({ offset: true }),
      url: z.url(),
      theme: z.enum(["light", "dark"]),
      width: z.int().positive(),
      height: z.int().positive(),
      pixelRatio: z.number().positive(),
      scrollX: z.number(),
      scrollY: z.number(),
    }),
  }),
  image: z.strictObject({ ...project, id: key }),
  discover: z.strictObject(project),
  share: z.strictObject({ ...project, connectorId: key, tool: key, title: key, markdown: text }),
  setConnectorToken: z.strictObject({
    ...project,
    connectorId: key,
    token: z
      .string()
      .min(1)
      .max(8192)
      .regex(/^[^\r\n]+$/)
      .nullable(),
  }),
};
export type ProductInput = { [K in keyof typeof inputs]: z.infer<(typeof inputs)[K]> };
export type ProductAction = ProductInput["edit"]["action"];
export type ProductSkill = z.infer<typeof skill>;
