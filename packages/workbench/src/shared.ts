import type { WorkbenchHost } from '@pica/desktop/contract';
export type { WorkbenchHost };
export type {
  ProductInput,
  ProductOutput,
  ProductSnapshot,
  Preferences,
  Connector,
  DeliveryAction,
} from '../../engine-adapter/src/product-client.ts';
import type { Preferences } from '../../engine-adapter/src/product-client.ts';
export type EventOf<K extends keyof WorkbenchHost> = WorkbenchHost[K] extends (
  input: infer _I,
  next: (item: infer T) => void,
  ...args: infer _R
) => unknown
  ? T
  : never;
export type Shell = EventOf<'watchShell'>;
export type Project = Shell['projects'][number];
export type Thread = Shell['threads'][number];
export type Config = EventOf<'watchConfig'>;
export type ThreadState = EventOf<'watchThread'>;
export type Translate = (zh: string, en: string) => string;
export type PreviewIntent = { url: string; scenarioId?: string; changeId?: string; state?: string };
export interface SettingsViewProps {
  api: WorkbenchHost;
  project: Project | null;
  thread: Thread | null;
  shell: Shell;
  config: Config;
  preferences: Preferences;
  theme: 'light' | 'dark';
  locale: Preferences['locale'];
  t: Translate;
  refreshSettings(): Promise<void>;
  close(): void;
  openThread(threadId: string, runId?: string): void;
  notify(message: string): void;
  report(error: unknown): void;
}
export interface ProductViewProps extends SettingsViewProps {
  project: Project;
  focusPreview(intent: PreviewIntent): Promise<void>;
  appendDraft(text: string): Promise<void>;
  openSettings(): void;
}
