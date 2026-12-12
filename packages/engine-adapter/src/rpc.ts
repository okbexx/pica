import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { extname } from "node:path";
import { parseAttachmentUuid, resolveAttachmentPathById } from "t3/attachmentStore.ts";
import { ServerConfig } from "t3/config.ts";
import { timingSafeEqual } from "node:crypto";
import { AuthStandardClientScopes, LocalWsRpcGroup, PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import * as RpcAuthorization from "t3/auth/RpcAuthorization.ts";
import { withTerminalOutputWindow } from "t3/terminal/OutputProtocol.ts";
import { ATTACHMENT_UPLOAD_ROUTE_PREFIX, storeAttachmentUpload, validateAttachmentUploadToken } from "t3/assets/AttachmentUpload.ts";
import * as Ws from "t3/ws.ts";
import { McpSessionRegistry } from "t3/mcp/McpSessionRegistry.ts";
import { McpProviderSessions } from "@t3tools/provider-core/server/McpProviderSessions";

export function localRpc(token: string) {
  const expected = Buffer.from(`Bearer ${token}`);
  function authorized(request: HttpServerRequest.HttpServerRequest) {
    const header = Buffer.from(request.headers.authorization ?? "");
    return header.length === expected.length && timingSafeEqual(expected, header);
  }
  const upload = HttpRouter.add("POST", `${ATTACHMENT_UPLOAD_ROUTE_PREFIX}/*`, Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (!authorized(request)) return HttpServerResponse.empty({ status: 401 });
    const url = HttpServerRequest.toURL(request);
    if (Option.isNone(url)) return HttpServerResponse.empty({ status: 400 });
    const claim = url.value.pathname.slice(ATTACHMENT_UPLOAD_ROUTE_PREFIX.length + 1);
    const claims = claim ? yield* validateAttachmentUploadToken(claim) : null;
    if (!claims) return HttpServerResponse.empty({ status: 403 });
    if (Number(request.headers["content-length"]) !== claims.sizeBytes) return HttpServerResponse.empty({ status: 400 });
    const body = yield* Stream.toPull(request.stream);
    const result = yield* storeAttachmentUpload(claims, Stream.fromPull(Effect.succeed(body)));
    return HttpServerResponse.empty({ status: result.ok ? 204 : result.status });
  }));
  // 只按引擎签发的附件标识取回图片。路径、文件句柄和认证头始终保留在宿主侧。
  const image = HttpRouter.add("GET", "/api/attachments/image/*", Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (!authorized(request)) return HttpServerResponse.empty({ status: 401 });
    const url = HttpServerRequest.toURL(request);
    const attachmentId = Option.isSome(url) ? url.value.pathname.slice("/api/attachments/image/".length) : "";
    const { attachmentsDir } = yield* ServerConfig;
    const file = parseAttachmentUuid(attachmentId) && resolveAttachmentPathById({ attachmentsDir, attachmentId });
    const types = new Map([[".png", "image/png"], [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"],
      [".webp", "image/webp"], [".gif", "image/gif"]]);
    const contentType = file && types.get(extname(file));
    if (!file || !contentType) return HttpServerResponse.empty({ status: 404 });
    return yield* Effect.tryPromise(async () => {
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) {
          return HttpServerResponse.empty({ status: 404 });
        }
        return HttpServerResponse.uint8Array(await handle.readFile(), { contentType, headers: { "cache-control": "no-store" } });
      } finally { await handle.close(); }
    }).pipe(Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 404 })));
  }));
  const socket = HttpRouter.add("GET", "/ws", Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (!authorized(request)) {
      return HttpServerResponse.empty({ status: 401 });
    }
    const url = HttpServerRequest.toURL(request);
    if (Option.isNone(url) || !Ws.hasCompatibleOrchestrationProtocol(url.value)) {
      return HttpServerResponse.empty({ status: 426 });
    }
    const { protocol, httpEffect } = yield* RpcServer.makeProtocolWithHttpEffectWebsocket;
    yield* RpcServer.make(LocalWsRpcGroup, { disableFatalDefects: true, disableTracing: true }).pipe(
      Effect.provideService(RpcServer.Protocol, withTerminalOutputWindow(protocol)),
      Effect.forkScoped,
    );
    return yield* httpEffect;
  }).pipe(Effect.provide(Layer.mergeAll(Ws.layer, RpcSerialization.layerJson,
    RpcAuthorization.layer(AuthStandardClientScopes)))));
  // 独立 Pi 扩展只能以本次会话的原生凭据领取当前回合资料，不能指定项目或线程。
  const piContext = HttpRouter.add("POST", "/provider/pi/context", Effect.gen(function* () {
    const { headers } = yield* HttpServerRequest.HttpServerRequest;
    const bearer = headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!bearer || headers.origin || headers["sec-fetch-site"]) return HttpServerResponse.empty({ status: 401 });
    const caller = yield* (yield* McpSessionRegistry).resolve(bearer);
    if (!caller) return HttpServerResponse.empty({ status: 401 });
    const context = (yield* McpProviderSessions).takePiContext(caller.thread.providerSessionId);
    return context
      ? HttpServerResponse.jsonUnsafe(context, { headers: { "cache-control": "no-store" } })
      : HttpServerResponse.empty({ status: 204 });
  }));
  return Layer.mergeAll(socket, upload, image, piContext);
}
