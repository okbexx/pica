import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import { MinimumLogLevel } from "effect/References";
import { prepareDirectory } from "./paths.ts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { openProductStore } from "@pica/product-store";
import { DEFAULT_SIGNAL_EXPORT } from "@t3tools/shared/observability";
import * as OtelEnvironment from "@t3tools/shared/otelEnvironment";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter, HttpServer } from "effect/http";
import * as ServerConfig from "t3/config.ts";
import { ServerActivation } from "t3/serverActivation.ts";
import { acquireServerOwnership } from "t3/serverOwnership.ts";
import { makePersistedServerRuntimeState } from "t3/serverRuntimeState.ts";
import * as ProcessRunner from "t3/processRunner.ts";
import { engine, mcp } from "./composition.ts";
import { projectEvents, start } from "./lifecycle.ts";
import { productRpc } from "./product-router.ts";
import { productMcp } from "./product-mcp.ts";
import { localRpc } from "./rpc.ts";

interface Options {
  readonly directory: string;
  readonly port: number;
  readonly token: string;
  readonly relayUrl?: string;
  readonly key?: Uint8Array | undefined;
}

const daemon = ({ directory, port, token, key, relayUrl = "" }: Options) => Effect.gen(function* () {
  const paths = yield* ServerConfig.deriveServerPaths(prepareDirectory(directory), undefined);
  const owner = yield* acquireServerOwnership(paths.serverRuntimeStatePath);
  yield* ServerConfig.ensureServerDirectories(paths);
  const product = yield* Effect.acquireRelease(Effect.sync(() => openProductStore(paths.stateDir)),
    (db) => Effect.sync(() => db.close()));
  const config = ServerConfig.make({
    ...paths, baseDir: paths.stateDir, host: "127.0.0.1", port, cwd: process.cwd(),
    mode: "desktop", noBrowser: true, startupPresentation: "headless", staticDir: undefined,
    devUrl: undefined, devAllowedOrigins: [], desktopBootstrapToken: undefined,
    autoBootstrapProjectFromCwd: false, logWebSocketEvents: false,
    logLevel: "Warn", traceMinLevel: "Warn", traceTimingEnabled: false,
    traceBatchWindowMs: 200, traceMaxBytes: 10 * 1024 * 1024, traceMaxFiles: 10,
    otlpTracesUrl: undefined, otlpMetricsUrl: undefined, otlpLogsUrl: undefined,
    otlpTracesExport: DEFAULT_SIGNAL_EXPORT, otlpMetricsExport: DEFAULT_SIGNAL_EXPORT,
    otlpLogsExport: DEFAULT_SIGNAL_EXPORT, otelEnvironment: OtelEnvironment.none,
  });
  const activation = yield* Deferred.make<void>();
  const server = HttpRouter.serve(Layer.mergeAll(localRpc(token), productRpc(product, token, relayUrl), mcp, productMcp(product)), { disableLogger: true }).pipe(
    Layer.provide(Layer.effectDiscard(start(product, activation))),
    Layer.provideMerge(engine(product, port, key)),
    Layer.provide(Layer.succeed(ServerActivation, Deferred.await(activation))),
    Layer.provide(ServerConfig.layer(config)),
  );
  yield* Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer;
    if (!("port" in address)) return yield* Effect.die(new Error("缺少回环监听端口。"));
    yield* owner.publish(yield* makePersistedServerRuntimeState({ config, port: address.port }));
    const ready = { type: "ready", port: address.port };
    if (process.send) process.send({ ...ready, token });
    else process.stdout.write(JSON.stringify(ready) + "\n");
    yield* projectEvents(product);
  }).pipe(Effect.provide(server));
});

export async function run(options: Options) {
  const abort = new AbortController();
  const stop = () => abort.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.once("disconnect", stop);
  try {
    const exit = await Effect.runPromiseExit(daemon(options).pipe(
      Effect.provideService(MinimumLogLevel, "Warn"),
      Effect.scoped, Effect.provide(ProcessRunner.layer), Effect.provide(NodeServices.layer),
    ), { signal: abort.signal });
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      throw Cause.squash(exit.cause);
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    process.off("disconnect", stop);
    if (process.connected) process.disconnect?.();
  }
}
