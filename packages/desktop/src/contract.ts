import type { ProductHost, ProductInput, ProductOutput } from '../../engine-adapter/src/product-client.ts';
import type { EngineClient } from '@pica/engine-adapter/client';
import type { PreviewAnnotationSubmissionResult, PreviewSessionSnapshot, PreviewViewportSetting, PreviewZoomFactor, BrowserRecordingFrameRate, ChatAttachment, UploadChatAttachment } from '@t3tools/contracts';
import type { Utc } from 'effect/DateTime';

// 只有这里声明的业务方法可以穿过预载桥。生命周期、原始命令和宿主凭据留在主进程。
export const commands = [
  'getConfig', 'refreshProviders', 'getSettings', 'updateSettings', 'upsertKeybinding', 'removeKeybinding',
  'createProject', 'updateProject', 'deleteProject', 'searchEntries', 'searchContents', 'listEntries', 'readFile',
  'launchThread', 'getThreadProjection', 'getArchivedShellSnapshot', 'getTurnItem', 'searchThreads', 'searchThread',
  'archiveThread', 'unarchiveThread', 'deleteThread', 'visitThread', 'markThreadUnread', 'pinThread', 'unpinThread',
  'settleThread', 'unsettleThread', 'updateThreadMetadata', 'setThreadRuntimeMode', 'setThreadInteractionMode',
  'composeMessage', 'startThreadTurn', 'interruptThreadTurn', 'stopThreadSession', 'forkThreadFromRun', 'mergeThreadBack',
  'summarizeToThread', 'resumeThreadQueue', 'reorderQueuedRun', 'promoteQueuedRun', 'cancelQueuedRun',
  'retryWorkspacePreparation', 'editQueuedRun', 'persistChatAttachments', 'getAttachmentImage', 'deleteAttachment', 'respondToThreadApproval',
  'respondToThreadUserInput', 'dismissThreadUserInput', 'answerSecret', 'stopWorkflow', 'getWorkflowScript',
  'getTurnDiff', 'getFullThreadDiff', 'getDiffPreview', 'getDiffFileContents', 'revertThreadCheckpoint',
  'listRefs', 'createRef', 'switchRef', 'initGit', 'pull', 'refreshStatus', 'createWorktree', 'removeWorktree',
  'cancelWorktreeSetup', 'resolvePullRequest', 'preparePullRequestThread', 'linkThreadPullRequest',
  'watchThreadPullRequest', 'unlinkThreadPullRequest', 'listPullRequests', 'pullRequestDetail', 'pullRequestChecks',
  'pullRequestActivity', 'pullRequestDiffFileContents', 'pullRequestComment', 'pullRequestRunAction',
  'openTerminal', 'writeTerminal', 'resizeTerminal', 'clearTerminal', 'restartTerminal', 'closeTerminal',
  'listScheduledTasks', 'upsertScheduledTask', 'setScheduledTaskEnabled', 'deleteScheduledTask', 'runScheduledTaskNow',
  'listPreviews',
] as const satisfies readonly (keyof EngineClient)[];
export const streams = [
  'watchShell', 'watchThread', 'watchConfig', 'subscribeArchivedShell', 'subscribeCommandOutput',
  'subscribeScheduledTasks', 'subscribeVcsStatus', 'subscribeWorktreeSetup', 'runStackedAction',
  'attachTerminal', 'observeTerminal', 'subscribeTerminalEvents', 'subscribeTerminalMetadata',
  'subscribePreviewEvents', 'subscribeDiscoveredLocalServers',
] as const satisfies readonly (keyof EngineClient)[];
export const previewCommands = ['focus', 'resize', 'navigate', 'back', 'forward', 'reload', 'pick', 'cancelPick', 'capture', 'release', 'show', 'hide',
  'startRecording', 'stopRecording', 'cancelRecording'] as const;
export const desktopCommands = ['workspaceStatus', 'openExternal', 'chooseDirectory', 'chooseImages', 'chooseAttachments', 'importHistory', 'setConnectorToken', 'notify', 'showWindow', 'quit',
  'systemInfo', 'clearCache', 'exportDiagnostics', 'exportBookHtml', 'copyBookMarkdown', 'licenses', 'exportChromiumLicenses', 'installCli', 'uninstallCli',
  'voiceInfo', 'startVoice', 'stopVoice', 'cancelVoice', 'openProviderDialog'] as const;
export const sandboxCommands = ['open', 'apply', 'decide', 'close'] as const;

// Effect 日期统一传 ISO，标识跨进程为普通字符串，在 RPC 边界按原契约校验。
export type Plain<T> = T extends Utc ? string : T extends { readonly '~effect/Brand': unknown } ? (T extends string ? string : number) : T extends string ? T
  : T extends object ? { [K in keyof T]: Plain<T[K]> } : T;
type Call<F> = F extends (...args: infer I) => Promise<infer R> ? (...args: Plain<I>) => Promise<Plain<R>> : never;
type Listener<T> = (item: T) => void;
export type Cancel = () => void;
type Subscribe<F> = F extends (input: infer I, next: Listener<infer T>, ...rest: infer _R) => unknown
  ? (input: Plain<I>, next: Listener<Plain<T>>, error?: Listener<string>, done?: () => void) => Cancel : never;
export type Bounds = { x: number; y: number; width: number; height: number };
export interface PreviewTarget { threadId: string; tabId: string }
export type FocusInput = {
  threadId: string; projectId?: string; url: string; bounds: Bounds; theme?: 'light' | 'dark' | 'system';
  viewport?: PreviewViewportSetting; zoomFactor?: PreviewZoomFactor; profileId?: string;
};
export type Recording = {
  frameRate: BrowserRecordingFrameRate; showMousePresses: boolean; showKeyPresses: boolean;
  width: number; height: number; startedAt: string;
};
export type Capture = PreviewTarget & {
  dataUrl: string; capturedAt: string; url: string; theme: 'light' | 'dark';
  width: number; height: number; pixelRatio: number; scrollX: number; scrollY: number;
};
export interface PreviewHost {
  focus(input: FocusInput): Promise<Plain<PreviewSessionSnapshot>>;
  resize(input: PreviewTarget & { bounds: Bounds; viewport?: PreviewViewportSetting; zoomFactor?: PreviewZoomFactor }): Promise<void>;
  navigate(input: PreviewTarget & { url: string }): Promise<void>;
  back(input: PreviewTarget): Promise<void>;
  forward(input: PreviewTarget): Promise<void>;
  reload(input: PreviewTarget): Promise<void>;
  pick(input: PreviewTarget & { locale: 'zh-CN' | 'en' }): Promise<PreviewAnnotationSubmissionResult | null>;
  cancelPick(input: PreviewTarget): Promise<void>;
  capture(input: PreviewTarget): Promise<Capture>;
  startRecording(input: PreviewTarget): Promise<Recording>;
  stopRecording(input: PreviewTarget): Promise<{ path: string; sizeBytes: number; durationMs: number } | null>;
  cancelRecording(input: PreviewTarget): Promise<void>;
  release(input: PreviewTarget): Promise<void>;
  show(input: PreviewTarget): Promise<void>;
  hide(input: PreviewTarget): Promise<void>;
}
export type SandboxReview = {
  revision: string; file: string; diff: string; label: string;
  rewind: { before: string; after: string } | null;
};
export type SandboxVerdict = 'accept' | 'reject';
export interface SandboxHost {
  open(input: { bounds: Bounds; locale?: 'zh-CN' | 'en' }): Promise<PreviewTarget & { originalLabel: string; suggestion: string }>;
  apply(input: PreviewTarget & { label?: string }): Promise<SandboxReview>;
  decide(input: PreviewTarget & { revision: string; verdict: SandboxVerdict }): Promise<{ verdict: SandboxVerdict; label: string; decidedAt: string }>;
  close(input: PreviewTarget): Promise<void>;
}
export type CliInfo = { path: string; state: 'installed' | 'conflict' | 'absent'; onPath: boolean };
export type SystemInfo = {
  port: number | null; directory: string; connection: ConnectionState; engineCommit: string;
  electron: string; node: string; version: string; cacheBytes: number;
  databases: { name: string; bytes: number; walBytes: number }[];
  cli: CliInfo;
};
export type VoiceInfo = {
  microphone: string; speech: string; language: string; supported: boolean;
  devices: { deviceId: string; label: string }[];
};
export type ConnectionState = 'starting' | 'online' | 'reconnecting' | 'stopped';
export type ProviderDialog = {
  instanceId: string;
  action: 'login' | 'logout' | 'setSecret' | 'clearSecret';
  methodId?: string | undefined;
  locale?: 'zh-CN' | 'en';
  theme?: 'light' | 'dark' | 'system';
};
export interface DesktopHost {
  workspaceStatus(path: string): Promise<'ready' | 'missing' | 'denied'>;
  openExternal(url: string): Promise<void>;
  onMenu(listener: Listener<'settings' | 'search'>): Cancel;
  readonly platform: string;
  openProviderDialog(input: ProviderDialog): Promise<'completed' | 'cancelled'>;
  systemInfo(): Promise<SystemInfo>;
  clearCache(): Promise<{ beforeBytes: number; afterBytes: number }>;
  exportDiagnostics(): Promise<string | null>;
  exportBookHtml(html: string): Promise<string | null>;
  copyBookMarkdown(markdown: string): Promise<void>;
  licenses(): Promise<{ name: string; text: string }[]>;
  exportChromiumLicenses(): Promise<string | null>;
  installCli(): Promise<CliInfo>;
  uninstallCli(): Promise<CliInfo>;
  voiceInfo(input: { projectId?: string }): Promise<VoiceInfo>;
  startVoice(input: { threadId: string; projectId?: string }): Promise<{ threadId: string; text: string } | null>;
  stopVoice(input: { threadId: string }): Promise<void>;
  cancelVoice(input: { threadId: string }): Promise<void>;
  chooseDirectory(): Promise<string | null>;
  chooseAttachments(): Promise<Plain<ChatAttachment>[]>;
  importHistory(input: Omit<ProductInput['importHistory'], 'path'>): Promise<ProductOutput['importHistory'] | null>;
  setConnectorToken(input: ProductInput['setConnectorToken']): Promise<ProductOutput['setConnectorToken']>;
  chooseImages(): Promise<Plain<UploadChatAttachment>[]>;
  notify(input: { title: string; body: string; threadId?: string }): Promise<boolean>;
  onNotification(listener: Listener<{ threadId?: string }>): Cancel;
  onConnection(listener: Listener<ConnectionState>): Cancel;
  onWindowBlur(listener: () => void): Cancel;
  showWindow(): Promise<void>;
  quit(): Promise<void>;
}
export interface WorkbenchExtensions { product: ProductHost }
export type WorkbenchHost = { [K in typeof commands[number]]: Call<EngineClient[K]> } &
  { [K in typeof streams[number]]: Subscribe<EngineClient[K]> } &
  { preview: PreviewHost; sandbox: SandboxHost; desktop: DesktopHost } & WorkbenchExtensions;

declare global {
  interface Window { readonly pica: WorkbenchHost }
}
