import type { OutboxStatus, Permission } from "@pica/companion-protocol";
import { z } from "zod";

export type { Permission };
const id = z.string().min(1).max(256);
const scope = { projectId: id, threadId: id };
const version = z.string().regex(/^[\w-]{43}$/);
export const syncRequest = z.strictObject({
  focus: z.strictObject({ ...scope, cached: id.nullable() }).nullable(),
});
export type SyncRequest = z.infer<typeof syncRequest>;

// 敏感输入留在桌面的专用凭据通道，不能作为意见或模型指令排队。
export function sensitive(value: string) {
  return /(?:-----BEGIN [\w ]*PRIVATE KEY|(?:bearer|basic)\s+\S+|(?:password|passwd|secret|authorization|token|api[_ -]?key|cookie|密码|口令|密钥|令牌|验证码)["']?\s*[:=：]|\b(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AKIA|ASIA|AIza)[\w-]{8,}|[A-Za-z0-9_+/=-]{36,}|\b(?:https?|ssh):\/\/[^/\s]*@|<environment_context>|<permissions instructions>)/iu.test(value);
}
const note = z.string().trim().max(8000).refine(value => !sensitive(value));
const text = note.refine(value => value.length > 0);
const task = text.refine(value => !value.startsWith("/"));
const review = { ...scope, version, evidenceId: id };
export const intent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("dispatch"), projectId: id, version, text: task }),
  z.strictObject({ kind: z.literal("reply"), ...scope, version, text: task }),
  z.strictObject({ kind: z.literal("comment"), ...review, text }),
  z.strictObject({ kind: z.literal("reject"), ...review, text }),
  z.strictObject({ kind: z.literal("accept"), ...review, text: note }),
  z.strictObject({ kind: z.literal("deliver"), ...scope, version, proposal: version, challenge: id }),
]);
export type Intent = z.infer<typeof intent>;
export const required = {
  dispatch: "dispatch", reply: "dispatch", comment: "review", reject: "review", accept: "review", deliver: "deliver",
} as const satisfies Record<Intent["kind"], Exclude<Permission, "read">>;

export const receipt = z.strictObject({ reason: z.string().nullable(), threadId: id.nullable() });
export const heartbeat = z.strictObject({ challenge: id });
export const revocation = z.strictObject({ revoked: z.literal(true) });
const thread = z.strictObject({
  id, title: z.string(), status: id, updatedAt: z.string(), preview: z.string(), hasReview: z.boolean(),
});
const project = z.strictObject({ id, title: z.string(), canDispatch: z.boolean(), version, threads: z.array(thread) });
const message = z.strictObject({ id, role: z.enum(["user", "assistant"]), text: z.string(), createdAt: z.string() });
const suggestion = z.strictObject({
  action: z.enum(["merge", "push", "pull-request"]), proposal: version, source: id, sourceCommit: id,
  target: z.string(), targetCommit: id.nullable(), consequence: z.string(),
});
const object = z.strictObject({ id, key: id, iv: id });
const image = object.nullable();
export const largeSnapshot = z.strictObject({ sequence: z.int().positive(), index: object });
const evidence = z.strictObject({
  id, title: z.string(), summary: z.string(), canReview: z.boolean(), before: image, after: image,
});
const detail = z.strictObject({
  ...scope, version, title: z.string(), status: id, canReply: z.boolean(), messages: z.array(message),
  review: evidence.nullable(), delivery: suggestion.nullable(),
});
export const snapshot = z.strictObject({
  sequence: z.int().positive(), challenge: id, projects: z.array(project), detail: detail.nullable(), error: z.string().nullable(),
});
export type Snapshot = z.infer<typeof snapshot>;
export type Thread = z.infer<typeof thread>;
export type Project = z.infer<typeof project>;
export type Delivery = z.infer<typeof suggestion>;
export type Review = Omit<z.infer<typeof evidence>, "before" | "after"> & { before: string | null; after: string | null };
export type Detail = Omit<z.infer<typeof detail>, "review"> & { review: Review | null };
export interface OutboxItem {
  id: string;
  projectId: string;
  threadId: string | null;
  kind: Intent["kind"];
  text: string;
  createdAt: number;
  status: OutboxStatus;
  reason: string | null;
}
export interface CompanionState {
  ready: boolean;
  paired: boolean;
  fingerprint: string | null;
  permissions: Permission[];
  connection: "offline" | "waiting" | "online";
  pairing: { expiresAt: number; fingerprint: string | null; permissions: Permission[] } | null;
  error: string | null;
  syncing: boolean;
  projects: Project[];
  detail: Detail | null;
  outbox: OutboxItem[];
}
export interface CompanionStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}
