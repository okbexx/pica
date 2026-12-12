import { Select } from '../ui/Select.tsx';
import { gatewayBase } from '@t3tools/contracts';
import type { ProviderDialog } from '@pica/desktop/contract';
import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, ArrowUp, Star } from 'lucide-react';
import { Icon, uid } from '../ui.tsx';
import type { Config, Preferences, ProductOutput, Translate } from '../shared.ts';
import {
  useSettings,
  Field,
  Choice,
  Model,
  Reset,
  Toggle,
  Remove,
  Row,
  formValues,
  fuzzy,
  type Update,
  type Overrides,
} from './common.tsx';
import { Basic } from './Basics.tsx';
import { Library } from './Library.tsx';
type Provider = Config['providers'][number];
type Accounts = ProductOutput['providerAccounts'];
type Account = Accounts['instances'][number];
const gateway = 'openai-compatible';
const invalidEndpoint = (t: Translate) =>
  t(
    '请填写不含凭据、参数或片段的 HTTPS 或本机回环 HTTP 地址',
    'Use HTTPS or loopback HTTP without credentials, query or fragment',
  );
function isEnabled(p: Provider, overrides: Overrides) {
  const instances = overrides.providerInstances ?? {};
  return instances[p.instanceId as keyof typeof instances]?.enabled ?? p.enabled;
}
function Limits({ windows }: { windows: NonNullable<Account['usageLimits']>['windows'] }) {
  const { locale, t } = useSettings();
  const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return windows.map((w) => (
    <div className="ps-inline" key={w.id}>
      {w.label}
      <progress value={w.usedPercent} max={100} />
      {t(`已用 ${percent.format(w.usedPercent)}%`, `${percent.format(w.usedPercent)}% used`)}
      {w.resetsAt && (
        <small>
          {t('重置', 'Resets')} {new Date(w.resetsAt).toLocaleString(locale)}
        </small>
      )}
    </div>
  ));
}
function Endpoint({ value }: { value?: string }) {
  const { t } = useSettings();
  return (
    <input
      type="url"
      name="baseUrl"
      required
      autoComplete="off"
      defaultValue={value}
      aria-label={t('网关 API 根地址', 'Gateway API base URL')}
      placeholder="https://example.com/v1"
    />
  );
}
function Instance({
  provider: p,
  account,
  reload,
}: {
  provider: Provider;
  account: Account | undefined;
  reload: () => Promise<void>;
}) {
  const { api, config, scoped, t, run, server, overrides, report, theme, locale } = useSettings();
  const id = p.instanceId;
  const [expanded, expand] = useState(false);
  const instances = config.settings.providerInstances;
  const existing = instances[id as keyof typeof instances];
  const overridesById = overrides.providerInstances ?? {};
  const enabled = isEnabled(p, overrides);
  const isGateway = p.driver === gateway;
  const refresh = async () => {
    try {
      await api.refreshProviders({ instanceId: id, refreshModels: true });
    } finally {
      await reload();
    }
  };
  const open = (action: ProviderDialog['action'], methodId?: string) =>
    run(async () => {
      const result = await api.desktop.openProviderDialog({
        instanceId: id,
        action,
        methodId,
        locale,
        theme,
      });
      if (result === 'completed') await refresh();
      else await reload();
    });
  const favorites = config.settings.favorites ?? [];
  const mutate = (providerInstanceMutation: NonNullable<Update['providerInstanceMutation']>) =>
    run(() => api.updateSettings({ patch: {}, providerInstanceMutation }), t('已保存', 'Saved'));
  const instance = existing ?? { driver: p.driver };
  const settings =
    instance.config && typeof instance.config === 'object'
      ? (instance.config as Record<string, unknown>)
      : {};
  const custom: unknown[] = Array.isArray(settings.customModels) ? settings.customModels : [];
  const slug = (entry: unknown) =>
    typeof entry === 'string'
      ? entry
      : entry && typeof entry === 'object' && 'slug' in entry
        ? String(entry.slug)
        : '';
  return (
    <div className="ps-instance">
      <div className="ps-row">
        <span>
          <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {p.displayName ?? id}
            <span aria-hidden>{expanded ? '⌄' : '›'}</span>
          </button>
          {enabled && (
            <small>
              {[
                p.availability === 'unavailable'
                  ? t('驱动不可用', 'Driver unavailable')
                  : p.status === 'error'
                    ? t('连接失败', 'Connection failed')
                    : '',
                p.auth.status === 'authenticated'
                  ? t('已登录', 'Signed in')
                  : p.auth.status === 'unauthenticated' && !isGateway
                    ? t('未登录', 'Signed out')
                    : '',
                p.models.length ? t(`${p.models.length} 个模型`, `${p.models.length} models`) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          )}
        </span>
        {enabled && (
          <Icon title={t('刷新模型', 'Refresh models')} onClick={() => run(refresh)}>
            <RefreshCw />
          </Icon>
        )}
        <Toggle
          label={id}
          value={enabled}
          onChange={(value) =>
            scoped
              ? server({ providerInstances: { ...overridesById, [id]: { enabled: value } } })
              : mutate({ operation: 'upsert', instanceId: id, instance: { ...instance, enabled: value } })
          }
        />
        {scoped && Object.hasOwn(overridesById, id) && (
          <button
            onClick={() =>
              server({
                providerInstances: Object.fromEntries(
                  Object.entries(overridesById).filter(([key]) => key !== id),
                ),
              })
            }
          >
            {t('重置', 'Reset')}
          </button>
        )}
      </div>
      {expanded && (
        <div className="ps-instance-details">
          <small>
            {[account?.account?.replace(/^[^@]+@/, '•••@'), p.version, p.message].filter(Boolean).join(' · ')}
          </small>
          {enabled && account?.usageLimits && <Limits windows={account.usageLimits.windows} />}
          {!scoped && (
            <>
              {enabled && account?.enabled && (
                <div className="ps-inline ps-account">
                  {account.canLogin &&
                    (account.methods.length ? (
                      account.methods.map((method) => (
                        <button key={method.id} onClick={() => open('login', method.id)}>
                          {t('登录', 'Sign in')} · {method.name}
                        </button>
                      ))
                    ) : (
                      <button onClick={() => open('login')}>{t('登录', 'Sign in')}</button>
                    ))}
                  {account.canLogout && (
                    <button onClick={() => open('logout')}>{t('退出登录', 'Sign out')}</button>
                  )}
                  {account.canSetSecret && (
                    <button onClick={() => open('setSecret')}>
                      {account.hasSecret ? t('更换密钥', 'Replace key') : t('设置密钥', 'Set key')}
                    </button>
                  )}
                  {account.canSetSecret && account.hasSecret && (
                    <button onClick={() => open('clearSecret')}>{t('清除密钥', 'Clear key')}</button>
                  )}
                </div>
              )}
              <form
                key={JSON.stringify([p.displayName, settings.baseUrl, settings.binaryPath])}
                onSubmit={async (e) => {
                  const form = e.currentTarget,
                    f = formValues(e);
                  const next = { ...settings };
                  if (isGateway) {
                    const baseUrl = gatewayBase(f('baseUrl'));
                    if (!baseUrl) return report(invalidEndpoint(t));
                    if (baseUrl !== account?.baseUrl && (!account || account.hasSecret))
                      return report(
                        t('换址前请先清除原密钥', 'Clear the existing key before changing the address'),
                      );
                    next.baseUrl = baseUrl;
                  } else {
                    const model = f('model');
                    if (model && !custom.some((item) => slug(item) === model))
                      next.customModels = [...custom, model];
                    if (f('binary')) next.binaryPath = f('binary');
                    else delete next.binaryPath;
                  }
                  if (
                    await mutate({
                      operation: 'upsert',
                      instanceId: id,
                      instance: { ...instance, displayName: f('name'), config: next },
                    })
                  )
                    form.reset();
                }}
              >
                <input
                  name="name"
                  required
                  defaultValue={p.displayName ?? id}
                  placeholder={t('实例名称', 'Display name')}
                />
                {isGateway ? (
                  <Endpoint value={String(settings.baseUrl ?? '')} />
                ) : (
                  <>
                    <input
                      name="binary"
                      defaultValue={typeof settings.binaryPath === 'string' ? settings.binaryPath : ''}
                      placeholder={t('CLI 可执行路径', 'CLI executable')}
                    />
                    <input name="model" placeholder={t('添加自定义模型 ID', 'Add custom model ID')} />
                  </>
                )}
                <div className="ps-inline">
                  <button className="primary">{t('保存', 'Save')}</button>
                  {existing && (
                    <Remove
                      onRemove={() => {
                        if (isGateway && (!account || account.hasSecret))
                          return report(t('删除前请先清除原密钥', 'Clear the existing key before removal'));
                        void mutate({ operation: 'remove', instanceId: id });
                      }}
                    />
                  )}
                </div>
              </form>
              {custom.map((entry, i) => (
                <div key={i} className="ps-row">
                  <span>
                    {slug(entry)} <small>{t('自定义模型', 'Custom model')}</small>
                  </span>
                  <Remove
                    onRemove={() =>
                      mutate({
                        operation: 'upsert',
                        instanceId: id,
                        instance: {
                          ...instance,
                          config: { ...settings, customModels: custom.filter((_, index) => index !== i) },
                        },
                      })
                    }
                  />
                </div>
              ))}
              {p.models.map((m) => {
                const yes = favorites.some((f) => f.provider === id && f.model === m.slug);
                return (
                  <button
                    className="ps-favorite"
                    key={m.slug}
                    onClick={() =>
                      run(() =>
                        api.updateSettings({
                          patch: {
                            favorites: yes
                              ? favorites.filter((f) => f.provider !== id || f.model !== m.slug)
                              : [...favorites, { provider: id, model: m.slug }],
                          },
                        }),
                      )
                    }
                  >
                    <Star fill={yes ? 'currentColor' : 'none'} />
                    {m.name}
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
export function Providers() {
  const { config, t, run, api, server, scoped, overrides, query, report } = useSettings();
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
  const [driver, choose] = useState(gateway);
  const visible = config.providers.filter((p) =>
    fuzzy(
      [
        p.displayName,
        p.driver,
        p.instanceId,
        ...p.models.map((m) => m.name),
        t('模型收藏 密钥 登录 认证 配额 限额 网关 实例', 'Favorites keys authentication limits instance'),
      ].join(' '),
      query,
    ),
  );
  const enabled = (p: Provider) => isEnabled(p, overrides);
  const inactive = visible.filter((p) => !enabled(p));
  const row = (p: Provider) => (
    <Instance
      key={p.instanceId}
      provider={p}
      account={accounts?.instances.find((a) => a.instanceId === p.instanceId)}
      reload={reload}
    />
  );
  return (
    <>
      <Row label={t('默认模型与推理档位', 'Default model and reasoning')} setting="defaultModelSelection">
        <Model value={selected} onChange={(value) => server({ defaultModelSelection: value ?? null })} />
      </Row>
      {visible.filter(enabled).map(row)}
      {!!inactive.length && (
        <details open={!!query}>
          <summary>
            {t('未启用', 'Inactive')} · {inactive.length}
          </summary>
          {inactive.map(row)}
        </details>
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
      {!scoped &&
        fuzzy(
          t('添加 Provider 实例 OpenAI 兼容网关', 'Add provider instance OpenAI-compatible gateway'),
          query,
        ) && (
          <details>
            <summary>
              <Plus />
              {t('添加实例', 'Add instance')}
            </summary>
            <form
              onSubmit={async (e) => {
                const f = formValues(e),
                  form = e.currentTarget;
                const baseUrl = gatewayBase(f('baseUrl'));
                if (driver === gateway && !baseUrl) return report(invalidEndpoint(t));
                if (
                  await run(() =>
                    api.updateSettings({
                      patch: {},
                      providerInstanceMutation: {
                        operation: 'create',
                        instanceId: 'p-' + uid(),
                        instance: {
                          driver,
                          displayName: f('name'),
                          enabled: true,
                          ...(baseUrl ? { config: { baseUrl } } : {}),
                        },
                      },
                    }),
                  )
                ) {
                  form.reset();
                  form.closest('details')!.open = false;
                }
              }}
            >
              <Select
                name="driver"
                label={t('服务类型', 'Provider type')}
                value={driver}
                onChange={choose}
                items={[...new Set([gateway, ...config.providers.map((p) => p.driver)])].map((value) => ({
                  value,
                  label: value === gateway ? t('OpenAI 兼容网关', 'OpenAI-compatible') : value,
                }))}
              />
              <input name="name" required placeholder={t('名称', 'Name')} />
              {driver === gateway && <Endpoint />}
              <button className="primary">{t('添加', 'Add')}</button>
            </form>
          </details>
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
          <input required name="name" autoFocus placeholder={t('预设名', 'Preset name')} />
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
                  <Field
                    label={t('角色名', 'Role name')}
                    value={r.name}
                    onChange={(name) => patch({ name })}
                  />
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
                  <Field
                    label={t('任务', 'Task')}
                    lines
                    value={r.task}
                    onChange={(task) => patch({ task })}
                  />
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
          <details>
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
              <input required name="name" placeholder={t('名称', 'Name')} />
              <textarea name="task" required placeholder={t('任务', 'Task')} />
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
      <Row label={t('默认审批策略', 'Default permissions')} setting="defaultRuntimeMode">
        <Choice
          label="Permissions"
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
      <Basic label={t('重复打回时提议规则', 'Suggest rules for repeated corrections')} pref="suggestRules" />
      {v.suggestRules && (
        <Basic label={t('打回次数', 'Correction threshold')} pref="seenThreshold" range={[2, 10000]} />
      )}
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
            <details>
              <summary>{t('提议规则', 'Propose rule')}</summary>
              <form
                onSubmit={async (e) => {
                  const f = formValues(e),
                    form = e.currentTarget;
                  if (await edit({ type: 'rule.suggest', id: uid(), scope: f('scope'), text: f('text') }))
                    form.reset();
                }}
              >
                <input required name="scope" defaultValue={project.title} />
                <textarea required name="text" />
                <button>{t('提交待审', 'Submit for review')}</button>
              </form>
            </details>
          </div>
        )}
      <Basic pref="memoryEnabled" label={t('使用项目记忆', 'Use project memory')} />
      {project && <Library memory />}
    </>
  );
}
