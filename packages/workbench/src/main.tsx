/// <reference types="vite/client" />
import { Command } from './ui/Command.tsx';
import { fontSize } from './ui/typography.ts';
import { MenuItem } from './ui/Controls.tsx';
import { Combobox, Select } from './ui/Select.tsx';
import { Sandbox } from './Sandbox.tsx';
import { createRoot } from 'react-dom/client';
import {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  lazy,
  Suspense,
  type ComponentType,
} from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Inbox,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  SlidersHorizontal,
  SquarePen,
  Ellipsis,
  CornerDownRight,
  GitBranch,
  Archive,
  Pin,
} from 'lucide-react';
import {
  api,
  Context,
  Dialog,
  Icon,
  Logo,
  Menu,
  Split,
  matches,
  models,
  effective,
  uid,
  useSaved,
  type Workspace,
  type Draft,
  type Panel,
} from './ui.tsx';
import type {
  Config,
  Shell,
  Thread,
  ThreadState,
  Project,
  Preferences,
  Translate,
  SettingsViewProps,
  ProductViewProps,
  PreviewIntent,
  WorkbenchHost,
} from './shared.ts';
import type { ConnectionState } from '@pica/desktop/contract';
import { Conversation } from './Conversation.tsx';
import { Composer } from './Composer.tsx';
import { GitDialog, useRepo } from './Git.tsx';
import { Inspector } from './Inspector.tsx';
import { matchesKeybindingShortcut } from '@t3tools/shared/keybindings';
import './style.css';
import './ui/controls.css';
const views = import.meta.glob('./{product,settings}/*View.tsx');
function view<T>(path: string) {
  const load = views[path];
  return load ? lazy(load as () => Promise<{ default: ComponentType<T> }>) : null;
}
const Product = view<ProductViewProps>('./product/ProductView.tsx'),
  Settings = view<SettingsViewProps>('./settings/SettingsView.tsx');
const dark = matchMedia('(prefers-color-scheme: dark)');
const pending = (row: Thread) => !!(row.pendingRuntimeRequest || row.hasActionableProposedPlan);
const status = (row: Thread) =>
  pending(row)
    ? 'waiting'
    : row.activeRunId
      ? 'running'
      : row.status === 'failed'
        ? 'failed'
        : row.latestRunCompletedAt && (!row.lastVisitedAt || row.latestRunCompletedAt > row.lastVisitedAt)
          ? 'unread'
          : '';
const date = (s: string, locale: string) => {
  const d = new Date(s);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' });
};
const draftStore = new Map<string, Draft>();
function readDraft(id: string): Draft {
  return draftStore.get(id) ?? { text: localStorage.getItem('draft.' + id) ?? '' };
}
function App() {
  const [shell, setShell] = useState<Shell>(),
    [config, setConfig] = useState<Config>(),
    [state, detail] = useState<ThreadState>(),
    [connection, connect] = useState<ConnectionState>('starting');
  const [selected, select] = useSaved('location', { projectId: '', threadId: '' }),
    [product, toggleProduct] = useSaved('product', false),
    [demo, sample] = useState(false),
    [settings, toggleSettings] = useState(false),
    [modal, setModal] = useState('');
  const [width, setWidth] = useState(innerWidth),
    [left, setLeft] = useSaved('left', 224),
    [right, setRight] = useSaved('right', 558),
    [side, toggleSide] = useSaved('sidebar', true),
    [panel, setPanel] = useSaved<Panel | null>('panel', 'preview');
  const [drawer, setDrawer] = useState(false),
    [fold, collapse] = useState(false),
    [intent, preview] = useState<PreviewIntent & { threadId: string }>(),
    [systemDark, changeDark] = useState(dark.matches);
  const [toast, notify] = useState(''),
    report = useCallback((e: unknown) => notify(e instanceof Error ? e.message : String(e)), []);
  const [preferences, prefs] = useState<Preferences>(),
    [, updateDraft] = useState(0);
  const threads = shell?.threads ?? [],
    projects = shell?.projects ?? [];
  const thread =
    threads.find((x) => x.id === selected.threadId) ??
    shell?.archivedThreads.find((x) => x.id === selected.threadId) ??
    (!selected.threadId
      ? threads.find((x) => !selected.projectId || x.projectId === selected.projectId)
      : null) ??
    null;
  const project =
    projects.find((x) => x.id === (thread?.projectId || selected.projectId)) ?? projects[0] ?? null;
  const projectId = project?.id,
    threadId = thread?.id,
    online = connection === 'online';
  const locale = preferences?.locale ?? 'zh-CN',
    t: Translate = (zh, en) => (locale === 'en' ? en : zh);
  const theme =
    preferences?.theme === 'system' ? (systemDark ? 'dark' : 'light') : (preferences?.theme ?? 'light');
  const narrow = width < 940,
    visibleSide = narrow ? drawer : side,
    visiblePanel = !!thread && panel && (!narrow || drawer === false);
  const repo = useRepo(
    thread && project ? (thread.worktreePath ?? project.workspaceRoot) : undefined,
    report,
  );
  useEffect(() => {
    if (thread && !selected.threadId) select({ projectId: thread.projectId, threadId: thread.id });
  }, [thread, selected.threadId]);
  const refreshId = useRef(0);
  const refreshSettings = useCallback(async () => {
    const id = ++refreshId.current;
    const next = await api.product.preferences(projectId ? { projectId } : {});
    if (id === refreshId.current) prefs(next.values);
  }, [projectId]);
  const close = () => {
    setModal('');
    toggleSettings(false);
    setDrawer(false);
  };
  const [locateRun, locate] = useState<string>();
  const openThread = useCallback((id: string, runId?: string) => {
    locate(runId);
    if (runId && innerWidth < 940) setPanel(null);
    select({ threadId: id, projectId: '' });
    toggleProduct(false);
    toggleSettings(false);
    setDrawer(false);
    collapse(false);
    setModal('');
  }, []);
  const show = (next: Panel | null) => {
    setPanel(next);
    if (narrow) setDrawer(false);
  };
  function edit(id: string, change: (draft: Draft) => Draft) {
    const d = change(readDraft(id));
    draftStore.set(id, d);
    if (d.text) localStorage.setItem('draft.' + id, d.text);
    else localStorage.removeItem('draft.' + id);
    updateDraft((n) => n + 1);
  }
  useEffect(() => {
    const off = [
      api.watchShell({}, setShell, report),
      api.watchConfig({}, setConfig, report),
      api.desktop.onConnection(connect),
      api.desktop.onNotification((e) => {
        if (e.threadId) openThread(e.threadId);
      }),
    ];
    const resize = () => setWidth(innerWidth),
      color = () => changeDark(dark.matches);
    window.addEventListener('resize', resize);
    dark.addEventListener('change', color);
    return () => {
      off.forEach((f) => f());
      window.removeEventListener('resize', resize);
      dark.removeEventListener('change', color);
    };
  }, []);
  useEffect(() => {
    if (online) refreshSettings().catch(report);
  }, [online, refreshSettings]);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => notify(''), 5600);
    return () => clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    if (!threadId) return;
    return api.watchThread({ threadId }, detail, report);
  }, [threadId]);
  useEffect(() => {
    if (!threadId || !online || product || settings || demo) return;
    const visit = () => {
      if (document.hasFocus())
        api.visitThread({ threadId, visitedAt: new Date().toISOString() }).catch(report);
    };
    visit();
    window.addEventListener('focus', visit);
    return () => window.removeEventListener('focus', visit);
  }, [threadId, online, product, settings, demo, thread?.latestRunCompletedAt]);
  useEffect(() => {
    if (narrow) setPanel(null);
    setDrawer(false);
  }, [narrow]);
  useEffect(() => {
    if (!shell || !selected.threadId || thread) return;
    const timer = setTimeout(() => select({ projectId: projectId ?? '', threadId: '' }), 1500);
    return () => clearTimeout(timer);
  }, [thread, selected, shell, projectId]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.theme = theme;
    if (!preferences) return;
    const p = preferences;
    root.dataset.diff = p.diffColorScheme;
    const vars = {
      ui: fontSize('fontSizeInterface', p.fontSizeInterface) + 'px',
      small: '11px',
      body: fontSize('fontSizePrompt', p.fontSizePrompt) + 'px',
      code: fontSize('fontSizeCode', p.fontSizeCode) + 'px',
      sans: p.fontFamilySans || 'system-ui, sans-serif',
      mono: p.fontFamilyCode || 'ui-monospace, monospace',
      composer: p.fontFamilyComposer || 'var(--sans)',
      duration: p.panelAnimationDurationMs + 'ms',
      contrast: p.appearanceContrast + '%',
    };
    for (const [key, value] of Object.entries(vars)) root.style.setProperty('--' + key, value);
  }, [locale, theme, preferences]);
  const previous = useRef<Shell | undefined>(undefined);
  useEffect(() => {
    const old = previous.current;
    previous.current = shell;
    if (!old || !shell || !preferences) return;
    const { quietHours: q, notificationMode: mode } = preferences,
      now = new Date().toTimeString().slice(0, 5);
    if (q && (q.start < q.end ? now >= q.start && now < q.end : now >= q.start || now < q.end)) return;
    for (const row of threads) {
      const prior = old.threads.find((x) => x.id === row.id);
      if (!prior || status(row) === status(prior) || !['unread', 'waiting', 'failed'].includes(status(row)))
        continue;
      if (document.hasFocus()) {
        if (preferences.inAppNotificationsEnabled && row.id !== threadId)
          notify(
            row.title + ' · ' + (pending(row) ? t('待处理', 'Review requested') : t('有新进展', 'Updated')),
          );
        continue;
      }
      if (mode === 'sound' || mode === 'notifications-and-sound') {
        const ctx = new AudioContext(),
          tone = ctx.createOscillator(),
          gain = ctx.createGain();
        tone.frequency.value = 620;
        gain.gain.value = 0.06;
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);
        tone.connect(gain).connect(ctx.destination);
        tone.onended = () => void ctx.close();
        tone.start();
        tone.stop(ctx.currentTime + 0.3);
      }
      if (mode === 'notifications' || mode === 'notifications-and-sound')
        api.desktop
          .notify({
            title: 'Pica',
            body: pending(row) ? t('有请求待处理', 'Review requested') : t('线程有新进展', 'Thread updated'),
            threadId: row.id,
          })
          .catch(report);
    }
  }, [shell]);
  function choose(p: Project) {
    select({ projectId: p.id, threadId: threads.find((row) => row.projectId === p.id)?.id ?? '' });
    collapse(false);
    toggleProduct(false);
    close();
  }
  async function openProject() {
    const workspaceRoot = await api.desktop.chooseDirectory();
    if (!workspaceRoot) return;
    const existing = projects.find((x) => x.workspaceRoot === workspaceRoot);
    if (existing) return choose(existing);
    const id = uid();
    await api.createProject({
      projectId: id,
      workspaceRoot,
      title: workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? workspaceRoot,
    });
    select({ projectId: id, threadId: '' });
    toggleProduct(false);
    close();
  }
  async function launch(
    strategy: Parameters<WorkbenchHost['launchThread']>[0]['workspaceStrategy'] = { type: 'root' },
    title = t('新线程', 'New thread'),
    selection?: Thread['modelSelection'],
  ) {
    if (!project || !config) throw Error(t('请先打开项目', 'Open a project first'));
    const defaults = effective(config, project),
      list = models(config, project);
    const modelSelection =
      selection ??
      defaults.defaultModelSelection ??
      thread?.modelSelection ??
      (
        list.find((x) => x.provider.status === 'ready' && x.model.isDefault) ??
        list.find((x) => x.provider.status === 'ready') ??
        list[0]
      )?.selection;
    if (!modelSelection) throw Error(t('请在设置中配置模型', 'Configure a model in Settings'));
    const id = uid();
    await api.launchThread({
      threadId: id,
      commandId: uid(),
      title,
      modelSelection,
      projectId: project.id,
      runtimeMode: defaults.defaultRuntimeMode,
      interactionMode: 'default',
      workspaceStrategy: strategy,
    });
    openThread(id);
    return id;
  }
  const create = () => setModal('new');
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (demo || e.isComposing || e.defaultPrevented || document.querySelector('[data-overlay][data-open]'))
        return;
      if (!(e.target instanceof HTMLElement)) return;
      const terminal = e.target.closest('.xterm');
      const command = config?.keybindings.findLast((rule) =>
        matchesKeybindingShortcut(e, rule.shortcut, navigator.platform),
      )?.command;
      if (matches(e, 'Mod+,') && Settings) toggleSettings(true);
      else if (e.key === 'Escape' && (drawer || settings)) close();
      else if (settings || (terminal && command !== 'terminal.toggle')) return;
      else if (project && Product && matches(e, preferences?.shortcuts.product ?? 'Mod+Shift+P')) {
        toggleProduct(!product);
        close();
      } else if (command === 'commandPalette.toggle' || command === 'projectSearch.toggle')
        setModal('search');
      else if (command === 'chat.new' && project) create();
      else if (command === 'sidebar.toggle') narrow ? setDrawer(!drawer) : toggleSide(!side);
      else if (!thread || product) return;
      else if (command === 'terminal.toggle' || command === 'diff.toggle' || command === 'preview.toggle') {
        const name =
          command === 'terminal.toggle' ? 'terminal' : command === 'diff.toggle' ? 'diff' : 'preview';
        show(panel === name ? null : name);
      } else if (command === 'rightPanel.toggle') show(panel ? null : 'preview');
      else if (command === 'composer.workspace') setModal('worktree');
      else if (command === 'composer.branch') setModal('git');
      else if (command === 'thread.previous' || command === 'thread.next') {
        const items = threads.filter((x) => x.projectId === projectId),
          i = items.indexOf(thread);
        openThread(items[(i + (command === 'thread.next' ? 1 : -1) + items.length) % items.length]!.id);
      } else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const notice = toast ? (
    <button
      className="wb-toast"
      popover="manual"
      ref={(el) => {
        if (el && !el.matches(':popover-open')) el.showPopover();
      }}
      role="alert"
      onClick={() => notify('')}
    >
      {toast}
    </button>
  ) : null;
  if (!shell || !config || !preferences)
    return (
      <div className="wb-center drag">
        <Logo size={36} />
        {notice}
      </div>
    );
  const base: SettingsViewProps = {
    api,
    project,
    thread,
    shell,
    config,
    preferences,
    locale,
    t,
    theme,
    refreshSettings,
    close,
    notify,
    report,
    openThread,
  };
  const common = {
    ...base,
    openSettings: () => toggleSettings(true),
    focusPreview: async (i: PreviewIntent) => {
      const id = threadId ?? (await launch());
      preview({ ...i, threadId: id });
      openThread(id);
      show('preview');
    },
    appendDraft: async (text: string) => {
      const id = threadId ?? (await launch());
      edit(id, (d) => ({ ...d, text: [d.text, text].filter(Boolean).join('\n') }));
      openThread(id);
    },
  };
  const waiting = threads.filter(pending),
    active = state?.projection.thread.id === threadId ? state : undefined;
  const workspace: Workspace | null =
    thread && active && project
      ? {
          ...base,
          project,
          thread,
          state: active,
          locateRun,
          located: () => locate(undefined),
          cwd: thread.worktreePath ?? project.workspaceRoot,
          draft: readDraft(thread.id),
          edit: (f) => edit(thread.id, f),
          panel,
          show,
          git: () => setModal('git'),
          settings: common.openSettings,
          online,
          repo,
        }
      : null;
  const hint = (command: string) => {
    const shortcut = config.keybindings.findLast((x) => x.command === command)?.shortcut;
    return shortcut
      ? [
          shortcut.modKey ? (/mac/i.test(navigator.platform) ? '⌘' : 'Ctrl') : '',
          shortcut.ctrlKey ? 'Ctrl' : '',
          shortcut.metaKey ? '⌘' : '',
          shortcut.altKey ? 'Alt' : '',
          shortcut.shiftKey ? '⇧' : '',
          shortcut.key.toUpperCase(),
        ]
          .filter(Boolean)
          .join(' ')
      : '';
  };
  const sideToggle = (
    <Icon
      shortcut={hint('sidebar.toggle')}
      title={t('项目栏', 'Projects')}
      onClick={() => (narrow ? setDrawer(!drawer) : toggleSide(!side))}
    >
      <PanelLeft />
    </Icon>
  );
  const experience = (
    <button className="wb-try" onClick={() => sample(true)}>
      {t('30 秒体验', '30-second tour')}
    </button>
  );
  if (demo)
    return (
      <>
        {notice}
        <Sandbox locale={locale} t={t} report={report} close={() => sample(false)} />
      </>
    );
  const open = (
    <button className="primary" onClick={() => openProject().catch(report)}>
      <FolderOpen />
      {t('打开项目', 'Open project')}
    </button>
  );
  function row(x: Thread) {
    const labels: Record<string, string> = {
      running: t('进行中', 'Running'),
      waiting: t('待处理', 'Review requested'),
      failed: t('运行失败', 'Failed'),
      unread: t('有新结果', 'New result'),
    };
    return (
      <button
        className={'wb-row ' + (x.id === threadId && !product ? 'selected' : '')}
        key={x.id}
        onClick={() => openThread(x.id)}
        title={x.title}
      >
        {x.lineage.parentThreadId ? <CornerDownRight /> : x.pinnedAt ? <Pin /> : <MessageSquare />}
        <span>{x.title}</span>
        {status(x) ? (
          <i title={labels[status(x)]} className={'wb-dot ' + status(x)} />
        ) : (
          <small>{date(x.updatedAt, locale)}</small>
        )}
      </button>
    );
  }
  const sideWidth = !narrow && side ? left : 0;
  return (
    <Suspense
      fallback={
        <div className="wb-center">
          <Logo />
        </div>
      }
    >
      {notice}
      {!online && (
        <div className="wb-offline">
          {connection === 'stopped' ? t('离线', 'Offline') : t('正在重新连接…', 'Reconnecting…')}
        </div>
      )}
      {settings && Settings ? (
        <Settings {...base} />
      ) : !project ? (
        <div className="wb-center drag">
          <div className="wb-brand">
            <Logo size={34} />
            Pica
          </div>
          {open}
          {experience}
        </div>
      ) : (
        <div className="wb-layout">
          {narrow && drawer && <div className="wb-scrim" onClick={close} />}
          {visibleSide && (
            <>
              <aside className="wb-side" style={{ width: left }}>
                <header className="drag">
                  <div className="wb-brand">
                    <Logo size={28} />
                    Pica
                  </div>
                  {sideToggle}
                </header>
                {waiting.length > 0 && (
                  <button className="wb-action" onClick={() => setModal('pending')}>
                    <Inbox />
                    {t('待处理', 'Inbox')} · {waiting.length}
                    <ChevronRight />
                  </button>
                )}
                <div className="wb-projects">
                  {t('项目', 'Projects')}
                  <Menu label={t('项目操作', 'Project actions')} trigger={<Plus />}>
                    <MenuItem onClick={() => openProject().catch(report)}>
                      {t('打开项目', 'Open project')}
                    </MenuItem>
                    <MenuItem onClick={() => sample(true)}>{t('30 秒体验', '30-second tour')}</MenuItem>
                  </Menu>
                </div>
                <nav>
                  {projects.map((p) => {
                    const current = p.id === project.id,
                      items = threads.filter((x) => x.projectId === p.id);
                    return (
                      <section key={p.id}>
                        <button
                          className="wb-project"
                          title={p.title}
                          onClick={() => (current ? collapse(!fold) : choose(p))}
                        >
                          <Folder fill={current ? 'currentColor' : 'none'} />
                          <strong>{p.title}</strong>
                          {(!current || fold) && items.some(pending) && <i className="wb-dot waiting" />}
                          {current && !fold ? <ChevronDown /> : <ChevronRight />}
                        </button>
                        {current && !fold && (
                          <>
                            <div className="wb-tabs">
                              <button
                                aria-pressed={!product}
                                onClick={() => {
                                  toggleProduct(false);
                                  close();
                                }}
                              >
                                {t('线程', 'Threads')}
                              </button>
                              {Product && (
                                <button
                                  aria-pressed={product}
                                  onClick={() => {
                                    toggleProduct(true);
                                    close();
                                  }}
                                >
                                  {t('产品', 'Product')}
                                </button>
                              )}
                              <Icon
                                shortcut={hint('chat.new')}
                                title={t('新建线程', 'New thread')}
                                onClick={create}
                              >
                                <SquarePen />
                              </Icon>
                            </div>
                            {items.map(row)}
                          </>
                        )}
                      </section>
                    );
                  })}
                </nav>
                <footer>
                  <button className="wb-action" onClick={() => setModal('search')}>
                    <Search />
                    {t('搜索', 'Search')}
                    <small>{hint('commandPalette.toggle')}</small>
                  </button>
                  {Settings && (
                    <button className="wb-action" onClick={() => toggleSettings(true)}>
                      <SlidersHorizontal />
                      {t('设置', 'Settings')}
                      <small>{/mac/i.test(navigator.platform) ? '⌘ ,' : 'Ctrl ,'}</small>
                    </button>
                  )}
                </footer>
              </aside>
              {!narrow && <Split resize={(dx) => setLeft((v) => Math.min(360, Math.max(192, v + dx)))} />}
            </>
          )}
          {product && Product ? (
            <>
              <div className="wb-product-toggle">{!visibleSide && sideToggle}</div>
              <Product {...common} project={project} key={project.id} />
            </>
          ) : (
            <>
              {(!narrow || !visiblePanel) && (
                <main className="wb-chat">
                  <header className="wb-bar drag">
                    {!visibleSide && sideToggle}
                    <strong>{thread?.title ?? project.title}</strong>
                    {thread && (
                      <>
                        <button
                          title={
                            thread.worktreePath
                              ? 'Worktree · ' + (repo?.refName ?? thread.branch ?? '')
                              : t('本地', 'Local')
                          }
                          className="wb-branch"
                          onClick={() => setModal('git')}
                        >
                          <GitBranch />
                          {repo?.refName ??
                            thread.branch ??
                            (thread.worktreePath ? 'Worktree' : t('本地', 'Local'))}
                        </button>
                        <Menu label={t('线程操作', 'Thread actions')} trigger={<Ellipsis />}>
                          <MenuItem onClick={() => setModal('rename')}>{t('重命名', 'Rename')}</MenuItem>
                          <MenuItem
                            onClick={() =>
                              api
                                .archiveThread({ threadId: thread.id })
                                .then(() => select({ projectId: project.id, threadId: '' }))
                                .catch(report)
                            }
                          >
                            <Archive />
                            {t('归档', 'Archive')}
                          </MenuItem>
                        </Menu>
                        {!visiblePanel && (
                          <Icon title={t('打开面板', 'Open panel')} onClick={() => show('preview')}>
                            <PanelRight />
                          </Icon>
                        )}
                      </>
                    )}
                  </header>
                  {!thread ? (
                    <div className="wb-center">
                      <button className="primary" onClick={create}>
                        <SquarePen />
                        {t('新建线程', 'New thread')}
                      </button>
                    </div>
                  ) : (
                    active && (
                      <Context.Provider key={thread.id} value={workspace}>
                        <Conversation />
                        {!thread.archivedAt && <Composer />}
                      </Context.Provider>
                    )
                  )}
                </main>
              )}
              {thread && active && (
                <Context.Provider key={thread.id} value={workspace}>
                  {visiblePanel && (
                    <>
                      {!narrow && (
                        <Split
                          resize={(dx) =>
                            setRight((v) => Math.max(330, Math.min(width - sideWidth - 360, v - dx)))
                          }
                        />
                      )}
                      <Inspector
                        width={narrow ? width : Math.min(width - sideWidth - 360, right)}
                        intent={intent?.threadId === thread.id ? intent : undefined}
                      />
                    </>
                  )}
                  {modal === 'git' && <GitDialog close={close} newThread={() => setModal('worktree')} />}
                </Context.Provider>
              )}
            </>
          )}
        </div>
      )}
      {modal === 'pending' && (
        <Dialog title={t('待处理', 'Inbox')} close={close}>
          {waiting.map(row)}
        </Dialog>
      )}
      {modal === 'search' && <Find {...base} />}
      {(modal === 'new' || modal === 'worktree') && project && (
        <NewThread forceWorktree={modal === 'worktree'} {...base} project={project} launch={launch} />
      )}
      {modal === 'rename' && thread && (
        <Dialog title={t('重命名', 'Rename')} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get('title')).trim();
              if (title) api.updateThreadMetadata({ threadId: thread.id, title }).then(close).catch(report);
            }}
          >
            <input name="title" required defaultValue={thread.title} />
            <button className="primary">{t('保存', 'Save')}</button>
          </form>
        </Dialog>
      )}
    </Suspense>
  );
}
function Find({ t, close, shell, openThread, report }: SettingsViewProps) {
  const [query, search] = useState(''),
    [results, set] = useState<Awaited<ReturnType<typeof api.searchThreads>>['matches']>([]);
  useEffect(() => {
    let live = true;
    set([]);
    const id = setTimeout(() => {
      if (query.trim())
        api
          .searchThreads({ query, limit: 30 })
          .then((x) => {
            if (live) set(x.matches);
          })
          .catch(report);
    }, 180);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [query]);
  const items = shell.threads.flatMap((x) => {
    const hit = results.find((y) => y.threadId === x.id),
      project = shell.projects.find((p) => p.id === x.projectId);
    return hit || `${project?.title} ${x.title}`.toLowerCase().includes(query.toLowerCase())
      ? [{ id: x.id, title: x.title, detail: hit?.snippet ?? project?.title }]
      : [];
  });
  return (
    <Command
      t={t}
      close={close}
      query={query}
      search={search}
      items={items}
      choose={(id) => openThread(id)}
    />
  );
}
function NewThread({
  project,
  thread,
  config,
  t,
  close,
  report,
  launch,
  forceWorktree,
}: SettingsViewProps & {
  project: Project;
  forceWorktree: boolean;
  launch: (
    s: Parameters<WorkbenchHost['launchThread']>[0]['workspaceStrategy'],
    title: string,
    selection: Thread['modelSelection'],
  ) => Promise<string>;
}) {
  const defaults = effective(config, project),
    list = models(config, project),
    preferred = defaults.defaultModelSelection ?? thread?.modelSelection;
  const [refs, set] = useState<Awaited<ReturnType<typeof api.listRefs>>['refs']>([]),
    [worktree, mode] = useState(forceWorktree || defaults.defaultThreadEnvMode === 'worktree'),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (worktree)
      api
        .listRefs({ cwd: project.workspaceRoot })
        .then((x) => set(x.refs))
        .catch(report);
  }, [worktree]);
  const defaultIndex = list.findIndex((x) =>
    preferred
      ? x.selection.instanceId === preferred.instanceId && x.selection.model === preferred.model
      : x.provider.status === 'ready' && x.model.isDefault,
  );
  return (
    <Dialog title={t('新建线程', 'New thread')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget),
            branch = String(data.get('branch') ?? '').trim(),
            title = String(data.get('title')).trim() || t('新线程', 'New thread'),
            index = Number(data.get('model'));
          const selection =
            index === defaultIndex && preferred ? preferred : (list[index]?.selection ?? preferred);
          if (!selection) return report(t('请先在设置中配置模型', 'Configure a model in Settings'));
          wait(true);
          launch(
            worktree
              ? {
                  type: 'worktree',
                  startFromOrigin: defaults.newWorktreesStartFromOrigin && refs.some((x) => x.isRemote),
                  baseRef: String(data.get('ref')),
                  ...(branch ? { branch } : {}),
                }
              : { type: 'root' },
            title,
            selection,
          )
            .catch(report)
            .finally(() => wait(false));
        }}
      >
        <input name="title" placeholder={t('线程名称（可选）', 'Thread title (optional)')} />
        <Combobox
          name="model"
          label={t('模型', 'Model')}
          defaultValue={String(Math.max(0, defaultIndex))}
          items={
            !list.length && preferred
              ? [{ value: '0', label: preferred.model }]
              : list.map((x, i) => ({
                  value: String(i),
                  label: `${x.provider.displayName ?? x.provider.instanceId} · ${x.model.name}`,
                }))
          }
        />
        <Select
          label={t('工作位置', 'Workspace')}
          value={worktree ? 'worktree' : 'root'}
          onChange={(v) => mode(v === 'worktree')}
          items={[
            { value: 'root', label: t('本地', 'Local') },
            { value: 'worktree', label: t('新工作树', 'New worktree') },
          ]}
        />
        {worktree && (
          <>
            <Combobox
              name="ref"
              label={t('起始分支', 'Base branch')}
              required
              key={refs.length}
              defaultValue={refs.find((r) => r.current)?.name}
              items={refs.map((r) => ({ value: r.name, label: r.name }))}
            />
            <input name="branch" placeholder={t('新分支名（可选）', 'New branch (optional)')} />
          </>
        )}
        <button className="primary" disabled={busy || (worktree && !refs.length)}>
          {t('创建', 'Create')}
          <ArrowRight />
        </button>
      </form>
    </Dialog>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
