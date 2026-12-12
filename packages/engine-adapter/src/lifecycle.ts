import type { ProductStore } from "@pica/product-store";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as EffectWorker from "t3/orchestration-v2/EffectWorker.ts";
import { LegacyV1ThreadImporter } from "t3/orchestration-v2/legacy/LegacyV1ThreadImporter.ts";
import { OrchestratorV2 } from "t3/orchestration-v2/Orchestrator.ts";
import { ProjectStoreV2 } from "t3/orchestration-v2/ProjectStore.ts";
import { ProviderRuntimeRecoveryService } from "t3/orchestration-v2/ProviderRuntimeRecoveryService.ts";
import { ProviderSessionManagerV2 } from "t3/orchestration-v2/ProviderSessionManager.ts";
import { OrchestrationEventStore } from "t3/persistence/OrchestrationEventStore.ts";
import { autoPullProjects, runOrderedV2StartupPhases } from "t3/serverRuntimeStartup.ts";
import { ServerSettingsService } from "t3/serverSettings.ts";

export const start = (store: ProductStore, activation: Deferred.Deferred<void>) => Effect.gen(function* () {
  const legacy = yield* LegacyV1ThreadImporter;
  const recovery = yield* ProviderRuntimeRecoveryService;
  const orchestrator = yield* OrchestratorV2;
  const sessions = yield* ProviderSessionManagerV2;
  const settings = yield* ServerSettingsService;
  const projects = yield* ProjectStoreV2;
  const events = yield* OrchestrationEventStore;
  yield* settings.start;
  // 作用域逆序退出。先停 Worker，再关会话并核对还没结束的运行，最后释放数据库。
  yield* Effect.addFinalizer(() => recovery.prepareForShutdown.pipe(
    Effect.ensuring(sessions.shutdown),
    Effect.andThen(recovery.reconcile("shutdown")),
    Effect.orDie,
  ));
  yield* runOrderedV2StartupPhases({
    importLegacyShells: legacy.reconcileShells,
    recover: recovery.recover,
    recoverDelegatedTasks: orchestrator.recoverDelegatedTasks,
    startEffectWorker: Effect.forkScoped(EffectWorker.runDaemon).pipe(Effect.asVoid),
    autoBootstrap: Effect.gen(function* () {
      yield* Deferred.succeed(activation, undefined);
      yield* Effect.forkScoped(legacy.importPendingTranscripts);
      const loaded = yield* projects.listShells();
      yield* Effect.forkScoped(autoPullProjects(loaded, yield* settings.getSettings));
    }),
  });
  // 先补齐持久化游标，再用上游带重放的实时流接住两次读取之间的提交。
  const throughSequence = yield* events.latestApplicationSequence;
  yield* events.readApplicationEvents({ afterSequence: store.getLastEventSeq(), throughSequence }).pipe(
    Stream.grouped(256), Stream.runForEach((batch) => Effect.sync(() => store.consumeEvents(batch))),
  );
});

export const projectEvents = (store: ProductStore) => Effect.gen(function* () {
  const events = yield* OrchestrationEventStore;
  yield* events.streamApplicationEvents({ afterSequence: store.getLastEventSeq() }).pipe(
    Stream.groupedWithin(256, "50 millis"),
    Stream.runForEach((batch) => Effect.sync(() => store.consumeEvents(batch))),
  );
});
