import { createContext, useContext, useEffect, useState } from 'react';
export { effective, models } from './models.ts';
import type { EventOf, SettingsViewProps, Thread, Project, ThreadState, WorkbenchHost } from './shared.ts';
export const api = window.pica;
// 已登记分支的工作树可以由引擎在回合开始时恢复，仍需确认原仓库可读。
export async function workspaceStatus(project: Project, thread: Thread | null) {
  const status = await api.desktop.workspaceStatus(thread?.worktreePath ?? project.workspaceRoot);
  return status === 'missing' && thread?.worktreePath && thread.branch
    ? api.desktop.workspaceStatus(project.workspaceRoot)
    : status;
}
export const uid = () => crypto.randomUUID();
export type Draft = Parameters<WorkbenchHost['composeMessage']>[0];
export type Panel = 'preview' | 'diff' | 'terminal';
export interface Workspace extends SettingsViewProps {
  project: Project;
  thread: Thread;
  state: ThreadState;
  locateRun: string | undefined;
  located: () => void;
  cwd: string;
  draft: Draft;
  edit: (change: (current: Draft) => Draft) => void;
  panel: Panel | null;
  show: (panel: Panel | null) => void;
  git: () => void;
  settings: () => void;
  workspaceProblem: string;
  online: boolean;
  repo: Extract<EventOf<'subscribeVcsStatus'>, { _tag: 'snapshot' }>['local'] | undefined;
}
export const Context = createContext<Workspace | null>(null);
export const useDesk = () => useContext(Context)!;
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden>
      <path d="M2 2h8v28H2zM12 2h7a10 10 0 0 1 0 20h-7v-7h7a3 3 0 1 0 0-6h-7zM12 10.5h6.5a1.5 1.5 0 1 1 0 3H12z" />
    </svg>
  );
}
export { Icon, Dialog, Menu } from './ui/Controls.tsx';
export function matches(e: KeyboardEvent, key: string) {
  const parts = key.toLowerCase().split('+');
  const name = parts.pop();
  return (
    (e.key.toLowerCase() === name || e.code.toLowerCase() === name) &&
    e.shiftKey === parts.includes('shift') &&
    e.altKey === parts.includes('alt') &&
    (e.metaKey || e.ctrlKey) === parts.some((v) => ['mod', 'cmd', 'ctrl', 'meta'].includes(v))
  );
}
function readSaved<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
}
export function useSaved<T>(key: string, fallback: T) {
  const [v, set] = useState<T>(() => readSaved(key, fallback));
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(v));
  }, [v, key]);
  return [v, set] as const;
}
export function Split({
  vertical = false,
  resize,
}: {
  vertical?: boolean;
  resize: (change: number) => void;
}) {
  return (
    <div
      className={'wb-split' + (vertical ? ' vertical' : '')}
      role="separator"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(vertical ? e.movementY : e.movementX);
      }}
      onKeyDown={(e) => {
        if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) resize(-12);
        if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) resize(12);
      }}
    />
  );
}
