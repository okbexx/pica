import { Aes256Gcm, CipherSuite, HkdfSha256 } from "@hpke/core";
import { DhkemX25519HkdfSha256 } from "@hpke/dhkem-x25519";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";

export interface DeviceKeys { signingKey: string; encryptionKey: string; inbox: string }
export interface PublicDevice { signing: string; encryption: string; mailbox: string }
export interface DeviceStore {
  load(): Promise<DeviceKeys | null>;
  save(keys: DeviceKeys): Promise<void>;
}
export interface Packet { mailbox: string; data: Uint8Array; expiresAt?: number }
export const MESSAGE_LIMIT = 256 * 1024;
export const OBJECT_LIMIT = 16 * 1024 * 1024;
export const TTL = 72 * 60 * 60 * 1000;

const suite = new CipherSuite({
  kem: new DhkemX25519HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
});
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const kinds = ["M1", "M2", "M3", "M4", "message"] as const;
type Kind = (typeof kinds)[number];
export type Role = "desktop" | "mobile";

export function check(value: unknown): asserts value {
  if (!value) throw new Error("伴侣协议校验失败");
}

export function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decode(value: string, length = 32) {
  check(typeof value === "string" && value.length === Math.ceil(length * 4 / 3));
  const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
  check(bytes.length === length && encode(bytes) === value);
  return bytes;
}

export const random = (size = 32) => crypto.getRandomValues(new Uint8Array(size));
export const hash = (bytes: Uint8Array) => encode(sha256(bytes));

// 两端使用相同的 JSON 值域，键按 UTF-16 码元排序，拒绝有损转换。
export function canonical(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string" || Number.isFinite(value)) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${Array.from(value, canonical).join(",")}]`;
  check(typeof value === "object" && [null, Object.prototype].includes(Object.getPrototypeOf(value)));
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
}

export const domain = (purpose: string, ...values: unknown[]) =>
  encoder.encode(canonical(["pica", 1, 0x20, 1, 2, purpose, ...values]));

export function createDevice(): DeviceKeys {
  return { signingKey: encode(random()), encryptionKey: encode(random()), inbox: encode(random()) };
}

export function devicePublic(keys: DeviceKeys): PublicDevice {
  return {
    signing: encode(ed25519.getPublicKey(decode(keys.signingKey))),
    encryption: encode(x25519.getPublicKey(decode(keys.encryptionKey))),
    mailbox: hash(decode(keys.inbox)),
  };
}

export async function loadDevice(store: DeviceStore) {
  const existing = await store.load();
  if (existing) return existing;
  const keys = createDevice();
  await store.save(keys);
  return keys;
}

export function sign(keys: DeviceKeys, bytes: Uint8Array) {
  return encode(ed25519.sign(bytes, decode(keys.signingKey)));
}

export function verify(sender: PublicDevice, bytes: Uint8Array, signature: string) {
  check(ed25519.verify(decode(signature, 64), bytes, decode(sender.signing), { zip215: false }));
}

export function packetKind(data: Uint8Array): Kind {
  const kind = kinds[data[0]! - 1];
  check(kind && data.length > 49 && data.length <= MESSAGE_LIMIT);
  return kind;
}

// 每个包使用新封装。阶段号只供分派，签名和 AEAD 均验证阶段、方向与完整目的端。
interface Channel {
  kind: Kind;
  from: Role;
  id: string;
  binding: string;
  psk?: Uint8Array;
  expiresAt?: number;
}

function context({ kind, from, id, binding, psk }: Channel, to: PublicDevice) {
  const route = [kind, from, from === "mobile" ? "desktop" : "mobile", id, binding, to];
  const params = {
    info: domain("info", ...route),
    ...(psk && { psk: { key: psk, id: domain("psk-id", id) } }),
  };
  return { params, aad: domain("aad", ...route), digest: (body: unknown) => domain("signature", ...route, body) };
}

export async function seal(keys: DeviceKeys, to: PublicDevice, channel: Channel, body: unknown) {
  const { params, aad, digest } = context(channel, to);
  const plain = encoder.encode(canonical([body, sign(keys, digest(body))]));
  check(plain.length + 49 <= MESSAGE_LIMIT);
  const recipientPublicKey = await suite.kem.importKey("raw", decode(to.encryption).buffer, true);
  const ctx = await suite.createSenderContext({ ...params, recipientPublicKey });
  const cipher = await ctx.seal(plain, aad);
  const data = new Uint8Array(33 + cipher.byteLength);
  data[0] = kinds.indexOf(channel.kind) + 1;
  data.set(new Uint8Array(ctx.enc), 1);
  data.set(new Uint8Array(cipher), 33);
  const packet: Packet = { mailbox: to.mailbox, data };
  if (channel.expiresAt !== undefined) packet.expiresAt = channel.expiresAt;
  return { packet, ctx };
}

export async function open<T>(keys: DeviceKeys, channel: Channel, data: Uint8Array, sender: (body: T) => PublicDevice) {
  check(packetKind(data) === channel.kind);
  const { params, aad, digest } = context(channel, devicePublic(keys));
  const recipientKey = await suite.kem.importKey("raw", decode(keys.encryptionKey).buffer, false);
  const ctx = await suite.createRecipientContext({ ...params, recipientKey, enc: data.subarray(1, 33) });
  const bytes = await ctx.open(data.subarray(33), aad);
  const [body, signature] = JSON.parse(decoder.decode(bytes)) as [T, string];
  verify(sender(body), digest(body), signature);
  return { body, ctx };
}
