import type { EncryptionContext } from "@hpke/core";
import {
  canonical, check, decode, devicePublic, domain, encode, hash, open, random, seal, sign, verify,
  type DeviceKeys, type PublicDevice, type Role,
} from "./crypto.ts";
import { relayAddress } from "./relay.ts";

export type Permission = "read" | "review" | "dispatch" | "deliver";
interface Invitation {
  v: 1;
  id: string;
  desktop: PublicDevice;
  relayUrl: string;
  expiresAt: number;
}
interface Request {
  mobile: PublicDevice;
  permissions: Permission[];
  challenge: string;
}
export interface Grant {
  id: string;
  version: number;
  desktop: PublicDevice;
  mobile: PublicDevice;
  relayUrl: string;
  permissions: Permission[];
  fingerprint: string;
  signature: string;
}

const lifetime = 60_000;
const active = new Map<string, () => void>();

function validatePermissions(permissions: Permission[]) {
  check(Array.isArray(permissions) && permissions.includes("read") && new Set(permissions).size === permissions.length);
  check(permissions.every(p => ["read", "review", "dispatch", "deliver"].includes(p)));
}

function validatePeer(peer: PublicDevice, local: PublicDevice) {
  decode(peer.signing);
  decode(peer.encryption);
  decode(peer.mailbox);
  check(peer.signing !== local.signing && peer.encryption !== local.encryption && peer.mailbox !== local.mailbox);
}

export function identify(keys: DeviceKeys, grant: Grant): Role {
  const { signature, ...record } = grant;
  verify(grant.desktop, domain("grant", record), signature);
  const local = canonical(devicePublic(keys));
  if (local === canonical(grant.desktop)) return "desktop";
  check(local === canonical(grant.mobile));
  return "mobile";
}

function session(local: PublicDevice, invitation: Invitation, psk: Uint8Array) {
  const { id, expiresAt } = invitation;
  const binding = hash(domain("invitation", invitation));
  const remaining = expiresAt - Date.now();
  check(Number.isSafeInteger(expiresAt) && remaining > 0 && remaining <= lifetime);
  active.get(local.signing)?.();
  let stage = 1;
  const timer = setTimeout(cancel, remaining);
  active.set(local.signing, cancel);

  function cancel() {
    clearTimeout(timer);
    psk.fill(0);
    stage = 0;
    if (active.get(local.signing) === cancel) active.delete(local.signing);
  }
  function live() {
    if (Date.now() >= expiresAt) cancel();
    check(stage !== 0);
  }
  // 异步密码操作返回时再次检查，防止换码、超时或并发重放让旧会话继续签发。
  async function step<T>(expected: number, work: () => Promise<T>) {
    live();
    check(stage === expected);
    stage = -1;
    try {
      const result = await work();
      live();
      stage = expected + 1;
      if (expected === 3) cancel();
      return result;
    } finally {
      if (stage === -1) stage = expected;
    }
  }
  function channel(kind: "M1" | "M2" | "M3" | "M4") {
    const from: Role = kind === "M1" || kind === "M3" ? "mobile" : "desktop";
    return { kind, from, id, binding, psk, expiresAt };
  }
  return { step, cancel, channel, live };
}

function transcript(invitation: Invitation, request: Request, challenge: string) {
  decode(challenge);
  return hash(domain("transcript", invitation, request, challenge));
}

async function fingerprint(ctx: EncryptionContext, digest: string) {
  const bytes = new Uint8Array(await ctx.export(domain("fingerprint", digest), 6));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

function record(invite: Invitation, request: Request, fingerprint: string, version: number) {
  check(Number.isSafeInteger(version) && version > 0);
  const { id, desktop, relayUrl } = invite;
  const { mobile, permissions } = request;
  return { id, desktop, relayUrl, mobile, permissions, fingerprint, version };
}

export function startPairing(keys: DeviceKeys, relayUrl: string) {
  const desktop = devicePublic(keys);
  const invite: Invitation = {
    v: 1, id: encode(random()), relayUrl: relayAddress(relayUrl), desktop, expiresAt: Date.now() + lifetime,
  };
  const psk = random();
  const { step, channel, cancel, live } = session(desktop, invite, psk);
  let request: Request;
  let digest: string;
  let derived: string;
  let confirmed: string | null = null;

  return {
    cancel,
    expiresAt: invite.expiresAt,
    get qr() { live(); return canonical({ ...invite, psk: encode(psk) }); },
    get permissions() { return request?.permissions.slice() ?? []; },
    get fingerprint() { return confirmed; },
    respond(data: Uint8Array) {
      return step(1, async () => {
        const { body } = await open<Request>(keys, channel("M1"), data, value => value.mobile);
        validatePeer(body.mobile, desktop);
        validatePermissions(body.permissions);
        decode(body.challenge);
        const challenge = encode(random());
        const summary = transcript(invite, body, challenge);
        const { packet, ctx } = await seal(keys, body.mobile, channel("M2"), { challenge, digest: summary });
        derived = await fingerprint(ctx, summary);
        digest = summary;
        request = body;
        return packet;
      });
    },
    verify(data: Uint8Array) {
      return step(2, async () => {
        const { body } = await open<string>(keys, channel("M3"), data, () => request.mobile);
        check(body === digest);
        confirmed = derived;
        return derived;
      });
    },
    approve(matchedFingerprint: string, version: number) {
      return step(3, async () => {
        if (!confirmed || confirmed !== matchedFingerprint) cancel();
        live();
        const fields = record(invite, request, matchedFingerprint, version);
        const grant = { ...fields, signature: sign(keys, domain("grant", fields)) };
        const { packet } = await seal(keys, request.mobile, channel("M4"), { digest, grant });
        return { grant, packet };
      });
    },
  };
}

export async function scanPairing(keys: DeviceKeys, qr: string, permissions: Permission[] = ["read"]) {
  const { psk, ...invite } = JSON.parse(qr) as Invitation & { psk: string };
  const mobile = devicePublic(keys);
  check(invite.v === 1 && invite.relayUrl === relayAddress(invite.relayUrl));
  decode(invite.id);
  validatePeer(invite.desktop, mobile);
  validatePermissions(permissions);
  const request: Request = { mobile, permissions: permissions.slice(), challenge: encode(random()) };
  const { step, channel, cancel } = session(mobile, invite, decode(psk));
  const { packet: first } = await step(1, () => seal(keys, invite.desktop, channel("M1"), request));
  let digest: string;
  let derived: string | null = null;
  return {
    cancel, first, relayUrl: invite.relayUrl, expiresAt: invite.expiresAt,
    get fingerprint() { return derived; },
    confirm(data: Uint8Array) {
      return step(2, async () => {
        const { body, ctx } = await open<{ challenge: string; digest: string }>(keys, channel("M2"), data, () => invite.desktop);
        digest = transcript(invite, request, body.challenge);
        check(digest === body.digest);
        const { packet } = await seal(keys, invite.desktop, channel("M3"), digest);
        derived = await fingerprint(ctx, digest);
        return packet;
      });
    },
    finish(data: Uint8Array) {
      return step(3, async () => {
        const { body } = await open<{ digest: string; grant: Grant }>(keys, channel("M4"), data, () => invite.desktop);
        const { signature, ...fields } = body.grant;
        check(derived && body.digest === digest);
        check(canonical(fields) === canonical(record(invite, request, derived, fields.version)));
        verify(invite.desktop, domain("grant", fields), signature);
        return body.grant;
      });
    },
  };
}

export type DesktopPairing = ReturnType<typeof startPairing>;
export type MobilePairing = Awaited<ReturnType<typeof scanPairing>>;
