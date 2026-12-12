import { createHash, randomUUID } from "node:crypto";
import { intent, required, snapshot, syncRequest, type Intent, type Snapshot } from "@pica/companion-client/contract";
import { mailbox } from "@pica/companion-client/mail";
import {
  openMessage, packetKind, RelayClient, replayKey, sealMessage, sealObject, startPairing, MESSAGE_LIMIT, OBJECT_LIMIT,
  type DesktopPairing, type DeviceKeys, type Grant, type Packet, type ReceivedMessage,
} from "@pica/companion-protocol";
import type { ProductStore, Registration } from "@pica/product-store";
import * as Effect from "effect/Effect";
import { ServerSecretStore } from "t3/auth/ServerSecretStore.ts";
import {
  executeAction, readSnapshot, recover, refuse, selectProjects, type Device, type Scope,
} from "./companion-business.ts";

interface Pair {
  id: string;
  session: DesktopPairing;
  projects: Scope[];
  timer: ReturnType<typeof setTimeout>;
  packet?: Packet;
}
interface Link {
  keys: DeviceKeys;
  relay: RelayClient;
  connected: boolean;
  box?: ReturnType<typeof mailbox>;
  pulse?: ReturnType<typeof setInterval>;
}
function address(value: string) {
  if (!value) return "";
  try { return new RelayClient(value).url; }
  catch { throw new Error("请填写有效的 HTTPS 服务地址，不含账号、参数或片段。"); }
}
function registered(row: Registration): Device {
  return { grant: JSON.parse(row.grant), projects: JSON.parse(row.projects) };
}
function view(row: Registration) {
  const { grant, projects } = registered(row);
  return { id: row.id, fingerprint: grant.fingerprint, permissions: grant.permissions,
    projectIds: projects.map(p => p.id), createdAt: row.createdAt, lastSeenAt: row.lastSeenAt };
}

// 只在受信服务内持有安装私钥。配置换站后收件能力和两对密钥一并隔离。
const credentials = (url: string) => Effect.gen(function* () {
  const secrets = yield* ServerSecretStore;
  const name = "companion-" + createHash("sha256").update(url).digest("hex");
  const bytes = Buffer.from(yield* secrets.getOrCreateRandom(name, 96));
  const part = (n: number) => bytes.subarray(n, n + 32).toString("base64url");
  const keys = { signingKey: part(0), encryptionKey: part(32), inbox: part(64) };
  bytes.fill(0);
  return keys;
});

type Services = Effect.Services<ReturnType<typeof readSnapshot | typeof executeAction | typeof recover>>;
export const makeCompanion = (store: ProductStore, token: string, injected: string) => Effect.gen(function* () {
  const db = store.companion;
  const context = yield* Effect.context<Services>();
  const abort = new AbortController();
  const run = <A,E>(effect: Effect.Effect<A,E,Services>) => Effect.runPromiseWith(context)(effect, { signal: abort.signal });
  let pair: Pair | null = null, link: Link | null = null;
  const challenges = new Map<string, { device: string; until: number }>();
  const devices = () => db.devices().map(registered);
  // 已配对站点以当时签名的地址为准，升级包的新默认值不能接管现有设备。
  const url = () => devices()[0]?.grant.relayUrl ?? (db.url() || address(injected));
  const active = (l: Link, grant: Grant) => link === l && db.active(grant.id, grant.version);
  function stop() {
    clearInterval(link?.pulse);
    link?.box?.stop();
    link = null;
    challenges.clear();
  }
  function idle() { if (!pair && !db.devices().length) stop(); }
  function cancel(id: string) {
    if (pair?.id !== id) return;
    clearTimeout(pair.timer);
    pair.session.cancel();
    pair = null;
    idle();
  }
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    abort.abort();
    if (pair) cancel(pair.id);
    stop();
  }));

  async function pulse(l: Link, grant: Grant) {
    if (!active(l, grant)) return;
    const now = Date.now();
    for (const [key, value] of challenges) if (value.until <= now) challenges.delete(key);
    const challenge = randomUUID();
    const packet = await sealMessage(l.keys, grant, { kind: "heartbeat", actionId: randomUUID(), payload: { challenge } });
    if (!active(l, grant)) return;
    challenges.set(challenge, { device: grant.id, until: now + 45_000 });
    await l.relay.send(packet);
  }
  async function flush(l: Link) {
    if (l !== link) return;
    const p = pair;
    if (p?.packet) {
      await l.relay.send(p.packet);
      delete p.packet;
    }
    if (l !== link) return;
    const grants = new Map(devices().map(d => [d.grant.id, d.grant]));
    let sent = true;
    for (const row of db.outgoing()) {
      const grant = grants.get(row.device);
      if (!grant || !active(l, grant)) continue;
      try {
        await l.relay.send({ mailbox: grant.mobile.mailbox, data: row.data, expiresAt: row.expiresAt });
      } catch { sent = false; continue; }
      if (!active(l, grant)) continue;
      db.sent(row.key);
      if (row.key === grant.id) await pulse(l, grant).catch(() => { sent = false; });
    }
    if (l !== link) return;
    for (const row of db.receipts()) {
      const grant = grants.get(row.device);
      if (!grant || !active(l, grant)) continue;
      const { actionId, status, reason, threadId } = row;
      const packet = await sealMessage(l.keys, grant, { kind: "receipt", actionId, status, payload: { reason, threadId } });
      if (!active(l, grant)) continue;
      try { await l.relay.send(packet); }
      catch { sent = false; continue; }
      if (active(l, grant)) db.sentReceipt(row.key, status);
    }
    if (!sent) l.connected = false;
  }
  async function work(l: Link) {
    await flush(l);
    if (l !== link) return;
    for (const row of db.pending()) {
      if (l !== link) return;
      const device = devices().find(d => d.grant.id === row.device);
      if (!device) continue;
      const action: Intent = JSON.parse(row.body);
      const fresh = (nonce: string) => {
        const challenge = challenges.get(nonce);
        return challenge?.device === row.device && challenge.until > Date.now();
      };
      db.begin(row.key);
      const result = row.status === "running" ? await run(recover(store, row, action))
        : await run(executeAction(store, device, token, row, action, fresh)).catch(async () => {
          if (action.kind === "deliver") return refuse("交付条件已变化或操作失败，请在电脑重新检查分支和权限。");
          return run(recover(store, row, action));
        });
      if (active(l, device.grant)) db.finish(row.key, result);
    }
    await flush(l);
  }

  async function sync(l: Link, device: Device, key: string, message: ReceivedMessage) {
    const { grant } = device;
    const parsed = syncRequest.safeParse(message.payload);
    if (!parsed.success || db.seen(key) || Date.now() - message.issuedAt >= 45_000) return;
    const { result, images } = await run(readSnapshot(store, device, token, parsed.data));
    const actionId = message.actionId;
    async function upload(id: string) {
      if (!active(l, grant) || !images) return null;
      const bytes = Buffer.from(images.repo.image(id).split(",")[1]!, "base64");
      if (bytes.length + 16 > OBJECT_LIMIT) {
        result.error = "图片过大，请在电脑查看。";
        return null;
      }
      const { packet, ref } = await sealObject(l.keys, grant, actionId, bytes);
      if (!active(l, grant)) return null;
      await l.relay.upload(packet);
      return ref;
    }
    if (images && result.detail?.review) {
      const review = result.detail.review;
      review.after = await upload(images.after);
      if (review.after && images.before) review.before = await upload(images.before);
      if (!review.after) review.canReview = false;
    }
    if (!active(l, grant)) return;
    const value: Snapshot = snapshot.parse(result);
    const json = Buffer.from(JSON.stringify(value));
    // 大项目索引也走加密对象。业务版本仍然覆盖整张快照，不截断项目或丢弃旧线程。
    const payload = json.length < MESSAGE_LIMIT - 1024 ? value : await (async () => {
      const { packet, ref } = await sealObject(l.keys, grant, actionId, json);
      if (active(l, grant)) await l.relay.upload(packet);
      return { sequence: value.sequence, index: ref };
    })();
    const packet = await sealMessage(l.keys, grant, { kind: "snapshot", actionId, payload });
    if (active(l, grant)) {
      challenges.set(value.challenge, { device: grant.id, until: Date.now() + 45_000 });
      db.respond({ key, device: grant.id, data: packet.data, expiresAt: packet.expiresAt! });
    }
  }
  async function accept(l: Link, data: Uint8Array) {
    let kind;
    try { kind = packetKind(data); } catch { return; }
    if (kind === "M1" && pair) {
      const p = pair;
      const packet = await p.session.respond(data).catch(() => null);
      if (packet && pair === p) p.packet = packet;
    } else if (kind === "M3" && pair) {
      await pair.session.verify(data).catch(() => null);
    } else if (kind === "message") {
      for (const device of devices()) {
        const { grant, projects } = device;
        const message = await openMessage(l.keys, grant, data).catch(() => null);
        if (!message || !active(l, grant)) continue;
        const key = replayKey(grant, message);
        const { actionId, issuedAt, expiresAt } = message;
        db.touch(grant.id, Math.min(Date.now(), issuedAt));
        if (message.kind === "sync") await sync(l, device, key, message);
        if (message.kind === "action") {
          const action = intent.safeParse(message.payload).data;
          const refusal = !action ? "请求内容无效或含敏感信息。"
            : required[action.kind] !== message.permission || !projects.some(p => p.id === action.projectId)
              ? "此设备未获该项目或操作的授权。" : null;
          db.receive({ key, device: grant.id, actionId, issuedAt, expiresAt, body: JSON.stringify(action ?? null) }, refusal);
        }
        break;
      }
    }
  }
  function connect(keys: DeviceKeys, relayUrl: string) {
    const l: Link = link = { keys, relay: new RelayClient(relayUrl), connected: false };
    l.box = mailbox(l.relay, keys.inbox, {
      accept: data => accept(l, data), after: () => work(l),
      connected(value) { l.connected = value; },
    });
    const beat = () => { for (const { grant } of devices()) void pulse(l, grant).catch(() => { l.connected = false; }); };
    l.pulse = setInterval(beat, 15_000);
    void l.box.wake();
    beat();
    return l;
  }
  if (db.devices().length) {
    const relayUrl = url();
    connect(yield* credentials(relayUrl), relayUrl);
  }
  function settings() {
    const pairing = pair ? { id: pair.id, expiresAt: pair.session.expiresAt, projectIds: pair.projects.map(p => p.id),
      fingerprint: pair.session.fingerprint, permissions: pair.session.permissions, connected: !!link?.connected } : null;
    return { relayUrl: url(), devices: db.devices().map(view), pairing };
  }
  return {
    settings,
    configure(value: string) {
      if (pair || db.devices().length) throw new Error("请先取消配对并撤销已有设备，再更换地址。");
      db.configure(address(value));
      return settings();
    },
    start: (ids: string[]) => Effect.gen(function* () {
      const relayUrl = url();
      if (!relayUrl) return yield* Effect.fail(new Error("请先设置远程服务地址。"));
      const projects = yield* selectProjects(store, ids);
      const keys = yield* credentials(relayUrl);
      if (relayUrl !== url()) return yield* Effect.fail(new Error("服务地址已变化，请重新配对。"));
      if (pair) cancel(pair.id);
      const id = randomUUID();
      const session = startPairing(keys, relayUrl);
      pair = { id, projects, session, timer: setTimeout(() => cancel(id), session.expiresAt - Date.now()) };
      if (!link) connect(keys, relayUrl);
      return { id, qr: session.qr, expiresAt: session.expiresAt };
    }),
    cancel,
    async approve(id: string, fingerprint: string) {
      const current = pair;
      if (!current || current.id !== id || !current.session.fingerprint) throw new Error("请先扫码并核对指纹。");
      if (current.session.fingerprint !== fingerprint) {
        cancel(id);
        throw new Error("指纹不一致，配对已取消。");
      }
      const { grant, packet } = await current.session.approve(fingerprint, db.nextVersion());
      if (pair !== current || !link) throw new Error("配对已失效，请重新扫码。");
      const row = { id: grant.id, version: grant.version, grant: JSON.stringify(grant),
        projects: JSON.stringify(current.projects), createdAt: Date.now(), lastSeenAt: null };
      const previous = devices().find(d => d.grant.mobile.signing === grant.mobile.signing);
      db.register(row, { key: grant.id, device: grant.id, data: packet.data, expiresAt: packet.expiresAt! }, previous?.grant.id);
      cancel(id);
      void link.box?.wake();
      return view(row);
    },
    revoke(id: string) {
      const l = link, device = devices().find(d => d.grant.id === id);
      db.revoke(id);
      idle();
      // 本机撤销先行生效。只补发一次无内容的签名通知，离线时不为撤销的设备维持后台连接。
      if (l && device) void sealMessage(l.keys, device.grant, {
        kind: "snapshot", actionId: randomUUID(), payload: { revoked: true },
      }).then(packet => l.relay.send(packet)).catch(() => {});
    },
  };
});
