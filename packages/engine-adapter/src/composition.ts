import * as Keybindings from "t3/keybindings.ts";
import * as WorkspaceFileSystem from "t3/workspace/WorkspaceFileSystem.ts";
import * as WorkspaceEntries from "t3/workspace/WorkspaceEntries.ts";
import * as PreviewManager from "t3/preview/Manager.ts";
import * as PullRequestReviewGuideService from "t3/pullRequest/PullRequestReviewGuideService.ts";
import * as PullRequestReviewGuides from "t3/persistence/PullRequestReviewGuides.ts";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as PullRequestSyncReactor from "t3/orchestration-v2/PullRequestSyncReactor.ts";
import * as PullRequestWatchReactor from "t3/orchestration-v2/PullRequestWatchReactor.ts";
import * as DelegatedTaskQuestionReactor from "t3/orchestration-v2/DelegatedTaskQuestionReactor.ts";
import * as NodeHttp from "node:http";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { type RepositoryIdentity } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { FetchHttpClient } from "effect/http";
import * as BackgroundPolicy from "t3/background/BackgroundPolicy.ts";
import * as HostPowerMonitor from "t3/background/HostPowerMonitor.ts";
import * as ServerConfig from "t3/config.ts";
import { guardHttpResponseWriteErrors } from "t3/httpResponseErrorGuard.ts";
import * as AgentScopeLive from "t3/process/agentScope.ts";
import * as NodePtyAdapter from "t3/terminal/NodePtyAdapter.ts";
import * as PullRequestProviderRegistry from "t3/pullRequest/PullRequestProviderRegistry.ts";
import * as PullRequestService from "t3/pullRequest/PullRequestService.ts";
import * as SqlitePersistence from "t3/persistence/Sqlite.ts";
import * as PullRequestFilesViewed from "t3/persistence/PullRequestFilesViewed.ts";
import * as ModelManifest from "t3/provider/ModelManifest.ts";
import * as ResetCreditCoordinator from "t3/provider/resetCreditCoordinator.ts";
import * as ProviderLatestVersions from "@t3tools/provider-core/server/ProviderLatestVersions";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as OpenCodeRuntime from "@t3tools/provider-opencode/server/OpenCodeRuntime";
import * as OpenCodeServerLedger from "@t3tools/provider-opencode/server/OpenCodeServerLedger";
import * as ProviderHostLive from "t3/provider/ProviderHostLive.ts";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as CheckpointDiffQuery from "t3/checkpointing/CheckpointDiffQuery.ts";
import * as CheckpointStore from "t3/checkpointing/CheckpointStore.ts";
import * as SourceControlBuiltInDrivers from "t3/sourceControl/builtInDrivers.ts";
import * as TextGeneration from "t3/textGeneration/TextGeneration.ts";
import * as ProviderInstanceRegistryHydration from "t3/provider/ProviderInstanceRegistryHydration.ts";
import * as ProjectSettingsOverrideSweep from "t3/provider/ProjectSettingsOverrideSweep.ts";
import * as TerminalManager from "t3/terminal/Manager.ts";
import * as McpHttpServer from "t3/mcp/McpHttpServer.ts";
import * as McpSessionRegistry from "t3/mcp/McpSessionRegistry.ts";
import * as PreviewAutomationBroker from "t3/mcp/PreviewAutomationBroker.ts";
import * as PortScanner from "t3/preview/PortScanner.ts";
import * as PreviewBrowser from "t3/preview/PreviewBrowser.ts";
import * as ProcessRunner from "t3/processRunner.ts";
import * as GitManager from "t3/git/GitManager.ts";
import * as ServerSettings from "t3/serverSettings.ts";
import * as ProjectEnrichmentService from "t3/project/ProjectEnrichmentService.ts";
import * as AntigravityInstallation from "t3/provider/AntigravityInstallation.ts";
import * as CodexInstallation from "t3/provider/CodexInstallation.ts";
import * as ProviderInstanceRegistry from "t3/provider/ProviderInstanceRegistry.ts";
import * as ProviderAdapterRegistry from "t3/orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderRegistry from "t3/provider/ProviderRegistry.ts";
import * as ProviderUsageLimitsIngestion from "t3/provider/ProviderUsageLimitsIngestion.ts";
import * as UsageLimitSources from "t3/usage/UsageLimitSources.ts";
import * as ProjectFaviconResolver from "t3/project/ProjectFaviconResolver.ts";
import * as T3ProjectFileLoader from "t3/project/T3ProjectFileLoader.ts";
import * as RepositoryIdentityResolver from "t3/project/RepositoryIdentityResolver.ts";
import * as WorkspacePaths from "t3/workspace/WorkspacePaths.ts";
import * as GitVcsDriver from "t3/vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "t3/vcs/VcsDriverRegistry.ts";
import * as VcsProjectConfig from "t3/vcs/VcsProjectConfig.ts";
import * as VcsProcess from "t3/vcs/VcsProcess.ts";
import * as VcsProvisioningService from "t3/vcs/VcsProvisioningService.ts";
import * as VcsStatusBroadcaster from "t3/vcs/VcsStatusBroadcaster.ts";
import * as ProjectCloneTracker from "t3/project/ProjectCloneTracker.ts";
import * as GitWorkflowService from "t3/git/GitWorkflowService.ts";
import * as ReviewService from "t3/review/ReviewService.ts";
import * as SourceControlProviderRegistry from "t3/sourceControl/SourceControlProviderRegistry.ts";
import * as PullRequestReadCache from "t3/pullRequest/PullRequestReadCache.ts";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import * as SourceControlRepositoryService from "t3/sourceControl/SourceControlRepositoryService.ts";
import * as WorktreeSetupTracker from "t3/project/WorktreeSetupTracker.ts";
import * as ServerEnvironment from "t3/environment/ServerEnvironment.ts";
import * as SecureStore from "./secure-store.ts";
import * as RuntimeLayer from "t3/orchestration-v2/runtimeLayer.ts";
import * as ProjectStore from "t3/orchestration-v2/ProjectStore.ts";
import * as ThreadSearch from "t3/orchestration-v2/ThreadSearch.ts";
import * as ResourceCleanupService from "t3/orchestration-v2/ResourceCleanupService.ts";
import * as ThreadSettlementService from "t3/orchestration-v2/ThreadSettlementService.ts";
import * as ThreadPullRequestService from "t3/orchestration-v2/ThreadPullRequestService.ts";
import * as RunFinalizationService from "t3/orchestration-v2/RunFinalizationService.ts";
import * as ProjectionStoreV2 from "t3/orchestration-v2/ProjectionStore.ts";
import { ProjectTurnContext } from "t3/orchestration-v2/RunExecutionService.ts";
import { ScheduledDispatchObserver } from "t3/scheduledTasks/ScheduledTaskService.ts";
import type { ProductStore } from "@pica/product-store";
import { projectTurnContext } from "./product-skills.ts";
import { BUILT_IN_DRIVERS } from "t3/provider/builtInDrivers.ts";
import { withCli } from "./provider-auth.ts";
import { gatewayDriver } from "./gateway.ts";

// 数据库和驱动所有者共用一个 Layer 实例，确保服务缓存、事件总线和会话注册表唯一。
const layerPersistence = Layer.unwrap(Effect.gen(function* () {
  const { dbPath } = yield* ServerConfig.ServerConfig;
  return SqlitePersistence.layerFromPath(dbPath);
}));
const layerProviderEventLoggers = Layer.succeed(
  ProviderEventLoggers.ProviderEventLoggers,
  ProviderEventLoggers.NoOpProviderEventLoggers,
);
const layerPtyAdapter = NodePtyAdapter.layer;

const layerServerSettings = ServerSettings.layer.pipe(
  Layer.provideMerge(layerPersistence),
);

const layerBackground = BackgroundPolicy.layer.pipe(
  Layer.provide(HostPowerMonitor.layer),
  Layer.provideMerge(layerServerSettings),
);

const layerVcsDriverRegistry = VcsDriverRegistry.layer.pipe(Layer.provide(VcsProjectConfig.layer));

const layerSourceControlProviderRegistry = SourceControlProviderRegistry.layer.pipe(
  Layer.provideMerge(SourceControlBuiltInDrivers.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerVcsDriverRegistry),
);

const layerRepositoryIdentityResolver = Layer.effect(
  RepositoryIdentityResolver.RepositoryIdentityResolver,
  Effect.gen(function* () {
    const registry = yield* SourceControlProviderRegistry.SourceControlProviderRegistry;
    return yield* RepositoryIdentityResolver.make({

      refine: Effect.fn(function* (identity: RepositoryIdentity) {
        for (const kind of SourceControlBuiltInDrivers.BUILT_IN_SOURCE_CONTROL_DRIVERS.map(
          (driver) => driver.kind,
        )) {
          const provider = yield* registry.get(kind);
          if (provider.refineRepositoryIdentity === undefined) continue;
          const refined = yield* provider.refineRepositoryIdentity({
            identity,
            resolveContext: (input) =>
              registry.resolveHandle(input).pipe(Effect.map((handle) => handle.context)),
          });
          if (refined !== identity) return refined;
        }
        return identity;
      }),
    });
  }),
).pipe(Layer.provide(layerSourceControlProviderRegistry), Layer.provide(ProcessRunner.layer));

const layerPullRequestService = PullRequestService.layer.pipe(
  Layer.provide(PullRequestProviderRegistry.layer),

  Layer.provide(PullRequestFilesViewed.layer),
  Layer.provide(PullRequestReadCache.layer),
  Layer.provide(layerSourceControlProviderRegistry),
  Layer.provide(SourceControlRateLimit.layer),
);

const layerGitManager = GitManager.layer.pipe(

  Layer.provide(Layer.merge(ProjectionStoreV2.layer, ProjectStore.layer)),
  Layer.provideMerge(RuntimeLayer.layerProjectSetupScriptRunner),
  Layer.provideMerge(WorktreeSetupTracker.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerSourceControlProviderRegistry),
  Layer.provideMerge(TextGeneration.layer.pipe(Layer.provide(layerSourceControlProviderRegistry))),
);

const layerGit = Layer.empty.pipe(
  Layer.provideMerge(layerGitManager),
  Layer.provideMerge(GitVcsDriver.layer),
);

const layerGitWorkflow = GitWorkflowService.layer.pipe(
  Layer.provideMerge(layerVcsDriverRegistry),
  Layer.provideMerge(layerGit),
);

const layerSourceControlRepositoryService = SourceControlRepositoryService.layer.pipe(
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerSourceControlProviderRegistry),
);

const layerProjectCloneTracker = ProjectCloneTracker.layer.pipe(
  Layer.provide(layerSourceControlRepositoryService),
);

const layerReview = ReviewService.layer.pipe(
  Layer.provide(ProjectStore.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerVcsDriverRegistry),
);

const layerVcs = Layer.empty.pipe(
  Layer.provideMerge(VcsProjectConfig.layer),
  Layer.provideMerge(layerVcsDriverRegistry),
  Layer.provideMerge(VcsProvisioningService.layer.pipe(Layer.provide(layerVcsDriverRegistry))),
  Layer.provideMerge(layerGitWorkflow),
  Layer.provideMerge(layerReview),
  Layer.provideMerge(layerSourceControlRepositoryService),
  Layer.provideMerge(layerProjectCloneTracker),
  Layer.provideMerge(
    VcsStatusBroadcaster.layer.pipe(
      Layer.provide(layerGitWorkflow),

      Layer.provide(
        VcsStatusBroadcaster.layerAutoPullPolicy.pipe(Layer.provide(ProjectStore.layer)),
      ),
    ),
  ),
);

const layerCheckpointStore = CheckpointStore.layer.pipe(Layer.provide(layerVcsDriverRegistry));

const layerPortScanner = PortScanner.layer.pipe(Layer.provide(ProcessRunner.layer));

const layerTerminal = TerminalManager.layer.pipe(
  Layer.provide(layerPtyAdapter),
  Layer.provide(layerPortScanner),
);

const layerProjectFaviconResolver = ProjectFaviconResolver.layer.pipe(
  Layer.provide(WorkspacePaths.layer),
  Layer.provide(T3ProjectFileLoader.layer),
);
const layerOrchestrationV2Runtime = RuntimeLayer.layerProduction.pipe(
  Layer.provide(layerCheckpointStore),
  Layer.provide(layerGitWorkflow),
  Layer.provide(ResourceCleanupService.layer),
  Layer.provide(
    RunFinalizationService.layerObserver.pipe(
      Layer.provide(ProjectionStoreV2.layer),
      Layer.provide(layerPullRequestService),
      Layer.provide(RuntimeLayer.layerProjectService),
    ),
  ),
);

const layerOrchestrationApplication = CheckpointDiffQuery.layer.pipe(
  Layer.provideMerge(layerCheckpointStore),
  Layer.provideMerge(layerOrchestrationV2Runtime),
);

const layerThreadSettlementWorker = Layer.effectDiscard(
  ThreadSettlementService.make.pipe(Effect.flatMap((service) => service.start())),
).pipe(Layer.provide(layerPullRequestService), Layer.provide(ProjectionStoreV2.layer));

const layerThreadPullRequestWorker = Layer.effectDiscard(
  ThreadPullRequestService.make.pipe(Effect.flatMap((service) => service.start())),
).pipe(Layer.provide(layerPullRequestService));
const layerProviderInstallationRefresh = Layer.effectDiscard(
  Effect.gen(function* () {
    const antigravity = yield* AntigravityInstallation.AntigravityInstallation;
    const codex = yield* CodexInstallation.CodexInstallation;
    const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    yield* Stream.merge(
      antigravity.changes.pipe(
        Stream.changesWith((a, b) => a.installedVersion === b.installedVersion),
        Stream.drop(1),
      ),
      codex.changes.pipe(
        Stream.changesWith((a, b) => a.installedVersion === b.installedVersion),
        Stream.drop(1),
      ),
    ).pipe(
      Stream.runForEach((state) =>
        instances.listInstances.pipe(
          Effect.flatMap((entries) =>
            Effect.forEach(
              entries.filter((instance) => instance.driverKind === state.driver),
              (instance) => providers.refreshInstance(instance.instanceId),
              { discard: true },
            ),
          ),
        ),
      ),
      Effect.forkScoped,
    );
  }),
);

const layerCore = Layer.mergeAll(
  layerPullRequestService,
  layerThreadSettlementWorker,
  layerThreadPullRequestWorker,
  Layer.effectDiscard(
    Effect.gen(function* () {
      const service = yield* PullRequestSyncReactor.PullRequestSyncReactor;
      yield* service.start();
    }),
  ).pipe(
    Layer.provideMerge(PullRequestSyncReactor.layer),
    Layer.provide(layerPullRequestService),
    Layer.provide(ProjectionStoreV2.layer),
  ),
  Layer.effectDiscard(
    Effect.gen(function* () {
      const service = yield* PullRequestWatchReactor.PullRequestWatchReactor;
      yield* service.start();
    }),
  ).pipe(
    Layer.provide(PullRequestWatchReactor.layer),
    Layer.provide(layerPullRequestService),
    Layer.provide(ProjectionStoreV2.layer),
  ),
  Layer.effectDiscard(
    Effect.gen(function* () {
      const service = yield* DelegatedTaskQuestionReactor.DelegatedTaskQuestionReactor;
      yield* service.start();
    }),
  ).pipe(Layer.provide(DelegatedTaskQuestionReactor.layer), Layer.provide(ProjectionStoreV2.layer)),

  ProviderUsageLimitsIngestion.layer,
  layerProviderInstallationRefresh,
  Layer.effectDiscard(ProjectSettingsOverrideSweep.sweep),
).pipe(

  Layer.provideMerge(layerOrchestrationApplication),
  Layer.provideMerge(RuntimeLayer.layerEventInfrastructure),
  Layer.provideMerge(Layer.merge(ProjectStore.layer, ThreadSearch.layer)),
  Layer.provideMerge(layerServerSettings),
  Layer.provideMerge(layerSourceControlProviderRegistry),
  Layer.provideMerge(layerGit),
  Layer.provideMerge(layerVcs),
  Layer.provideMerge(layerTerminal),
  Layer.provideMerge(layerPortScanner),
  Layer.provideMerge(layerPersistence),
  Layer.provideMerge(UsageLimitSources.layer),
  Layer.provideMerge(ProviderRegistry.layer),
  Layer.provideMerge(Layer.unwrap(Effect.map(ProjectionStoreV2.ProjectionStoreV2, (projections) =>
    ProviderInstanceRegistryHydration.layer([...BUILT_IN_DRIVERS.map(withCli), gatewayDriver(projections)]),
  )).pipe(Layer.provide(ProjectionStoreV2.layer))),
  Layer.provideMerge(
    Layer.mergeAll(
      AntigravityInstallation.AntigravityInstallation.layer,
      CodexInstallation.CodexInstallation.layer,
    ),
  ),
);
const layerRuntimeCoreDependencies = layerCore.pipe(
  Layer.provideMerge(layerPtyAdapter),
  Layer.provideMerge(AcpRegistrySupport.layerFromHost.pipe(Layer.provide(ProviderHostLive.layer))),
  Layer.provideMerge(
    Layer.mergeAll(
      layerProviderEventLoggers,
      ModelManifest.layerModelCatalog.pipe(Layer.provideMerge(ModelManifest.layer)),
      ResetCreditCoordinator.layer,
      ProviderLatestVersions.layer,
      McpProviderSessions.layer,
    ),
  ),
  Layer.provideMerge(
    OpenCodeRuntime.layer.pipe(
      Layer.provide(
        Layer.unwrap(
          Effect.gen(function* () {
            const config = yield* ServerConfig.ServerConfig;
            return OpenCodeServerLedger.layer({ stateDir: config.stateDir });
          }),
        ),
      ),
    ),
  ),
  Layer.provideMerge(WorkspaceFileSystem.layer.pipe(
    Layer.provideMerge(WorkspaceEntries.layer), Layer.provideMerge(WorkspacePaths.layer),
  )),
  Layer.provideMerge(Layer.effectDiscard(Effect.flatMap(Keybindings.Keybindings, (bindings) => bindings.start))
    .pipe(Layer.provideMerge(Keybindings.layer))),
  Layer.provideMerge(PreviewManager.layer),
  Layer.provideMerge(ProjectEnrichmentService.layer),
  Layer.provideMerge(layerRepositoryIdentityResolver),

  Layer.provideMerge(layerProjectFaviconResolver),
  Layer.provideMerge(ServerEnvironment.layer),
  Layer.provideMerge(layerBackground),
);

// 监听地址由操作系统分配。MCP 注册表从真实监听器读取实际端口。
export const engine = (store: ProductStore, port: number, key?: Uint8Array) => layerRuntimeCoreDependencies.pipe(
  Layer.provide(Layer.succeed(ProjectTurnContext, projectTurnContext(store))),
  Layer.provide(Layer.succeed(ScheduledDispatchObserver,
    (entry) => store.project(entry.projectId).recordDispatch(entry))),
  // 在所有消费者的外层只装配一次，设置、驱动和 MCP 共用同一把目录密钥。
  Layer.provideMerge(key ? SecureStore.layerWithKey(key) : SecureStore.layer),
  Layer.provideMerge(McpSessionRegistry.layer.pipe(Layer.provide(ServerEnvironment.layer))),
  Layer.provideMerge(NodeHttpServer.layer(() => guardHttpResponseWriteErrors(NodeHttp.createServer()), {
    host: "127.0.0.1", port, gracefulShutdownTimeout: 0,
  })),
  Layer.provideMerge(FetchHttpClient.layer),
  Layer.provideMerge(VcsProcess.layer),
  Layer.provideMerge(AgentScopeLive.layer),
  Layer.provideMerge(ProcessRunner.layer),
  Layer.provideMerge(NodeServices.layer),
);

export const mcp = McpHttpServer.layer.pipe(
  Layer.provide(ProviderAdapterRegistry.layerFromProviderInstanceRegistry),
  Layer.provide(PullRequestReviewGuideService.layer.pipe(Layer.provide(PullRequestReviewGuides.layer))),
  Layer.provide(layerPullRequestService),
  Layer.provide(PreviewBrowser.layer),
  Layer.provide(PreviewAutomationBroker.layer),
);
