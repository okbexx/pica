import { createServer, type IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { openStore } from "./storage.ts";
import { address, allowedOrigin, createHandler } from "./transport.ts";

export interface RelayOptions { directory: string; origins?: string }

function requestFor(req: IncomingMessage) {
  const headers = new Headers();
  for (const name of ["origin", "authorization", "content-type", "content-length", "x-pica-expires-at"]) {
    const value = req.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }
  const init: RequestInit & { duplex?: "half" } = { method: req.method!, headers };
  if (req.method === "POST") {
    init.body = Readable.toWeb(req) as ReadableStream<Uint8Array<ArrayBuffer>>;
    init.duplex = "half";
  }
  return new Request(`http://localhost${req.url}`, init);
}

export function createRelay(options: RelayOptions) {
  const store = openStore(options.directory);
  const accepts = allowedOrigin(options.origins ?? "https://localhost,capacitor://localhost");
  const sessions = new Map<WebSocket, string>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64, perMessageDeflate: false });
  const handle = createHandler(store, accepts, mailbox => {
    for (const [client, destination] of sessions) {
      if (destination === mailbox && client.readyState === WebSocket.OPEN && client.bufferedAmount === 0) {
        client.send("wake");
      }
    }
  });
  let transfers = 0;
  const server = createServer({ requestTimeout: 60_000, headersTimeout: 10_000 }, async (req, res) => {
    // 约束并发大对象内存，包括尚未读完响应的慢连接。
    if (transfers >= 8) {
      res.writeHead(503, { Connection: "close" }).end();
      return;
    }
    transfers++;
    res.once("close", () => { transfers--; });
    try {
      const response = await handle(requestFor(req));
      const body = await response.arrayBuffer();
      if (!req.complete) res.setHeader("Connection", "close");
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(body));
    } catch {
      res.writeHead(500, { Connection: "close" }).end();
    }
  });
  server.maxConnections = 512;
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/v1/wake" || !accepts(req.headers.origin ?? null)) return socket.destroy();
    wss.handleUpgrade(req, socket, head, client => {
      const timeout = setTimeout(() => client.terminate(), 10_000);
      client.on("error", () => client.terminate());
      client.once("close", () => {
        clearTimeout(timeout);
        sessions.delete(client);
      });
      client.once("message", async (data, binary) => {
        const mailbox = !binary && await address(data.toString());
        if (!mailbox || client.readyState !== WebSocket.OPEN) return client.terminate();
        clearTimeout(timeout);
        sessions.set(client, mailbox);
        client.send("wake");
      });
    });
  });
  const pending = new WeakSet<WebSocket>();
  const ping = setInterval(() => {
    for (const client of sessions.keys()) {
      if (pending.has(client)) {
        client.terminate();
      } else if (client.readyState === WebSocket.OPEN) {
        pending.add(client);
        client.once("pong", () => pending.delete(client));
        client.ping();
      }
    }
  }, 25_000);
  const cleanup = setInterval(store.cleanup, 60_000);
  return {
    server,
    async close() {
      clearInterval(cleanup);
      clearInterval(ping);
      for (const client of wss.clients) client.terminate();
      wss.close();
      await new Promise<void>(resolve => server.close(() => resolve()));
      store.close();
    },
  };
}
