import { ProviderInstanceId } from '@t3tools/contracts';
import type { ProviderDialog } from '@pica/desktop/contract';
import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  ChevronDown,
  CircleUserRound,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { diagnostic, providerEnabled, providerProblem } from '../models.ts';
import { Icon, uid } from '../ui.tsx';
import type { Config, Preferences, ProductOutput, Translate } from '../shared.ts';
import {
  useSettings,
  Field,
  Group,
  Choice,
  Model,
  Reset,
  Toggle,
  Remove,
  Row,
  formValues,
  fuzzy,
  type Update,
} from './common.tsx';
import { Basic } from './Basics.tsx';
import { Library } from './Library.tsx';
import { AddInstance, Connection } from './ProviderFields.tsx';
import { driverName, gateway, ProviderIcon } from '../ui/ProviderIcon.tsx';
import { ProviderModels } from './ProviderModels.tsx';

type Provider = Config['providers'][number];
type Accounts = ProductOutput['providerAccounts'];
type Account = Accounts['instances'][number];
function Limits({ windows }: { windows: NonNullable<Account['usageLimits']>['windows'] }) {
  const { locale, t } = useSettings();
  const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <div className="ps-limits">
      {windows.map((w) => (
        <div className="ps-limit" key={w.id}>
          <span>{w.label}</span>
          <progress value={w.usedPercent} max={100} aria-label={w.label} />
          <span>{t(`已用 ${percent.format(w.usedPercent)}%`, `${percent.format(w.usedPercent)}% used`)}</span>
          {w.resetsAt && (
            <small>
              {t('重置', 'Resets')} {date.format(new Date(w.resetsAt))}
            </small>
          )}
        </div>
      ))}
    </div>
  );
}
function Install({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const { api, t, run, report } = useSettings();
  const instanceId = ProviderInstanceId.make(id);
  const [state, set] = useState<ProductOutput['providerInstall']>();
  const [pending, wait] = useState(false);
  const active = state && ['downloading', 'extracting', 'verifying'].includes(state.phase);
  const install = async (operationId?: string) => {
    wait(true);
    await run(async () => {
      set(
        await api.product.providerInstall(
          operationId ? { instanceId, action: 'cancel', operationId } : { instanceId, action: 'start' },
        ),
      );
    });
    wait(false);
  };
  useEffect(() => {
    if (state?.phase === 'succeeded') {
      void run(refresh);
      return;
    }
    if (pending || (state && !active)) return;
    let live = true;
    const timer = setTimeout(
      () => {
        api.product
          .providerInstall({ instanceId, action: 'read' })
          .then((value) => {
            if (live) set(value);
          })
          .catch(report);
      },
      state ? 750 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, state, pending]);
  const label =
    state?.phase === 'verifying'
      ? t('校验中', 'Verifying')
      : state?.phase === 'extracting'
        ? t('解压中', 'Extracting')
        : t('下载中', 'Downloading');
  return (
    <div className="ps-install">
      {active ? (
        <>
          <span role="status">{label}</span>
          <progress
            aria-label={label}
            value={state.phase === 'downloading' && state.totalBytes ? state.downloadedBytes : undefined}
            max={state.totalBytes || 1}
          />
          {state.operationId && (
            <button disabled={pending} onClick={() => install(state.operationId!)}>
              <X />
              {t('取消安装', 'Cancel installation')}
            </button>
          )}
        </>
      ) : (
        <button disabled={!state || pending} onClick={() => install()}>
          <Download />
          {t('安装官方运行时', 'Install official runtime')}
        </button>
      )}
      {state?.phase === 'failed' && state.message && <small role="alert">{diagnostic(state.message)}</small>}
    </div>
  );
}
function health(p: Provider, t: Translate) {
  const issue = providerProblem(p, t);
  if (p.availability === 'unavailable') return { tone: 'danger', label: issue };
  if (!p.enabled || p.status === 'disabled')
    return { tone: 'warning', label: t('全局未启用', 'Disabled globally') };
  if (!p.installed) {
    if (p.status === 'warning' && /checking|not been checked/i.test(p.message ?? ''))
      return { tone: 'muted', label: issue };
    return { tone: 'danger', label: t('未安装', 'Not installed') };
  }
  if (p.auth.status === 'unauthenticated')
    return {
      tone: 'warning',
      label: p.driver === gateway ? t('需密钥', 'Key required') : t('需登录', 'Sign in required'),
    };
  if (p.status === 'error') return { tone: 'danger', label: t('异常', 'Error') };
  if (issue || p.status === 'warning')
    return { tone: 'warning', label: t('需检查', 'Check required'), detail: issue };
  return {
    tone: 'success',
    label: p.auth.status === 'authenticated' ? t('已登录', 'Signed in') : t('已就绪', 'Ready'),
  };
}
function AccountActions({
  provider: p,
  account,
  install,
  refresh,
  reload,
}: {
  provider: Provider;
  account: Account | undefined;
  install: boolean;
  refresh: () => Promise<void>;
  reload: () => Promise<void>;
}) {
  const { api, scoped, t, run, theme, locale } = useSettings();
  const open = (action: ProviderDialog['action'], methodId?: string) =>
    run(async () => {
      const result = await api.desktop.openProviderDialog({
        instanceId: p.instanceId,
        action,
        methodId,
        locale,
        theme,
      });
      if (result === 'completed') await refresh();
      else await reload();
    });
  const identity = account?.account?.replace(/^[^@]+@/, '•••@');
  const windows = account?.usageLimits?.windows;
  return (
    <div className="ps-account">
      {identity && (
        <span className="ps-identity">
          <CircleUserRound />
          {identity}
        </span>
      )}
      {!scoped && install && <Install id={p.instanceId} refresh={refresh} />}
      {!scoped && account?.enabled && (
        <>
          {account.canLogin &&
            (account.methods.length ? (
              account.methods.map((method) => (
                <button key={method.id} title={method.name} onClick={() => open('login', method.id)}>
                  <LogIn />
                  {t('登录', 'Sign in')}
                  {account.methods.length > 1 && ` · ${method.name}`}
                </button>
              ))
            ) : (
              <button onClick={() => open('login')}>
                <LogIn />
                {t('登录', 'Sign in')}
              </button>
            ))}
          {account.canLogout && (
            <button onClick={() => open('logout')}>
              <LogOut />
              {t('退出登录', 'Sign out')}
            </button>
          )}
          {account.canSetSecret && (
            <button onClick={() => open('setSecret')}>
              <KeyRound />
              {account.hasSecret ? t('更换密钥', 'Replace key') : t('设置密钥', 'Set key')}
            </button>
          )}
          {account.canSetSecret && account.hasSecret && (
            <button onClick={() => open('clearSecret')}>{t('清除密钥', 'Clear key')}</button>
          )}
        </>
      )}
      {!!windows?.length && <Limits windows={windows} />}
    </div>
  );
}
const capability: Record<string, string> = {
  cursor: 'SDK',
  opencode: 'CLI / HTTP',
  antigravity: 'ACP',
  acpRegistry: 'ACP',
  [gateway]: 'API',
};
function Instance({
  provider: p,
  account,
  reload,
  expanded,
  expand,
}: {
  provider: Provider;
  account: Account | undefined;
  reload: () => Promise<void>;
  expanded: boolean;
  expand: (next: boolean, focus?: boolean) => void;
}) {
  const { api, config, project, scoped, t, run, server, overrides, report } = useSettings();
  const id = p.instanceId;
  const panelId = useId();
  const instances = config.settings.providerInstances;
  const existing = instances[id as keyof typeof instances];
  const overridesById = overrides.providerInstances ?? {};
  const enabled = providerEnabled(config, p, scoped ? project : null);
  const isGateway = p.driver === gateway;
  const [refreshing, busy] = useState(false);
  const state = health(p, t);
  const reason = p.unavailableReason ?? p.message ?? state.detail;
  const refresh = async () => {
    busy(true);
    try {
      await api.refreshProviders({ instanceId: id, refreshModels: true });
    } finally {
      busy(false);
      await reload();
    }
  };
  const mutate = (
    providerInstanceMutation: NonNullable<Update['providerInstanceMutation']>,
    patch: Update['patch'] = {},
  ) =>
    run(
      async () => {
        await api.updateSettings({ patch, providerInstanceMutation });
        if (
          providerInstanceMutation.operation === 'upsert' &&
          providerInstanceMutation.instance.enabled !== false
        )
          await api.refreshProviders({ instanceId: id });
        await reload();
      },
      t('已保存', 'Saved'),
    );
  const instance = existing ?? { driver: p.driver };
  const settings =
    instance.config && typeof instance.config === 'object'
      ? (instance.config as Record<string, unknown>)
      : {};
  const custom: unknown[] = Array.isArray(settings.customModels) ? settings.customModels : [];
  const save = (
    config: Record<string, unknown>,
    displayName = instance.displayName,
    patch?: Update['patch'],
  ) => mutate({ operation: 'upsert', instanceId: id, instance: { ...instance, displayName, config } }, patch);
  const canRemoveGateway = !!account && !account.hasSecret;
  const name = p.displayName || driverName(p.driver, t);
  const hasDetails =
    !scoped || !!p.models.length || (enabled && !!(account?.account || account?.usageLimits?.windows.length));
  return (
    <article className="ps-instance" data-expanded={expanded && hasDetails} data-instance={id}>
      <div className="ps-instance-head">
        <button
          className="ps-disclose"
          aria-expanded={hasDetails ? expanded : undefined}
          aria-controls={expanded && hasDetails ? panelId : undefined}
          disabled={!hasDetails}
          onClick={() => expand(!expanded)}
        >
          <span className="ps-provider-icon">
            <ProviderIcon driver={p.driver} />
          </span>
          <strong>{name}</strong>
          {enabled ? (
            <>
              {p.version && <code>{p.version.replace(/^v?(?=\d)/, 'v')}</code>}
              <span className="ps-status" data-tone={state.tone}>
                {state.label}
              </span>
              {!expanded && p.models.length > 0 && (
                <span className="ps-model-count">
                  {t(
                    `${p.models.length} 个模型`,
                    `${p.models.length} ${p.models.length === 1 ? 'model' : 'models'}`,
                  )}
                </span>
              )}
            </>
          ) : (
            <span className="ps-capability">{capability[p.driver] ?? 'CLI'}</span>
          )}
          {hasDetails && <ChevronDown />}
        </button>
        {enabled && (
          <Icon
            disabled={refreshing}
            aria-busy={refreshing}
            title={`${t('刷新模型', 'Refresh models')} · ${name}`}
            onClick={() => run(refresh)}
          >
            <RefreshCw />
          </Icon>
        )}
        {scoped && Object.hasOwn(overridesById, id) && (
          <Icon
            title={`${t('重置项目覆写', 'Reset project override')} · ${name}`}
            onClick={() =>
              server({
                providerInstances: Object.fromEntries(
                  Object.entries(overridesById).filter(([key]) => key !== id),
                ),
              })
            }
          >
            <RotateCcw />
          </Icon>
        )}
        <Toggle
          label={name}
          value={enabled}
          onChange={async (value) => {
            const ok = scoped
              ? await server({ providerInstances: { ...overridesById, [id]: { enabled: value } } })
              : await mutate({
                  operation: 'upsert',
                  instanceId: id,
                  instance: { ...instance, enabled: value },
                });
            if (ok) expand(value, true);
          }}
        />
      </div>
      {enabled && reason && state.tone !== 'success' && state.tone !== 'muted' && (
        <div className="ps-provider-notice" data-tone={state.tone}>
          <AlertCircle />
          <span>{diagnostic(reason)}</span>
        </div>
      )}
      {expanded && hasDetails && (
        <div className="ps-instance-details" id={panelId}>
          {enabled && (
            <AccountActions
              provider={p}
              account={account}
              refresh={refresh}
              reload={reload}
              install={!!(p.enabled && !p.installed && p.setup?.canInstall && !settings.binaryPath)}
            />
          )}
          {enabled && !scoped && !p.installed && p.driver === 'antigravity' && (
            <small className="ps-path-hint">
              {t(
                '自定义路径请选择与 localharness_external 同目录的 agy_acp_server.par。',
                'For a custom path, select agy_acp_server.par beside localharness_external.',
              )}
            </small>
          )}
          <ProviderModels
            provider={p}
            custom={custom}
            canAdd={!isGateway && p.driver !== 'antigravity'}
            save={(customModels, patch) => save({ ...settings, customModels }, instance.displayName, patch)}
          />
          {!scoped && (
            <Connection
              driver={p.driver}
              name={name}
              settings={settings}
              canChangeUrl={(url) => canRemoveGateway || url === account?.baseUrl}
              save={(displayName, config) => save(config, displayName)}
              builtin={id === p.driver}
              remove={
                existing
                  ? () => {
                      if (isGateway && !canRemoveGateway)
                        return report(t('删除前请先清除原密钥', 'Clear the existing key before removal'));
                      void mutate({ operation: 'remove', instanceId: id });
                    }
                  : undefined
              }
            />
          )}
        </div>
      )}
    </article>
  );
}
export function Providers() {
  const { config, t, api, server, scoped, project, overrides, query, report } = useSettings();
  const selected = Object.hasOwn(overrides, 'defaultModelSelection')
    ? overrides.defaultModelSelection
    : config.settings.defaultModelSelection;
  const [accounts, set] = useState<Accounts>();
  const version = useRef(0);
  const reload = async () => {
    const token = ++version.current;
    const result = await api.product.providerAccounts({});
    if (token === version.current) set(result);
  };
  useEffect(() => {
    void reload().catch(report);
    return () => {
      version.current++;
    };
  }, [config.providers, config.usageLimitSources]);
  const visible = config.providers.filter((p) =>
    fuzzy(
      [
        p.displayName,
        p.driver,
        p.instanceId,
        ...p.models.flatMap((m) => [m.name, m.slug]),
        t(
          '模型收藏 密钥 登录 认证 配额 限额 网关 实例 自定义 连接 高级配置 路径',
          'Favorites keys authentication limits instance custom connection advanced path',
        ),
      ].join(' '),
      query,
    ),
  );
  const enabled = visible.filter((p) => providerEnabled(config, p, scoped ? project : null));
  const inactive = visible.filter((p) => !providerEnabled(config, p, scoped ? project : null));
  const [open, setOpen] = useState<string | null>(enabled[0]?.instanceId ?? null);
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const head = document.querySelector<HTMLElement>(`[data-instance="${CSS.escape(id)}"] .ps-instance-head`);
    if (!head) return;
    pendingFocus.current = null;
    head.querySelector<HTMLElement>('.ps-switch')?.focus({ preventScroll: true });
    head.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [open, config.providers, overrides]);
  const row = (p: Provider) => (
    <Instance
      key={p.instanceId}
      provider={p}
      account={accounts?.instances.find((a) => a.instanceId === p.instanceId)}
      reload={reload}
      expanded={open === p.instanceId}
      expand={(next, focus) => {
        if (focus) pendingFocus.current = p.instanceId;
        setOpen(next ? p.instanceId : null);
      }}
    />
  );
  return (
    <>
      {!scoped &&
        fuzzy(
          t('添加 Provider 实例 OpenAI 兼容网关', 'Add provider instance OpenAI-compatible gateway'),
          query,
        ) && (
          <AddInstance
            created={(id) => {
              pendingFocus.current = id;
              setOpen(id);
            }}
          />
        )}
      <Row label={t('默认模型与推理档位', 'Default model and reasoning')} setting="defaultModelSelection">
        <Model value={selected} onChange={(value) => server({ defaultModelSelection: value ?? null })} />
      </Row>
      {enabled.map(row)}
      {!!inactive.length && (
        <div className="ps-inactive">
          <h2>
            {t('未启用', 'Inactive')}
            <span>{inactive.length}</span>
          </h2>
          {inactive.map(row)}
        </div>
      )}
      {!query &&
        accounts?.sources.map(
          (source) =>
            source.accounts.some((a) => a.usageLimits.windows.length) && (
              <details key={source.id}>
                <summary>{source.label}</summary>
                {source.accounts.map(
                  (a) =>
                    !!a.usageLimits.windows.length && (
                      <div key={a.id}>
                        <small>
                          {[a.driver, a.plan, a.email?.replace(/^[^@]+@/, '•••@')]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                        <Limits windows={a.usageLimits.windows} />
                      </div>
                    ),
                )}
              </details>
            ),
        )}
    </>
  );
}
type Preset = Preferences['workflow']['presets'][number];
function Presets() {
  const {
    data: {
      values: { workflow: w },
    },
    configure,
    t,
  } = useSettings();
  const [adding, add] = useState(false);
  const current = w.presets.find((p) => p.id === w.active)!;
  const save = (p: Preset) =>
    configure({ workflow: { ...w, presets: w.presets.map((item) => (item.id === p.id ? p : item)) } });
  const roles = current.roles;
  const roleLabel = (name: string) =>
    (
      ({
        规划: t('规划', 'Planning'),
        开发: t('开发', 'Development'),
        独立复审: t('独立复审', 'Independent review'),
        验证: t('验证', 'Verification'),
      }) as Record<string, string>
    )[name] ?? name;
  return (
    <div className="ps-block">
      <div className="ps-inline">
        <h2>{t('流程预设', 'Presets')}</h2>
        <div className="ps-segment">
          {w.presets.map((p) => (
            <button
              key={p.id}
              aria-pressed={p.id === current.id}
              onClick={() => configure({ workflow: { ...w, active: p.id } })}
            >
              {p.id === 'direct' ? t('极简直连', 'Direct') : p.name}
            </button>
          ))}
        </div>
        <Reset pref="workflow" />
        <button className="ps-end" onClick={() => add(!adding)}>
          <Plus />
          {t('新建预设', 'New preset')}
        </button>
      </div>
      {adding && (
        <form
          onSubmit={async (e) => {
            const f = formValues(e),
              id = uid();
            if (
              await configure({
                workflow: { active: id, presets: [...w.presets, { id, name: f('name'), roles: [] }] },
              })
            )
              add(false);
          }}
        >
          <label className="ps-control ps-grow">
            {t('预设名', 'Preset name')}
            <input required name="name" autoFocus />
          </label>
          <button>{t('创建', 'Create')}</button>
        </form>
      )}
      {current.id !== 'direct' && (
        <>
          {roles.length > 0 && (
            <div className="ps-role ps-heading">
              <span>{t('角色', 'Role')}</span>
              <span>{t('模型与推理档位', 'Model and reasoning')}</span>
              <span>{t('操作', 'Actions')}</span>
            </div>
          )}
          {roles.map((r, i) => {
            const patch = (item: Partial<typeof r>) =>
              save({ ...current, roles: roles.map((x) => (x === r ? { ...x, ...item } : x)) });
            return (
              <div className="ps-role" key={r.id}>
                <details>
                  <summary>{roleLabel(r.name)}</summary>
                  <label className="ps-control">
                    {t('角色名', 'Role name')}
                    <Field
                      label={t('角色名', 'Role name')}
                      value={r.name}
                      onChange={(name) => patch({ name })}
                    />
                  </label>
                  <label className="ps-control">
                    {t('职责', 'Responsibility')}
                    <Choice
                      label={t('职责', 'Responsibility')}
                      value={r.role}
                      options={{
                        general: t('通用', 'General'),
                        research: t('研究', 'Research'),
                        implementation: t('开发', 'Development'),
                        test: t('验证', 'Test'),
                        review: t('复审', 'Review'),
                        design: t('设计', 'Design'),
                      }}
                      onChange={(role) => patch({ role })}
                    />
                  </label>
                  <label className="ps-control">
                    {t('任务', 'Task')}
                    <Field
                      label={t('任务', 'Task')}
                      lines
                      value={r.task}
                      onChange={(task) => patch({ task })}
                    />
                  </label>
                </details>
                <Model value={r.modelSelection} onChange={(modelSelection) => patch({ modelSelection })} />
                <div className="ps-inline">
                  {i > 0 && (
                    <Icon
                      title={t('前移', 'Move up')}
                      onClick={() => {
                        const list = [...roles];
                        list.splice(i, 1);
                        list.splice(i - 1, 0, r);
                        void save({ ...current, roles: list });
                      }}
                    >
                      <ArrowUp />
                    </Icon>
                  )}
                  <Remove onRemove={() => save({ ...current, roles: roles.filter((x) => x !== r) })} />
                </div>
              </div>
            );
          })}
          <details className="ps-add">
            <summary>
              <Plus />
              {t('添加角色', 'Add role')}
            </summary>
            <form
              onSubmit={async (e) => {
                const f = formValues(e),
                  form = e.currentTarget;
                if (
                  await save({
                    ...current,
                    roles: [...roles, { id: uid(), name: f('name'), task: f('task'), role: 'general' }],
                  })
                )
                  form.reset();
              }}
            >
              <label className="ps-control ps-wide">
                {t('角色名', 'Role name')}
                <input required name="name" />
              </label>
              <label className="ps-control ps-wide">
                {t('任务', 'Task')}
                <textarea name="task" required />
              </label>
              <button>{t('添加', 'Add')}</button>
            </form>
          </details>
          {current.id !== 'flow' && w.presets.length > 1 && (
            <div className="ps-inline">
              {current.name}
              <Remove
                onRemove={() => {
                  const presets = w.presets.filter((p) => p !== current);
                  void configure({ workflow: { active: presets[0]!.id, presets } });
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function Workflow() {
  const {
    data: { values: v },
    t,
    book,
    project,
    edit,
    query,
    server,
    overrides,
    config,
  } = useSettings();
  return (
    <>
      {fuzzy(
        [
          t('流程预设 角色 模型 推理档位', 'Workflow presets roles models reasoning'),
          ...v.workflow.presets.flatMap((p) => [p.name, ...p.roles.map((r) => r.name)]),
        ].join(' '),
        query,
      ) && <Presets />}
      <Group>
        <Row label={t('默认审批策略', 'Default permissions')} setting="defaultRuntimeMode">
          <Choice
            label={t('审批策略', 'Permissions')}
            value={overrides.defaultRuntimeMode ?? config.settings.defaultRuntimeMode}
            options={{
              'approval-required': t('需要授权', 'Approval required'),
              'auto-accept-edits': t('自动接受编辑', 'Accept edits'),
              auto: t('自动', 'Auto'),
              'full-access': t('完全访问', 'Full access'),
            }}
            onChange={(defaultRuntimeMode) => server({ defaultRuntimeMode })}
          />
        </Row>
        <Basic
          label={t('重复打回时提议规则', 'Suggest rules for repeated corrections')}
          pref="suggestRules"
        />
        {v.suggestRules && (
          <Basic label={t('打回次数', 'Correction threshold')} pref="seenThreshold" range={[2, 10000]} />
        )}
      </Group>
      {book &&
        project &&
        fuzzy(
          [
            t('项目规则与错题账本 待审 来源 撤销', 'Project rules corrections review source revoke'),
            ...book.rules.map((r) => r.text),
            ...book.suggestions.map((s) => s.text),
          ].join(' '),
          query,
        ) && (
          <div className="ps-block">
            <h2>
              {t('项目规则与错题账本', 'Project rules and corrections')} <small>{project.title}</small>
            </h2>
            {!!book.corrections.length && (
              <details>
                <summary>{t('纠偏记录', 'Corrections')}</summary>
                {book.corrections.map((c) => (
                  <div className="ps-row" key={c.topic}>
                    <span>
                      {c.last}
                      <small>{c.topic}</small>
                    </span>
                    ×{c.seen}
                  </div>
                ))}
              </details>
            )}
            {book.suggestions
              .filter((s) => !s.verdict)
              .map((s) => (
                <div className="ps-row" key={s.id}>
                  <span>
                    {s.text}
                    <small>
                      {s.scope} · {s.source} · {s.seen}
                    </small>
                  </span>
                  {[true, false].map((accept) => (
                    <button
                      key={String(accept)}
                      onClick={() => edit({ type: 'rule.decide', id: s.id, accept })}
                    >
                      {accept ? t('确认写入', 'Accept') : t('拒绝', 'Reject')}
                    </button>
                  ))}
                </div>
              ))}
            {book.rules.map((r) => (
              <div className="ps-row" key={r.id}>
                <span>
                  {r.text}
                  <small>
                    {r.source} · {r.scope}
                  </small>
                </span>
                {r.revokedAt ? (
                  <small>{t('已撤销', 'Revoked')}</small>
                ) : (
                  <>
                    <Toggle
                      label={r.text}
                      value={r.enabled}
                      onChange={(enabled) => edit({ type: 'rule.enable', id: r.id, enabled })}
                    />
                    <button onClick={() => edit({ type: 'rule.revoke', id: r.id })}>
                      {t('撤销', 'Revoke')}
                    </button>
                  </>
                )}
              </div>
            ))}
            <details className="ps-add">
              <summary>
                <Plus />
                {t('提议规则', 'Propose rule')}
              </summary>
              <form
                onSubmit={async (e) => {
                  const f = formValues(e),
                    form = e.currentTarget;
                  if (await edit({ type: 'rule.suggest', id: uid(), scope: f('scope'), text: f('text') }))
                    form.reset();
                }}
              >
                <label className="ps-control ps-wide">
                  {t('作用域', 'Scope')}
                  <input required name="scope" defaultValue={project.title} />
                </label>
                <label className="ps-control ps-wide">
                  {t('规则内容', 'Rule')}
                  <textarea required name="text" />
                </label>
                <button>{t('提交待审', 'Submit for review')}</button>
              </form>
            </details>
          </div>
        )}
      <Group>
        <Basic pref="memoryEnabled" label={t('使用项目记忆', 'Use project memory')} />
      </Group>
      {project && <Library memory />}
    </>
  );
}
