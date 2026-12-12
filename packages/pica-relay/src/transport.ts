// 传输层只使用 Web API。单机存储和按信箱分片的存储共用相同的收发契约。
export type Collection = "messages" | "objects";
export type Address = { mailbox: string; collection: Collection; id: string };
export type MailItem = { seq: number; id: string; expiresAt: number };
type Result<T> = T | Promise<T>;
export interface RelayStore {
  put(key: Address, data: Uint8Array<ArrayBuffer>, expiresAt: number): Result<boolean>;
  list(mailbox: string, after: number): Result<MailItem[]>;
  read(key: Address): Result<Uint8Array<ArrayBuffer> | undefined>;
  remove(key: Address): Result<boolean>;
}
export const TTL = 72 * 60 * 60 * 1000;
const limits = { messages: 256 * 1024, objects: 16 * 1024 * 1024 };
const token = /^[a-zA-Z0-9_-]{42}[AEIMQUYcgkosw048]$/;

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return btoa(String.fromCharCode(...hash)).replaceAll("+", "-").replaceAll("/", "_").slice(0, -1);
}

export async function address(capability: string) {
  if (!token.test(capability)) return;
  const raw = atob(capability.replaceAll("-", "+").replaceAll("_", "/"));
  return digest(Uint8Array.from(raw, c => c.charCodeAt(0)));
}

export function allowedOrigin(origins: string) {
  const allowed = new Set(origins.split(",").map(item => item.trim()));
  return (origin: string | null) => origin === null || (origin !== "null" && allowed.has(origin));
}

async function body(request: Request, max: number) {
  if (!request.body) return;
  const length = Number(request.headers.get("content-length"));
  if (length > max) return;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      void reader.cancel();
      return;
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

export function createHandler(store: RelayStore, accepts: (origin: string | null) => boolean, wake: (mailbox: string) => void) {
  return async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);
    const { method } = request;
    const origin = request.headers.get("origin");
    const headers = new Headers({ "Cache-Control": "no-store", "Vary": "Origin", "X-Content-Type-Options": "nosniff" });
    const empty = (status: number) => new Response(null, { status, headers });
    if (!accepts(origin)) return empty(403);
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    if (method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Pica-Expires-At");
      headers.set("Access-Control-Max-Age", "600");
      return empty(204);
    }
    if (pathname === "/health" && method === "GET") return Response.json({ ok: true }, { headers });
    const route = /^\/v1\/(messages|objects)(?:\/([^/]+))?$/.exec(pathname);
    if (!route) return empty(404);
    const collection = route[1] as Collection;
    const id = route[2];
    if (id && !token.test(id)) return empty(400);
    if (method === "POST" && id) {
      if (request.headers.get("content-type") !== "application/octet-stream") return empty(415);
      const data = await body(request, limits[collection]);
      if (!data) return empty(413);
      if (data.length <= (collection === "messages" ? 49 : 16)) return empty(400);
      const key = { collection, mailbox: id, id: await digest(data) };
      const now = Date.now();
      const until = Number(request.headers.get("x-pica-expires-at") ?? now + TTL);
      if (!Number.isSafeInteger(until) || until <= now) return empty(400);
      if (!await store.put(key, data, Math.min(until, now + TTL))) return empty(429);
      if (collection === "messages") wake(id);
      return Response.json({ id: key.id }, { headers });
    }
    const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
    const mailbox = bearer && await address(bearer[1]!);
    if (!mailbox) return empty(401);
    if (method === "GET" && collection === "messages" && !id) {
      const after = Number(searchParams.get("after") ?? 0);
      if (!Number.isSafeInteger(after) || after < 0) return empty(400);
      return Response.json(await store.list(mailbox, after), { headers });
    }
    if (!id) return empty(404);
    const key = { collection, mailbox, id };
    if (method === "DELETE") return empty(await store.remove(key) ? 204 : 404);
    if (method !== "GET") return empty(405);
    const data = await store.read(key);
    if (!data) return empty(404);
    headers.set("Content-Type", "application/octet-stream");
    return new Response(data, { headers });
  };
}
