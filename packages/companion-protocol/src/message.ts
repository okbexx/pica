import {
  check, decode, domain, encode, hash, OBJECT_LIMIT, open, random, seal, TTL,
  type DeviceKeys, type Packet, type Role,
} from "./crypto.ts";
import { identify, type Grant, type Permission } from "./pairing.ts";

export type ReceiptStatus = "delivered" | "executed" | "rejected";
export type OutboxStatus = "submitted" | ReceiptStatus;
export type Message<T = unknown> = { actionId: string; payload: T } & (
  | { kind: "snapshot" | "heartbeat" | "sync" }
  | { kind: "action"; permission: Exclude<Permission, "read"> }
  | { kind: "receipt"; status: ReceiptStatus }
);
export type ReceivedMessage<T = unknown> = Message<T> & { issuedAt: number; expiresAt: number };

export function advanceStatus(current: OutboxStatus, incoming: ReceiptStatus): OutboxStatus {
  return current === "executed" || current === "rejected" ? current : incoming;
}

function validate(grant: Grant, from: Role, body: ReceivedMessage) {
  const { actionId, issuedAt, expiresAt, kind } = body;
  check(typeof actionId === "string" && actionId.trim().length > 0 && actionId.length <= 256 && "payload" in body);
  const now = Date.now();
  check(Number.isSafeInteger(issuedAt) && issuedAt <= now + 30_000 && expiresAt > now);
  check(expiresAt === issuedAt + (kind === "heartbeat" ? 45_000 : TTL));
  if (from === "desktop") {
    check(kind === "snapshot" || kind === "heartbeat" || kind === "receipt");
    if (kind === "receipt") check(["delivered", "executed", "rejected"].includes(body.status));
  } else {
    check(kind === "action" || kind === "sync");
    if (kind === "action") {
      check(["dispatch", "deliver", "review"].includes(body.permission) && grant.permissions.includes(body.permission));
    }
  }
}

function route(grant: Grant, from: Role) {
  return { kind: "message", from, id: grant.id, binding: grant.signature } as const;
}

export async function sealMessage<T>(keys: DeviceKeys, grant: Grant, message: Message<T>): Promise<Packet> {
  const from = identify(keys, grant);
  const to = from === "mobile" ? grant.desktop : grant.mobile;
  const issuedAt = Date.now();
  const expiresAt = issuedAt + (message.kind === "heartbeat" ? 45_000 : TTL);
  const body = { ...message, issuedAt, expiresAt };
  validate(grant, from, body);
  return (await seal(keys, to, { ...route(grant, from), expiresAt }, body)).packet;
}

/** 只传入当前有效授权。宿主须在落库动作的同一事务中按 replayKey 去重。 */
export async function openMessage<T = unknown>(keys: DeviceKeys, grant: Grant, data: Uint8Array) {
  const from = identify(keys, grant) === "mobile" ? "desktop" : "mobile";
  const { body } = await open<ReceivedMessage<T>>(keys, route(grant, from), data, () => grant[from]);
  validate(grant, from, body);
  return body;
}

/** 重发包即使重新封装也使用原键，回执则按状态独立合并。 */
export function replayKey(grant: Grant, message: Message) {
  const status = message.kind === "receipt" ? message.status : null;
  return hash(domain("replay", grant.id, grant.version, message.kind, message.actionId, status));
}

export interface ObjectRef { id: string; key: string; iv: string }

function objectParams(grant: Grant, from: Role, actionId: string, iv: string) {
  check(actionId && (from === "desktop" || grant.permissions.some(p => p !== "read")));
  return { name: "AES-GCM", iv: decode(iv, 12), additionalData: domain("object", grant.signature, from, actionId) };
}

// 每个对象一把独立密钥，仅随已签名的加密消息传递。
export async function sealObject(keys: DeviceKeys, grant: Grant, actionId: string, bytes: Uint8Array) {
  check(bytes.length > 0 && bytes.length + 16 <= OBJECT_LIMIT);
  const from = identify(keys, grant);
  const to = from === "mobile" ? grant.desktop : grant.mobile;
  const key = random();
  const iv = encode(random(12));
  const secret = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const params = objectParams(grant, from, actionId, iv);
  const data = new Uint8Array(await crypto.subtle.encrypt(params, secret, new Uint8Array(bytes)));
  const ref: ObjectRef = { id: hash(data), key: encode(key), iv };
  return { packet: { mailbox: to.mailbox, data }, ref };
}

export async function openObject(keys: DeviceKeys, grant: Grant, actionId: string, ref: ObjectRef, data: Uint8Array) {
  check(data.length <= OBJECT_LIMIT && hash(data) === ref.id);
  const from = identify(keys, grant) === "mobile" ? "desktop" : "mobile";
  const params = objectParams(grant, from, actionId, ref.iv);
  const secret = await crypto.subtle.importKey("raw", decode(ref.key), "AES-GCM", false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt(params, secret, new Uint8Array(data)));
}
