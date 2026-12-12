import { MenuItem } from '../ui/Controls.tsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import { BookOpen, Focus, Eye, Scan, History, Ellipsis, Plus, LoaderCircle } from 'lucide-react';
import type { ProductViewProps, ProductSnapshot, ProductOutput, ThreadState } from '../shared.ts';
import { matches, Menu, models, effective } from '../ui.tsx';
import { Context, type Space } from './context.tsx';
import { Book, Share } from './Book.tsx';
import { Canvas } from './Canvas.tsx';
import { Details } from './Details.tsx';
import './product.css';
export default function ProductView(props: ProductViewProps) {
  const { api, project, thread, shell, config, t, openThread, report, preferences } = props,
    projectId = project.id;
  const [failed, fail] = useState(false),
    [book, set] = useState<ProductSnapshot>(),
    [sources, inspect] = useState<ProductOutput['inspectSources']>([]),
    [doc, page] = useState(false),
    [lens, mode] = useState(0),
    [selection, pick] = useState(''),
    [pending, start] = useState(false),
    [state, watch] = useState<ThreadState>();
  const sequence = useRef(0);
  const refresh = useCallback(
    async (check = false) => {
      try {
        if (check) await api.product.inspectSources({ projectId }).then(inspect).catch(report);
        const token = ++sequence.current;
        const data = await api.product.snapshot({ projectId });
        if (token === sequence.current) {
          set(data);
          fail(false);
        }
      } catch (e) {
        fail(true);
        report(e);
      }
    },
    [projectId, api],
  );
  useEffect(() => {
    const handle = () => void refresh(true);
    handle();
    window.addEventListener('focus', handle);
    return () => window.removeEventListener('focus', handle);
  }, [refresh, doc]);
  const tasks = book?.activities.filter(
    (a) => a.action.startsWith('pica-') && a.threadId && shell.threads.some((s) => s.id === a.threadId),
  );
  const task =
    tasks?.find((a) =>
      shell.threads.some((s) => s.id === a.threadId && (s.pendingRuntimeRequest || s.activeRunId)),
    ) ?? tasks?.[0];
  const tid = task?.threadId;
  const current = shell.threads.find((s) => s.id === tid);
  const completed = shell.threads
    .filter((s) => s.projectId === projectId)
    .map((s) => s.latestRunCompletedAt ?? '')
    .sort()
    .at(-1);
  const previousRun = useRef(completed);
  useEffect(() => {
    if (previousRun.current !== completed) {
      previousRun.current = completed;
      void refresh(true);
    }
  }, [completed, refresh]);
  const steps =
    state?.projection.visibleTurnItems.filter(({ item }) =>
      ['command_execution', 'file_search', 'dynamic_tool'].includes(item.type),
    ).length ?? 0;
  useEffect(() => {
    watch(undefined);
    if (!tid) return;
    let timer: number | undefined;
    const stop = api.watchThread(
      { threadId: tid },
      (s) => {
        watch(s);
        if (timer === undefined)
          timer = window.setTimeout(() => {
            timer = undefined;
            void refresh();
          }, 450);
      },
      report,
    );
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [tid, refresh]);
  const waiting =
    current?.pendingRuntimeRequest ||
    state?.requests.approvals.length ||
    state?.requests.userInputs.length ||
    state?.secrets.some((s) => s.display.kind === 'pending');
  const busy = !!(pending || current?.activeRunId || state?.queue.activeRun || waiting);
  const history = !doc && lens === 2;
  const switchLens = (next: number) => {
    pick('');
    mode(next);
    if (next !== 2) void refresh(true);
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector('[data-overlay][data-open]') ||
        e.isComposing ||
        (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')
      )
        return;
      if (!doc && matches(e, preferences.shortcuts.lens)) {
        e.preventDefault();
        switchLens(lens === 1 && !book?.timeline.length ? 0 : (lens + 1) % 3);
      }
      if (e.key === 'Escape') pick('');
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [doc, lens, book?.timeline.length, preferences.shortcuts.lens, refresh]);
  const edit: Space['edit'] = async (action) => {
    try {
      const data = await api.product.edit({ projectId, action });
      sequence.current++;
      set(data);
      if (action.type.startsWith('scenario.') || action.type === 'source.verify') void refresh(true);
      return true;
    } catch (e) {
      report(e);
      void refresh();
      return false;
    }
  };
  const launch: Space['launch'] = async (skill, changeId) => {
    if (busy) return;
    start(true);
    try {
      const list = models(config, project);
      const m: ProductViewProps['project']['defaultModelSelection'] | undefined =
        thread?.modelSelection ??
        effective(config, project).defaultModelSelection ??
        (
          list.find((x) => x.provider.status === 'ready' && x.model.isDefault) ??
          list.find((x) => x.provider.status === 'ready')
        )?.selection;
      await api.product.launch({
        projectId,
        skill,
        changeId,
        modelSelection: m
          ? {
              instanceId: m.instanceId,
              model: m.model,
              options: m.options?.map((o) => ({ id: o.id, value: o.value })),
            }
          : undefined,
      });
      await refresh(true);
    } catch (e) {
      report(e);
    } finally {
      start(false);
    }
  };
  if (!book)
    return (
      <div className="wb-center">
        {failed ? (
          <button onClick={() => refresh(true)}>{t('重新加载产品', 'Reload product')}</button>
        ) : (
          <LoaderCircle className="pd-spin" />
        )}
      </div>
    );
  const select = (id: string) => {
    page(false);
    pick(id);
  };
  const empty = !book.scenarios.length && !book.sections.length;
  const scan = () => launch('pica-bootstrap-product');
  const lenses = [t('实景', 'Live'), t('透视', 'X-Ray'), t('演进', 'Timeline')];
  return (
    <Context.Provider value={{ ...props, book, edit, launch, busy, select, sources }}>
      <main className="pd-root">
        <header className="pd-top drag">
          <nav>
            <button aria-pressed={!doc} onClick={() => page(false)}>
              <Focus />
              {t('画布', 'Canvas')}
            </button>
            <button
              aria-pressed={doc}
              onClick={() => {
                mode(0);
                page(true);
                pick('');
              }}
            >
              <BookOpen />
              {t('文档', 'Book')}
            </button>
          </nav>
          {!doc && (!!book.scenarios.length || !!book.timeline.length) && (
            <div className="pd-lenses">
              {(book.timeline.length ? [Eye, Scan, History] : [Eye, Scan]).map((Icon, i) => (
                <button key={i} title={lenses[i]} aria-pressed={i === lens} onClick={() => switchLens(i)}>
                  <Icon />
                  <span>{lenses[i]}</span>
                </button>
              ))}
            </div>
          )}
          {!history && (
            <div className="pd-actions">
              {(!!book.sections.length || !!book.project.definition) && <Share />}
              <Menu label={t('产品操作', 'Product actions')} trigger={<Ellipsis />}>
                {!busy && !empty && (
                  <>
                    {(doc || !!book.scenarios.length) && (
                      <MenuItem onClick={scan}>{t('重新扫描', 'Rescan')}</MenuItem>
                    )}
                    <MenuItem onClick={() => launch('pica-sync-drift')}>
                      {t('核对源码变化', 'Check code changes')}
                    </MenuItem>
                  </>
                )}
                {tid && !busy && (
                  <MenuItem onClick={() => openThread(tid)}>{t('查看上次运行', 'Last run')}</MenuItem>
                )}
                {(doc || !!book.scenarios.length) && (
                  <MenuItem onClick={() => select('+')}>
                    <Plus />
                    {t('新增场景', 'New scenario')}
                  </MenuItem>
                )}
                {(doc || !book.scenarios.length) && (
                  <MenuItem onClick={() => select('*')}>{t('反馈与改动', 'Feedback & changes')}</MenuItem>
                )}
              </Menu>
            </div>
          )}
        </header>
        {!history && (busy || current?.status === 'failed') && (
          <div className="pd-job">
            {busy && !waiting && <LoaderCircle className="pd-spin" />}
            {waiting
              ? t('等待授权或答复', 'Review requested')
              : busy
                ? task?.action === 'pica-bootstrap-product'
                  ? t('正在扫描', 'Scanning')
                  : task?.action === 'pica-sync-drift'
                    ? t('核对变化', 'Checking changes')
                    : t('正在处理', 'In progress')
                : t('运行失败', 'Run failed')}
            {busy && !waiting && steps > 0 && (
              <small>{t(`${steps} 次工具调用`, `${steps} tool calls`)}</small>
            )}
            {tid && (
              <button className={waiting ? 'primary' : ''} onClick={() => openThread(tid)}>
                {t('进入线程', 'Open thread')} ↗
              </button>
            )}
            {current?.activeRunId && (
              <button
                onClick={() =>
                  api.interruptThreadTurn({ threadId: current.id, runId: current.activeRunId! }).catch(report)
                }
              >
                {t('中断', 'Stop')}
              </button>
            )}
          </div>
        )}
        <div className="pd-content">
          {doc ? (
            <Book />
          ) : book.scenarios.length || history ? (
            <Canvas key={history ? 'history' : 'live'} lens={lens} selection={selection} />
          ) : (
            <div className="pd-empty">
              <h2>{project.title}</h2>
              {!busy && (
                <button className="primary" onClick={scan}>
                  {empty ? t('扫描生成初版', 'Scan project') : t('重新扫描', 'Rescan')}
                </button>
              )}
              <button onClick={() => select('+')}>{t('手动添加场景', 'Add scenario')}</button>
            </div>
          )}
          {!history && selection && <Details key={selection} id={selection} />}
        </div>
      </main>
    </Context.Provider>
  );
}
