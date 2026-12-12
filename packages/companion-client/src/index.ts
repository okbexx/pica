import {
  advanceStatus, createDevice, openMessage, openObject, packetKind, RelayClient, replayKey, scanPairing,
  sealMessage, TTL, type DeviceKeys, type Grant, type MobilePairing, type ObjectRef, type Packet,
  type Permission, type ReceivedMessage,
} from "@pica/companion-protocol";
import {
  heartbeat, intent, largeSnapshot, receipt, required, revocation, snapshot, type CompanionState, type CompanionStore, type Detail,
  type Intent, type OutboxItem, type Project, type SyncRequest,
} from "./contract.ts";
import { mailbox } from "./mail.ts";

export type * from "./contract.ts";
export type CompanionClient = ReturnType<typeof createCompanion>;

const recordKey = "companion";
const imagesKey = "companion_images";
const installationKey = "companion_installation";
const initial = (): CompanionState => ({
  ready: false, paired: false, fingerprint: null, permissions: [], connection: "offline", pairing: null,
  error: null, syncing: false, projects: [], detail: null, outbox: [],
});
type Entry = OutboxItem & { packet: string | null; expiresAt: number; expired?: boolean };
type Account = {
  keys: DeviceKeys; grant: Grant; sequence: number; lastProof: number; seen: Record<string, number>;
  projects: Project[]; detail: Detail | null; entries: Entry[];
};
type Session = {
  keys: DeviceKeys; relay: RelayClient; pair: MobilePairing | null; pending: Packet | null;
  box?: ReturnType<typeof mailbox>; connected: boolean; freshUntil: number; challenge: string | null;
  requestedAt: number; lastSent: Map<string, number>; focus: Pick<Detail, "projectId" | "threadId"> | null;
};

function encode(bytes: Uint8Array) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 24_576) result += btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576)));
  return result;
}
const decode = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0));
const invalid = () => new Error("内容为空、过长或含敏感信息，请修改后再试。");
const unavailable = () => new Error("当前操作不可用，请刷新后重新检查权限和内容。");

export function createCompanion(store: CompanionStore) {
  const listeners = new Set<() => void>();
  let state = initial();
  let account: Account | null = null;
  let session: Session | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let writes = Promise.resolve();
  let generation = 0;
  function patch(values: Partial<CompanionState>) {
    state = { ...state, ...values };
    for (const listener of listeners) listener();
  }
  function serial<T>(operation: () => Promise<T>) {
    const result = writes.then(operation);
    writes = result.then(() => {}, () => {});
    return result;
  }
  function present(next: Account) {
    account = next;
    const { grant, projects, detail, entries } = next;
    patch({ ready: true, paired: true, pairing: null, fingerprint: grant.fingerprint,
      permissions: [...grant.permissions], projects, detail,
      outbox: entries.map(({ packet: _, expiresAt: __, expired: ___, ...item }) => item) });
  }
  // 大图与频繁写入的游标分离。图片身份不符时重新拉取，绝不拼接两轮证据。
  async function save(next: Account) {
    const review = next.detail?.review;
    if (review?.after && (review.id !== account?.detail?.review?.id || review.after !== account.detail.review.after)) {
      await store.set(imagesKey, JSON.stringify({ id: review.id, before: review.before, after: review.after }));
    }
    const detail = review ? { ...next.detail, review: { ...review, before: null, after: null } } : next.detail;
    await store.set(recordKey, JSON.stringify({ ...next, detail }));
    present(next);
  }
  function online(s: Session) {
    const connection = !s.connected || globalThis.navigator?.onLine === false ? "offline"
      : s.freshUntil > Date.now() ? "online" : "waiting";
    if (state.connection !== connection) patch({ connection });
  }
  function stop() {
    generation++;
    clearInterval(timer);
    session?.pair?.cancel();
    session?.box?.stop();
    session = null;
    patch({ pairing: null, connection: "offline", syncing: false });
  }
  async function disconnect() {
    stop();
    await serial(async () => {
      await store.remove(recordKey);
      await store.remove(imagesKey);
      account = null;
      patch({ ...initial(), ready: true });
    });
  }
  async function download(s: Session, grant: Grant, actionId: string, ref: ObjectRef | null) {
    if (!ref) return null;
    const data = await s.relay.download(s.keys.inbox, ref.id);
    const bytes = await openObject(s.keys, grant, actionId, ref, data);
    return `data:image/png;base64,${encode(bytes)}`;
  }
  async function receive(s: Session, current: Account, message: ReceivedMessage) {
    const { grant } = current;
    const key = replayKey(grant, message);
    if (current.seen[key]) return;
    const { actionId, payload, issuedAt } = message;
    let update: Partial<Account> = {}, challenge: string | null = null;
    let acknowledgment: { reason: string | null; threadId: string | null } | null = null;
    let error: string | null = null;
    const objects: string[] = [];
    if (message.kind === "heartbeat") {
      const parsed = heartbeat.safeParse(payload);
      if (!parsed.success || issuedAt <= current.lastProof) return;
      challenge = parsed.data.challenge;
    } else if (message.kind === "receipt") {
      const result = receipt.safeParse(payload);
      if (!result.success || !current.entries.some(item => item.id === actionId)) return;
      acknowledgment = result.data;
    } else if (message.kind === "snapshot") {
      if (revocation.safeParse(payload).success) {
        await disconnect();
        patch({ error: "电脑已撤销这台设备的授权。" });
        return;
      }
      const large = largeSnapshot.safeParse(payload).data;
      let body = payload;
      if (large) {
        if (large.sequence <= current.sequence) return;
        const bytes = await s.relay.download(s.keys.inbox, large.index.id);
        body = JSON.parse(new TextDecoder().decode(await openObject(s.keys, grant, actionId, large.index, bytes)));
        objects.push(large.index.id);
      }
      const parsed = snapshot.safeParse(body);
      if (!parsed.success || parsed.data.sequence <= current.sequence) return;
      const { projects, detail, sequence } = parsed.data;
      challenge = parsed.data.challenge;
      update = { sequence, projects };
      error = parsed.data.error;
      if (detail && detail.projectId === s.focus?.projectId && detail.threadId === s.focus.threadId) {
        const r = detail.review;
        const cached = r && r.id === current.detail?.review?.id ? current.detail.review : null;
        const before = r?.before ? await download(s, grant, actionId, r.before) : cached?.before ?? null;
        const after = r?.after ? await download(s, grant, actionId, r.after) : cached?.after ?? null;
        for (const ref of [r?.before, r?.after]) if (ref) objects.push(ref.id);
        update.detail = { ...detail, review: r ? { ...r, before, after } : null };
      } else if (s.focus && !projects.some(p => p.id === s.focus?.projectId && p.threads.some(t => t.id === s.focus?.threadId))) {
        update.detail = null;
        s.focus = null;
      }
    } else return;
    await serial(async () => {
      if (s !== session || !account || account.grant.id !== grant.id) return;
      const now = Date.now();
      const seen = Object.fromEntries(Object.entries(account.seen).filter(([, expires]) => expires > now));
      if (message.kind === "receipt" && acknowledgment) {
        const result = acknowledgment;
        update.entries = account.entries.map(entry => {
          if (entry.id !== actionId) return entry;
          // 本地超时只表示停止重投，之后补到的已签名终态仍然有效。
          const status = advanceStatus(entry.expired ? "submitted" : entry.status, message.status);
          if (status === entry.status) return entry;
          if (status !== "delivered") s.lastSent.delete(actionId);
          return { ...entry, status, expired: false, reason: result.reason, threadId: result.threadId ?? entry.threadId,
            packet: status === "delivered" ? entry.packet : null };
        });
      }
      const fresh = message.kind !== "receipt" && issuedAt > account.lastProof && now - issuedAt < 45_000;
      seen[key] = message.kind === "snapshot" ? issuedAt + 45_000 : message.expiresAt;
      await save({ ...account, ...update, seen, lastProof: fresh ? issuedAt : account.lastProof });
      if (s !== session) return;
      if (fresh) {
        s.freshUntil = Math.min(now, issuedAt) + 45_000;
        if (challenge) s.challenge = challenge;
        online(s);
      }
      if (message.kind === "snapshot") patch({ syncing: false, error });
      if (message.kind === "receipt" && message.status !== "delivered") s.requestedAt = 0;
    });
    for (const id of objects) await s.relay.removeObject(s.keys.inbox, id);
  }
  async function accept(s: Session, data: Uint8Array) {
    let kind;
    try { kind = packetKind(data); } catch { return; }
    if (s.pair) {
      const pair = s.pair;
      if (kind === "M2") {
        const packet = await pair.confirm(data).catch(() => null);
        if (!packet || session !== s) return;
        s.pending = packet;
        patch({ pairing: { ...state.pairing!, fingerprint: pair.fingerprint } });
      } else if (kind === "M4") {
        const grant = await pair.finish(data).catch(() => null);
        if (!grant || session !== s) return;
        await serial(async () => {
          if (session !== s) return;
          // 仅保留本安装在同一服务的身份，重新扫码时电脑可撤销旧授权。跨站决不复用。
          await store.set(installationKey, JSON.stringify({ relayUrl: grant.relayUrl, keys: s.keys }));
          await save({ grant, keys: s.keys, projects: [], detail: null, sequence: 0, entries: [], lastProof: 0, seen: {} });
          s.pair = null;
          s.pending = null;
        });
      }
    } else if (account && kind === "message") {
      const current = account;
      const message = await openMessage(s.keys, current.grant, data).catch(() => null);
      if (message && s === session) await receive(s, current, message);
    }
  }
  async function flush(s: Session) {
    if (s.pending) {
      const packet = s.pending;
      await s.relay.send(packet);
      if (s.pending === packet) s.pending = null;
    }
    if (!account || s !== session || s.pair) return;
    const { grant, entries, detail } = account;
    const now = Date.now();
    if (entries.some(item => item.packet && now >= item.expiresAt)) {
      await serial(async () => {
        if (s !== session || !account) return;
        await save({ ...account, entries: account.entries.map(item => item.packet && now >= item.expiresAt
          ? { ...item, packet: null, expired: true, status: item.status === "delivered" ? item.status : "rejected",
              reason: "请求已过期，请在电脑核对执行结果。" } : item) });
      });
    }
    for (const item of entries) {
      if (s !== session || !item.packet || item.expiresAt <= Date.now() || now - (s.lastSent.get(item.id) ?? 0) < 30_000) continue;
      await s.relay.send({ mailbox: grant.desktop.mailbox, data: decode(item.packet), expiresAt: item.expiresAt });
      s.lastSent.set(item.id, now);
    }
    if (s !== session || now - s.requestedAt < 15_000) return;
    const cached = detail?.projectId === s.focus?.projectId && detail?.threadId === s.focus?.threadId && detail?.review?.after
      ? detail.review.id : null;
    const focus = s.focus;
    const payload: SyncRequest = { focus: focus ? { ...focus, cached } : null };
    const packet = await sealMessage(s.keys, grant, { kind: "sync", actionId: crypto.randomUUID(), payload });
    if (s !== session || s.focus !== focus) return;
    s.requestedAt = now;
    await s.relay.send({ ...packet, expiresAt: now + 45_000 });
  }
  function connect(keys: DeviceKeys, url: string, pair: MobilePairing | null) {
    const detail = account?.detail;
    const s: Session = session = {
      keys, pair, relay: new RelayClient(url), pending: pair?.first ?? null,
      connected: false, freshUntil: 0, challenge: null, requestedAt: 0, lastSent: new Map(),
      focus: detail ? { projectId: detail.projectId, threadId: detail.threadId } : null,
    };
    s.box = mailbox(s.relay, keys.inbox, {
      accept: data => accept(s, data), after: () => flush(s),
      connected(value) {
        s.connected = value;
        if (!value) patch({ syncing: false });
        online(s);
      },
    });
    timer = setInterval(() => {
      if (s.pair && Date.now() >= s.pair.expiresAt) {
        stop();
        patch({ error: "配对已过期，请重新扫码。" });
      } else {
        online(s);
        if (state.syncing && Date.now() - s.requestedAt >= 15_000) patch({ syncing: false });
      }
    }, 1000);
    void s.box.wake();
  }
  async function start() {
    if (session) return;
    const current = ++generation;
    await serial(async () => {
      const encoded = await store.get(recordKey);
      const saved: Account | null = encoded ? JSON.parse(encoded) : null;
      if (saved?.detail?.review) {
        const images = await store.get(imagesKey);
        const cached = images ? JSON.parse(images) : null;
        if (cached?.id === saved.detail.review.id) Object.assign(saved.detail.review, cached);
      }
      if (generation !== current) return;
      if (!saved) { patch({ ready: true }); return; }
      present(saved);
      connect(saved.keys, saved.grant.relayUrl, null);
    });
  }
  async function pair(qr: string, permissions: Permission[] = ["read", "review"]) {
    if (!state.ready || account) throw unavailable();
    stop();
    const current = generation;
    const raw = await store.get(installationKey);
    const identity: { relayUrl: string; keys: DeviceKeys } | null = raw ? JSON.parse(raw) : null;
    let service: unknown;
    try { service = JSON.parse(qr).relayUrl; } catch { throw new Error("配对码无效，请重新扫码。"); }
    if (generation !== current) return;
    const keys = identity && identity.relayUrl === service ? identity.keys : createDevice();
    const pairing = await scanPairing(keys, qr, permissions).catch(() => null);
    if (!pairing) throw new Error("配对码无效或已过期，请重新扫码。");
    if (generation !== current) return pairing.cancel();
    patch({ error: null, pairing: { fingerprint: null, expiresAt: pairing.expiresAt, permissions: [...permissions] } });
    connect(keys, pairing.relayUrl, pairing);
  }
  async function refresh() {
    if (!session) return;
    session.requestedAt = 0;
    patch({ error: null, syncing: !!account });
    void session.box?.wake();
  }
  async function open(projectId: string, threadId: string) {
    if (!session || !state.projects.some(p => p.id === projectId && p.threads.some(t => t.id === threadId))) throw unavailable();
    session.focus = { projectId, threadId };
    await refresh();
  }
  async function submit(input: Intent) {
    const s = session, current = account;
    const parsed = intent.safeParse(input);
    if (!parsed.success) throw invalid();
    const payload = parsed.data, permission = required[payload.kind];
    if (!s || !current || !current.grant.permissions.includes(permission)) throw unavailable();
    const id = crypto.randomUUID();
    const packet = await sealMessage(s.keys, current.grant, { kind: "action", permission, actionId: id, payload });
    await serial(async () => {
      if (!account || session !== s) throw unavailable();
      const entry: Entry = {
        id, projectId: payload.projectId, threadId: "threadId" in payload ? payload.threadId : null,
        kind: payload.kind, text: "text" in payload ? payload.text : state.detail?.delivery?.consequence ?? "",
        createdAt: Date.now(), expiresAt: Math.min(packet.expiresAt!, Date.now() + (permission === "deliver" ? 45_000 : TTL)),
        status: "submitted", reason: null, packet: encode(packet.data),
      };
      await save({ ...account, entries: [entry, ...account.entries] });
    });
    void s.box?.wake();
    return id;
  }
  function selected() {
    const d = state.detail;
    if (!d || d.projectId !== session?.focus?.projectId || d.threadId !== session.focus.threadId) throw unavailable();
    return { projectId: d.projectId, threadId: d.threadId, version: d.version };
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => state, start, stop, disconnect, pair, refresh, open,
    async cancelPairing() { if (!account) stop(); },
    async dispatch(projectId: string, text: string) {
      const project = state.projects.find(item => item.id === projectId);
      if (!project?.canDispatch) throw unavailable();
      return submit({ kind: "dispatch", projectId, version: project.version, text });
    },
    async reply(text: string) {
      if (!state.detail?.canReply) throw unavailable();
      return submit({ kind: "reply", ...selected(), text });
    },
    async review(kind: "comment" | "accept" | "reject", text = "") {
      const review = state.detail?.review;
      if (!review?.canReview) throw unavailable();
      return submit({ kind, ...selected(), evidenceId: review.id, text });
    },
    async deliver() {
      const delivery = state.detail?.delivery;
      if (!session?.challenge || !delivery || state.connection !== "online" || session.freshUntil <= Date.now()) throw unavailable();
      return submit({ kind: "deliver", ...selected(), proposal: delivery.proposal, challenge: session.challenge });
    },
  };
}
