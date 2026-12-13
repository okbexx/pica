import { Combobox, Select } from '../ui/Select.tsx';
import { Target, Identity, Accounts } from './Repository.tsx';
import { useEffect, useState, useRef } from 'react';
import { Plus } from 'lucide-react';
import { defaultModel, modelKey } from '../models.ts';
import { uid, models, effective } from '../ui.tsx';
import type { ProductOutput, EventOf, Project, DeliveryAction, Thread } from '../shared.ts';
import {
  Choice,
  Field,
  Group,
  Model,
  Toggle,
  Remove,
  Row,
  useSettings,
  fuzzy,
  formValues,
} from './common.tsx';
import { Basic } from './Basics.tsx';
type Task = EventOf<'subscribeScheduledTasks'>['tasks'][number];
function TaskEditor({ task, close }: { task: Task | undefined; close: () => void }) {
  const { api, config, project, t, run, thread, report, shell, scoped } = useSettings();
  const [projectId, chooseProject] = useState(task?.projectId ?? project?.id ?? shell.projects[0]?.id);
  const target = shell.projects.find((p) => p.id === projectId);
  const available = models(config, target);
  const [picked, set] = useState<Thread['modelSelection'] | undefined>(task?.modelSelection);
  const model =
    picked ??
    defaultModel(
      available,
      thread?.modelSelection,
      target ? effective(config, target).defaultModelSelection : config.settings.defaultModelSelection,
    );
  const [kind, mode] = useState<string>(task?.schedule.type ?? 'interval');
  const schedule = task?.schedule;
  return (
    <form
      className="ps-form"
      onSubmit={async (e) => {
        const f = formValues(e);
        if (!model || !available.some((x) => x.rank && x.key === modelKey(model)))
          return report(t('请选择模型', 'Choose a model'));
        const days = new FormData(e.currentTarget).getAll('day').map(Number);
        if (kind === 'fixed_time' && !days.length)
          return report(t('请选择执行日期', 'Choose at least one day'));
        if (
          await run(() =>
            api.upsertScheduledTask({
              ...(task ? { id: task.id, requireExisting: true } : {}),
              title: f('title'),
              prompt: f('prompt'),
              enabled: task?.enabled ?? true,
              schedule:
                kind === 'cron'
                  ? { type: 'cron', expression: f('cron') }
                  : kind === 'fixed_time'
                    ? { type: 'fixed_time', timeOfDay: f('time'), weekdays: days }
                    : { type: 'interval', everyMs: Number(f('minutes')) * 60000 },
              projectId: task?.projectId ?? f('project'),
              threadId: task?.threadId ?? null,
              workspaceStrategy: task?.workspaceStrategy ?? { type: 'root' },
              modelSelection: model,
              runtimeMode: task?.runtimeMode ?? 'approval-required',
              interactionMode: task?.interactionMode ?? 'default',
            }),
          )
        )
          close();
      }}
    >
      <label className="ps-control">
        {t('任务名称', 'Task title')}
        <input name="title" required defaultValue={task?.title} />
      </label>
      {!task && (
        <div className="ps-control">
          {t('项目', 'Project')}
          <Combobox
            name="project"
            label={t('项目', 'Project')}
            required
            value={projectId}
            onChange={(next) => {
              chooseProject(next);
              set(undefined);
            }}
            items={shell.projects
              .filter((p) => !scoped || p.id === project?.id)
              .map((p) => ({ value: p.id, label: p.title }))}
          />
        </div>
      )}
      <label className="ps-control ps-wide">
        {t('任务内容', 'Instructions')}
        <textarea name="prompt" required defaultValue={task?.prompt} />
      </label>
      <div className="ps-control ps-wide">
        {t('模型与推理档位', 'Model and reasoning')}
        <Model forProject={target} value={model} optional={false} onChange={set} />
      </div>
      <div className="ps-control">
        {t('执行计划', 'Schedule')}
        <Select
          name="schedule"
          label={t('计划', 'Schedule')}
          value={kind}
          onChange={mode}
          items={[
            { value: 'interval', label: t('时间间隔', 'Interval') },
            { value: 'fixed_time', label: t('固定时间', 'Fixed time') },
            { value: 'cron', label: 'Cron' },
          ]}
        />
      </div>
      {kind === 'cron' ? (
        <label className="ps-control">
          {t('分 时 日 月 星期（本地时间）', 'Minute hour day month weekday (local time)')}
          <input
            required
            name="cron"
            pattern="\S+(?:\s+\S+){4}"
            placeholder="15 9 * * 1-5"
            defaultValue={schedule?.type === 'cron' ? schedule.expression : ''}
          />
        </label>
      ) : kind === 'fixed_time' ? (
        <>
          <label className="ps-control">
            {t('执行时间（本地时间）', 'Run at (local time)')}
            <input
              type="time"
              name="time"
              required
              defaultValue={schedule?.type === 'fixed_time' ? schedule.timeOfDay : '09:00'}
            />
          </label>
          <fieldset className="ps-days ps-wide">
            <legend>{t('每周重复', 'Repeat on')}</legend>
            <div className="ps-chips">
              {Array.from({ length: 7 }, (_, i) => (
                <label key={i}>
                  <input
                    type="checkbox"
                    value={i}
                    name="day"
                    defaultChecked={
                      schedule?.type === 'fixed_time' ? (schedule.weekdays?.includes(i) ?? true) : true
                    }
                  />
                  {t('日一二三四五六'[i]!, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i]!)}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      ) : (
        <label className="ps-control">
          {t('间隔（分钟）', 'Every (minutes)')}
          <input
            required
            type="number"
            min={1}
            name="minutes"
            defaultValue={schedule?.type === 'interval' ? schedule.everyMs / 60000 : 60}
          />
        </label>
      )}
      <div className="ps-inline">
        <button className="primary">{t('保存', 'Save')}</button>
        <button type="button" onClick={close}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    </form>
  );
}
function History({ task }: { task: Task }) {
  const { api, t, locale, report, openThread } = useSettings();
  const [open, toggle] = useState(false);
  const [page, set] = useState<ProductOutput['taskHistory']>();
  const [busy, wait] = useState(false);
  const { id, projectId } = task;
  const version = useRef(0);
  async function load(before?: number) {
    const request = ++version.current;
    wait(true);
    try {
      const next = await api.product.taskHistory({ projectId, id, before, limit: 30 });
      if (request !== version.current) return;
      set((prev) => (before && prev ? { ...next, items: [...prev.items, ...next.items] } : next));
    } catch (e) {
      report(e);
    } finally {
      if (request === version.current) wait(false);
    }
  }
  useEffect(() => {
    if (open) void load();
  }, [open, task.lastRunAt, task.lastRunStatus]);
  const watching = JSON.stringify([
    ...new Set(
      page?.items.flatMap((row) =>
        row.canLocate &&
        row.threadId &&
        row.runStatus &&
        ['preparing', 'queued', 'starting', 'running', 'waiting'].includes(row.runStatus)
          ? [row.threadId]
          : [],
      ),
    ),
  ]);
  useEffect(() => {
    if (!open) return;
    const threads: string[] = JSON.parse(watching);
    const stops = threads.map((threadId) =>
      api.watchThread(
        { threadId },
        ({ projection }) => {
          set((prev) => {
            if (!prev) return prev;
            let changed = false;
            const items = prev.items.map((row) => {
              if (row.threadId !== threadId) return row;
              const run = projection.runs.find((x) => x.id === row.runId);
              if (!run || (run.status === row.runStatus && run.completedAt === row.completedAt)) return row;
              changed = true;
              return { ...row, runStatus: run.status, completedAt: run.completedAt };
            });
            return changed ? { ...prev, items } : prev;
          });
        },
        report,
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [open, watching]);
  const states: Record<NonNullable<ProductOutput['taskHistory']['items'][number]['runStatus']>, string> = {
    completed: t('已完成', 'Completed'),
    failed: t('运行失败', 'Run failed'),
    interrupted: t('已中断', 'Interrupted'),
    cancelled: t('已取消', 'Cancelled'),
    rolled_back: t('已回退', 'Rolled back'),
    preparing: t('准备中', 'Preparing'),
    queued: t('排队中', 'Queued'),
    starting: t('启动中', 'Starting'),
    running: t('运行中', 'Running'),
    waiting: t('等待中', 'Waiting'),
  };
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{t('执行历史', 'Run history')}</summary>
      {open && (
        <>
          <button disabled={busy} onClick={() => load()}>
            {t('刷新', 'Refresh')}
          </button>
          {page?.items.length === 0 && <small>{t('暂无执行记录', 'No runs yet')}</small>}
          {page?.items.map((row) => (
            <div key={row.sequence} className="ps-row">
              <span>
                {
                  { manual: t('手动', 'Manual'), scheduled: t('定时', 'Scheduled'), webhook: 'Webhook' }[
                    row.trigger
                  ]
                }
                <small>
                  {new Date(row.startedAt).toLocaleString(locale)}
                  {row.completedAt && ` → ${new Date(row.completedAt).toLocaleString(locale)}`}
                </small>
              </span>
              {row.dispatchStatus === 'failed'
                ? t('派发失败', 'Dispatch failed')
                : row.runStatus
                  ? states[row.runStatus]
                  : t('已派发', 'Dispatched')}
              {row.canLocate && row.threadId && row.runId && (
                <button onClick={() => openThread(row.threadId!, row.runId!)}>
                  {t('查看回合', 'View run')} ↗
                </button>
              )}
            </div>
          ))}
          {page?.next != null && (
            <button disabled={busy} onClick={() => load(page.next!)}>
              {t('更早记录', 'Older runs')}
            </button>
          )}
        </>
      )}
    </details>
  );
}
export function Tasks() {
  const { api, project, scoped, t, query, report, run, openThread, shell, locale } = useSettings();
  const [tasks, set] = useState<readonly Task[]>([]),
    [active, edit] = useState<string>();
  useEffect(() => api.subscribeScheduledTasks({}, (s) => set(s.tasks), report), [api]);
  const labels = {
    running: t('派发中', 'Dispatching'),
    succeeded: t('已派发', 'Dispatched'),
    failed: t('派发失败', 'Dispatch failed'),
    never: '',
  };
  return (
    <>
      {tasks
        .filter(
          (x) =>
            (!scoped || x.projectId === project?.id) &&
            fuzzy(
              x.title +
                ' ' +
                x.prompt +
                ' ' +
                t('计划任务 试跑 运行历史 Cron', 'Scheduled tasks test history Cron'),
              query,
            ),
        )
        .map((task) => {
          const { id, schedule: s } = task;
          return (
            <div key={id} className="ps-block">
              <div className="ps-row">
                <span>
                  {task.title}
                  <small>
                    {shell.projects.find((p) => p.id === task.projectId)?.title} ·{' '}
                    {s.type === 'fixed_time'
                      ? s.timeOfDay
                      : s.type === 'interval'
                        ? s.everyMs / 60000 + t(' 分钟', ' min')
                        : s.type === 'cron'
                          ? s.expression
                          : 'Webhook'}{' '}
                    · {task.modelSelection.model}
                    {task.nextRunAt &&
                      ` · ${t('下次', 'Next')} ${new Date(task.nextRunAt).toLocaleString(locale)}`}
                  </small>
                </span>
                <Toggle
                  label={task.title}
                  value={task.enabled}
                  onChange={(enabled) => run(() => api.setScheduledTaskEnabled({ id, enabled }))}
                />
                {s.type !== 'webhook' && (
                  <>
                    <button onClick={() => edit(id)}>{t('编辑', 'Edit')}</button>
                    <button
                      onClick={() =>
                        run(() => api.runScheduledTaskNow({ id }), t('已请求试跑', 'Trial requested'))
                      }
                    >
                      {t('试跑', 'Run now')}
                    </button>
                  </>
                )}
                <Remove onRemove={() => run(() => api.deleteScheduledTask({ id }))} />
              </div>
              {task.lastRunAt && (
                <small>
                  {new Date(task.lastRunAt).toLocaleString(locale)} · {labels[task.lastRunStatus]} · ×
                  {task.runCount} {task.lastRunError}
                </small>
              )}
              <History task={task} />
              {task.threadId && (
                <button onClick={() => openThread(task.threadId!)}>{t('查看线程', 'Open thread')} ↗</button>
              )}
              {active === id && <TaskEditor task={task} close={() => edit(undefined)} />}
            </div>
          );
        })}
      {shell.projects.length > 0 &&
        fuzzy(
          t('新建定时任务 周期 间隔 固定时间 Cron', 'New scheduled task interval weekdays Cron'),
          query,
        ) &&
        (active === '+' ? (
          <div className="ps-block">
            <TaskEditor task={undefined} close={() => edit(undefined)} />
          </div>
        ) : (
          <button className="primary ps-new-task" onClick={() => edit('+')}>
            <Plus />
            {t('新建任务', 'New task')}
          </button>
        ))}
    </>
  );
}
type Script = Project['scripts'][number];
function Scripts() {
  const { project, api, run, scoped, config, query, t } = useSettings();
  const scripts = scoped && project ? project.scripts : config.settings.defaultProjectScripts;
  const [editing, set] = useState<string>();
  if (
    !fuzzy(
      [t('项目脚本 预览地址 工作树', 'Scripts preview URL worktree'), ...scripts.map((s) => s.name)].join(
        ' ',
      ),
      query,
    )
  )
    return null;
  const save = (scripts: readonly Script[]) =>
    run(() =>
      scoped && project
        ? api.updateProject({ projectId: project.id, scripts })
        : api.updateSettings({ patch: { defaultProjectScripts: scripts } }),
    );
  const current = scripts.find((s) => s.id === editing);
  return (
    <div className="ps-block">
      <h2>{t('项目脚本', 'Project scripts')}</h2>
      {scripts.map((s) => (
        <div className="ps-row" key={s.id}>
          <span>
            {s.name}
            <small>
              {s.command} {s.previewUrl}
            </small>
          </span>
          <button onClick={() => set(s.id)}>{t('编辑', 'Edit')}</button>
          <Remove onRemove={() => save(scripts.filter((x) => x.id !== s.id))} />
        </div>
      ))}
      {editing ? (
        <form
          className="ps-form"
          key={editing}
          onSubmit={async (e) => {
            const f = formValues(e);
            const { previewUrl: _, ...rest } = current ?? {};
            const script: Script = {
              ...rest,
              id: current?.id ?? uid(),
              name: f('name'),
              command: f('command'),
              icon: f('icon') as Script['icon'],
              runOnWorktreeCreate: !!f('create'),
              ...(f('url') ? { previewUrl: f('url') } : {}),
            };
            if (await save(current ? scripts.map((x) => (x === current ? script : x)) : [...scripts, script]))
              set(undefined);
          }}
        >
          <label className="ps-control">
            {t('脚本名称', 'Script name')}
            <input required name="name" defaultValue={current?.name} />
          </label>
          <div className="ps-control">
            {t('图标', 'Icon')}
            <Select
              name="icon"
              label={t('图标', 'Icon')}
              defaultValue={current?.icon}
              items={['play', 'test', 'build', 'lint', 'configure', 'debug'].map((value, i) => ({
                value,
                label: t(['运行', '测试', '构建', '检查', '配置', '调试'][i]!, value),
              }))}
            />
          </div>
          <label className="ps-control">
            {t('执行命令', 'Command')}
            <input required name="command" defaultValue={current?.command} />
          </label>
          <label className="ps-control">
            {t('预览地址', 'Preview URL')}
            <input name="url" type="url" placeholder="http://" defaultValue={current?.previewUrl} />
          </label>
          <div className="ps-inline">
            <label>
              <input type="checkbox" name="create" defaultChecked={current?.runOnWorktreeCreate} />
              {t('创建工作树时执行', 'Run on worktree creation')}
            </label>
            <button className="primary">{t('保存', 'Save')}</button>
            <button type="button" onClick={() => set(undefined)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button onClick={() => set('+')}>
          <Plus />
          {t('添加脚本', 'Add script')}
        </button>
      )}
    </div>
  );
}
export function Delivery() {
  const {
    t,
    data: { values: v },
    configure,
    config,
    overrides,
    server,
  } = useSettings();
  const settings = { ...config.settings, ...overrides };
  const actions: Record<DeliveryAction, string> = {
    save: t('保存结论', 'Save'),
    commit: t('提交', 'Commit'),
    push: t('推送', 'Push'),
    'pull-request': t('创建 PR', 'Open PR'),
    merge: t('本地合并', 'Merge locally'),
  };
  return (
    <>
      <Group>
        <Row label={t('默认工作环境', 'Default workspace')} setting="defaultThreadEnvMode">
          <Choice
            label={t('工作环境', 'Workspace')}
            value={settings.defaultThreadEnvMode ?? 'local'}
            options={{ local: t('本地', 'Local'), worktree: 'Worktree' }}
            onChange={(defaultThreadEnvMode) => server({ defaultThreadEnvMode })}
          />
        </Row>
        <Row
          label={t('工作树从远端创建', 'Create worktrees from origin')}
          setting="newWorktreesStartFromOrigin"
        >
          <Toggle
            label={t('远端', 'Origin')}
            value={settings.newWorktreesStartFromOrigin}
            onChange={(newWorktreesStartFromOrigin) => server({ newWorktreesStartFromOrigin })}
          />
        </Row>
        <Target />
      </Group>
      <Scripts />
      <Group>
        <Basic label={t('检查命令，每行一条', 'Checks, one per line')} pref="checks" />
        <Row
          label={t('交付动作白名单', 'Allowed delivery actions')}
          pref="deliveryActions"
          keywords={Object.values(actions).join(' ')}
        >
          <div className="ps-chips">
            {(Object.keys(actions) as DeliveryAction[])
              .filter((k) => k !== 'save')
              .map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={v.deliveryActions.includes(k)}
                    onChange={(e) =>
                      configure({
                        deliveryActions: e.target.checked
                          ? [...v.deliveryActions, k]
                          : v.deliveryActions.filter((x) => x !== k),
                        ...(!e.target.checked && v.preferredDelivery === k
                          ? { preferredDelivery: null }
                          : {}),
                      })
                    }
                  />
                  {actions[k]}
                </label>
              ))}
          </div>
        </Row>
        <Row label={t('优先推荐', 'Preferred action')} pref="preferredDelivery">
          <Select
            label={t('首选交付方式', 'Preferred action')}
            value={v.preferredDelivery ?? ''}
            onChange={(next) =>
              configure({ preferredDelivery: v.deliveryActions.find((a) => a === next) ?? null })
            }
            items={[
              { value: '', label: t('自动', 'Automatic') },
              ...v.deliveryActions.map((value) => ({ value, label: actions[value] })),
            ]}
          />
        </Row>
      </Group>
      <Group>
        <Basic label={t('产品书章节模板', 'Book template')} pref="sectionTemplate" />
        <Basic
          label={t('画布形态', 'Canvas')}
          pref="canvas"
          options={{
            auto: t('自动', 'Automatic'),
            pages: t('页面', 'Pages'),
            commands: t('命令与接口', 'Commands & APIs'),
          }}
        />
      </Group>
    </>
  );
}
export function Git() {
  const { t, api, config, overrides, project, server, report } = useSettings();
  const s = { ...config.settings, ...overrides };
  const [refs, set] = useState<Awaited<ReturnType<typeof api.listRefs>>>();
  useEffect(() => {
    if (project) api.listRefs({ cwd: project.workspaceRoot }).then(set).catch(report);
  }, [project?.id]);
  const style = s.sourceControlWritingStyle;
  const rules =
    s.worktreeCleanup?.mode === 'custom' ? s.worktreeCleanup.rules : config.settings.storageCleanup;
  return (
    <>
      <Identity />
      <Accounts />
      <Hosting />
      <Group>
        {refs?.isRepo && (
          <Row label={t('当前分支', 'Current branch')}>
            <code>{refs.refs.find((r) => r.current)?.name ?? 'HEAD'}</code>
            <small>{refs.refs.find((r) => r.isDefault)?.name}</small>
          </Row>
        )}
        <Row label={t('分支命名', 'Branch naming')} setting="branchNamingMode">
          <Choice
            label={t('分支', 'Branch')}
            value={s.branchNamingMode}
            options={{
              static: t('固定前缀', 'Static prefix'),
              semantic: t('语义化', 'Semantic'),
              custom: t('自定义', 'Custom'),
            }}
            onChange={(branchNamingMode) => server({ branchNamingMode })}
          />
        </Row>
        {s.branchNamingMode === 'custom' ? (
          <Row label={t('命名规则', 'Branch instructions')} setting="branchNameInstructions">
            <Field
              label={t('命名规则', 'Instructions')}
              lines
              value={s.branchNameInstructions}
              onChange={(branchNameInstructions) => server({ branchNameInstructions })}
            />
          </Row>
        ) : (
          <Row label={t('分支前缀', 'Branch prefix')} setting="branchNamePrefix">
            <Field
              label={t('分支前缀', 'Prefix')}
              value={s.branchNamePrefix}
              onChange={(branchNamePrefix) => server({ branchNamePrefix })}
            />
          </Row>
        )}
      </Group>
      <Group>
        <Row label={t('PR 合并方式', 'PR merge method')} setting="pullRequestMergeMethod">
          <Select
            label={t('合并方式', 'Merge method')}
            value={s.pullRequestMergeMethod ?? ''}
            onChange={(next) =>
              server({ pullRequestMergeMethod: (next as 'squash' | 'merge' | 'rebase') || null })
            }
            items={[
              { value: '', label: t('跟随仓库', 'Repository default') },
              ...['squash', 'merge', 'rebase'].map((value) => ({
                value,
                label: value[0]!.toUpperCase() + value.slice(1),
              })),
            ]}
          />
        </Row>
        <Row label={t('合并后整理线程', 'Settle threads on merge')} setting="sidebarAutoSettleOnMerge">
          <Toggle
            label={t('整理线程', 'Settle')}
            value={s.sidebarAutoSettleOnMerge}
            onChange={(sidebarAutoSettleOnMerge) => server({ sidebarAutoSettleOnMerge })}
          />
        </Row>
        <Row label={t('合并后清理工作树', 'Clean up worktree after merge')} setting="worktreeCleanup">
          <Toggle
            label={t('清理工作树', 'Cleanup')}
            value={s.worktreeCleanup?.mode !== 'off' && rules.worktreeOnMerge}
            onChange={(worktreeOnMerge) =>
              server({
                worktreeCleanup: {
                  mode: 'custom',
                  rules: {
                    worktreeOnMerge,
                    worktreeKeepWhen: rules.worktreeKeepWhen,
                    worktreeAfterDays: rules.worktreeAfterDays,
                    worktreeSettledAfterDays: rules.worktreeSettledAfterDays,
                    worktreeOnDelete: rules.worktreeOnDelete,
                    worktreeUnchanged: rules.worktreeUnchanged,
                  },
                },
              })
            }
          />
        </Row>
        <Row label={t('提交与 PR 书写规范', 'Commit and PR style')} setting="sourceControlWritingStyle">
          <Choice
            label={t('书写规范', 'Style')}
            value={style.mode}
            options={{
              repo_conventions: t('仓库惯例', 'Repository conventions'),
              conventional_commits: 'Conventional Commits',
              custom: t('自定义', 'Custom'),
            }}
            onChange={(mode) => server({ sourceControlWritingStyle: { ...style, mode } })}
          />
          {style.mode === 'custom' && (
            <Field
              lines
              label={t('书写规范', 'Instructions')}
              value={style.customInstructions}
              onChange={(customInstructions) =>
                server({ sourceControlWritingStyle: { ...style, customInstructions } })
              }
            />
          )}
        </Row>
      </Group>
    </>
  );
}
function Hosting() {
  const { api, config, t, scoped, query, run } = useSettings();
  if (scoped || !fuzzy(t('GitHub 托管凭据 账号 令牌', 'GitHub hosting accounts tokens'), query)) return null;
  // 仅使用驱动声明的凭据字段。已存令牌由引擎返回占位标记，更新其他主机时须原样保留。
  const github = config.settings.sourceControlHosts.github;
  const hosts = (github?.hosts ?? {}) as Record<string, { account?: string; enabled: boolean }>;
  const tokens = (github?.tokens ?? {}) as Record<string, string>;
  const save = (next: typeof hosts, credentials: typeof tokens) =>
    run(
      () =>
        api.updateSettings({
          patch: { sourceControlHosts: { github: { hosts: next, tokens: credentials } } },
        }),
      t('已保存', 'Saved'),
    );
  return (
    <div className="ps-block">
      <h2>GitHub</h2>
      {[...new Set([...Object.keys(hosts), ...Object.keys(tokens)])].map((host) => (
        <div className="ps-row" key={host}>
          <span>
            {host}
            <small>{hosts[host]?.account}</small>
          </span>
          <Toggle
            label={host}
            value={hosts[host]?.enabled ?? true}
            onChange={(enabled) => save({ ...hosts, [host]: { ...hosts[host], enabled } }, tokens)}
          />
          <Remove
            onRemove={() => {
              const choices = { ...hosts },
                secrets = { ...tokens };
              delete choices[host];
              delete secrets[host];
              void save(choices, secrets);
            }}
          />
        </div>
      ))}
      <details className="ps-add">
        <summary>
          <Plus />
          {t('绑定或更新托管账号', 'Link or update account')}
        </summary>
        <form
          className="ps-form"
          onSubmit={async (e) => {
            const f = formValues(e),
              form = e.currentTarget,
              host = f('host').toLowerCase(),
              account = f('account'),
              token = f('token');
            form.reset();
            await save(
              { ...hosts, [host]: { enabled: true, ...(account ? { account } : {}) } },
              token ? { ...tokens, [host]: token } : tokens,
            );
          }}
        >
          <label className="ps-control">
            {t('托管主机名', 'Host name')}
            <input required name="host" pattern="[A-Za-z0-9.\-]+" />
          </label>
          <label className="ps-control">
            {t('CLI 账号', 'CLI account')}
            <input name="account" />
          </label>
          <label className="ps-control ps-wide">
            {t('更新访问令牌', 'Replace access token')}
            <input name="token" type="password" autoComplete="new-password" />
          </label>
          <div className="ps-inline">
            <button className="primary">{t('保存', 'Save')}</button>
          </div>
        </form>
      </details>
    </div>
  );
}
