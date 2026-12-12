import { check, decode, hash, MESSAGE_LIMIT, OBJECT_LIMIT, type Packet } from "./crypto.ts";

export interface MailItem { seq: number; id: string; expiresAt: number }
type Collection = "messages" | "objects";

export class RelayError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`投递服务请求失败（${status}）`);
    this.status = status;
  }
}

export function relayAddress(input: string) {
  const url = new URL(input);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  check(url.protocol === "https:" || (local && url.protocol === "http:"));
  check(!url.username && !url.password && !url.search && !url.hash);
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

export class RelayClient {
  readonly url: string;
  constructor(url: string) {
    this.url = relayAddress(url);
  }

  async #request(path: string, init: RequestInit, inbox?: string, limit = 16 * 1024) {
    const headers = new Headers(init.headers);
    if (inbox !== undefined) {
      decode(inbox);
      headers.set("Authorization", `Bearer ${inbox}`);
    }
    const response = await fetch(`${this.url}/v1/${path}`, {
      ...init, headers, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      void response.body?.cancel();
      throw new RelayError(response.status);
    }
    // 对解压后的实际响应限流，避免不可信服务用无长度的响应耗尽手机内存。
    if (!response.body) return response;
    let remaining = limit;
    return new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        remaining -= chunk.byteLength;
        check(remaining >= 0);
        controller.enqueue(chunk);
      },
    })));
  }

  async #post(collection: Collection, { mailbox, data, expiresAt }: Packet) {
    decode(mailbox);
    check(data.length <= (collection === "messages" ? MESSAGE_LIMIT : OBJECT_LIMIT));
    const body = new Uint8Array(data);
    const id = hash(body);
    const headers = new Headers({ "Content-Type": "application/octet-stream" });
    if (expiresAt !== undefined) headers.set("X-Pica-Expires-At", String(expiresAt));
    const result = await this.#request(`${collection}/${mailbox}`, { method: "POST", headers, body });
    check((await result.json()).id === id);
    return id;
  }

  send(packet: Packet) { return this.#post("messages", packet); }
  upload(packet: Packet) { return this.#post("objects", packet); }

  async list(inbox: string, after = 0): Promise<MailItem[]> {
    check(Number.isSafeInteger(after) && after >= 0);
    const items: MailItem[] = await (await this.#request(`messages?after=${after}`, {}, inbox)).json();
    check(Array.isArray(items) && items.length <= 64);
    for (const item of items) {
      decode(item.id);
      check(Number.isSafeInteger(item.seq) && item.seq > after && Number.isSafeInteger(item.expiresAt));
      after = item.seq;
    }
    return items;
  }

  async #get(collection: Collection, inbox: string, id: string) {
    decode(id);
    const limit = collection === "messages" ? MESSAGE_LIMIT : OBJECT_LIMIT;
    const result = await this.#request(`${collection}/${id}`, {}, inbox, limit);
    const data = new Uint8Array(await result.arrayBuffer());
    check(hash(data) === id);
    return data;
  }

  read(inbox: string, id: string) { return this.#get("messages", inbox, id); }
  download(inbox: string, id: string) { return this.#get("objects", inbox, id); }

  async #delete(collection: Collection, inbox: string, id: string) {
    decode(id);
    await this.#request(`${collection}/${id}`, { method: "DELETE" }, inbox);
  }

  remove(inbox: string, id: string) { return this.#delete("messages", inbox, id); }
  removeObject(inbox: string, id: string) { return this.#delete("objects", inbox, id); }

  // 订阅成功必唤起一次，与历史补取衔接。收件能力不放入 URL 或子协议。
  watch(inbox: string, wake: () => void) {
    decode(inbox);
    const url = `${this.url.replace(/^http/, "ws")}/v1/wake`;
    let socket: WebSocket;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    let delay = 500;
    const connect = () => {
      socket = new WebSocket(url);
      socket.onopen = () => socket.send(inbox);
      socket.onmessage = event => {
        if (event.data !== "wake" || stopped) return;
        delay = 500;
        wake();
      };
      socket.onclose = () => {
        if (stopped) return;
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30_000);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket.close();
    };
  }
}
