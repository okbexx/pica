import { Combobox } from '../ui/Select.tsx';
import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { Dialog } from '../ui.tsx';
import type { ProductOutput } from '../shared.ts';
import { useSettings, Row, formValues, fuzzy } from './common.tsx';

const Surface = lazy(async () => ({ default: (await import('../Terminal.tsx')).TerminalSurface }));
export function Target() {
  const { api, project, thread, scoped, data, configure, t, report } = useSettings();
  const [view, set] = useState<ProductOutput['delivery']>();
  const selected = data.values.mergeTarget;
  useEffect(() => {
    if (!scoped || !project) return;
    let active = true;
    api.product
      .delivery({ projectId: project.id, threadId: thread?.id })
      .then((x) => {
        if (active) set(x);
      })
      .catch(report);
    return () => {
      active = false;
    };
  }, [scoped, project?.id, thread?.id, selected]);
  if (!scoped || !view?.isRepo) return null;
  const label = t('本地合并目标', 'Local merge target');
  return (
    <Row label={label} pref="mergeTarget" keywords={t('目标分支', 'target branch')}>
      <Combobox
        label={label}
        value={selected ?? ''}
        onChange={(mergeTarget) =>
          mergeTarget ? configure({ mergeTarget }) : configure({}, ['mergeTarget'])
        }
        items={[
          {
            value: '',
            label:
              t('自动', 'Automatic') +
              (view.target && view.targetSource !== 'project' ? ` · ${view.target}` : ''),
          },
          ...(selected && !view.targets.includes(selected)
            ? [
                {
                  value: selected,
                  disabled: true,
                  label: `${selected} · ${t('分支已删除', 'Branch deleted')}`,
                },
              ]
            : []),
          ...view.targets.map((value) => ({ value, label: value })),
        ]}
      />
      {view.targetDirty && <small>{t('目标分支有未提交改动', 'Target has uncommitted changes')}</small>}
    </Row>
  );
}
export function Identity() {
  const { api, project, scoped, t, report, run, query } = useSettings();
  const [identity, set] = useState<ProductOutput['gitIdentity']>();
  const [editing, edit] = useState(false);
  useEffect(() => {
    if (project && scoped) api.product.gitIdentity({ projectId: project.id }).then(set).catch(report);
  }, [project?.id, scoped]);
  if (
    !project ||
    !scoped ||
    !identity?.isRepo ||
    !fuzzy(t('Git 提交身份 姓名 邮箱', 'Git commit identity name email'), query)
  )
    return null;
  return (
    <div className="ps-block">
      <div className="ps-row">
        <span>
          {t('提交身份', 'Commit identity')}
          {!editing && (
            <small>{[identity.name.value, identity.email.value].filter(Boolean).join(' · ')}</small>
          )}
        </span>
        {!editing && (
          <button onClick={() => edit(true)}>{t('设置仓库身份', 'Set repository identity')}</button>
        )}
      </div>
      {editing && (
        <form
          className="ps-form"
          onSubmit={async (e) => {
            const f = formValues(e);
            if (
              await run(
                async () =>
                  set(
                    await api.product.setGitIdentity({
                      projectId: project.id,
                      name: f('name'),
                      email: f('email'),
                    }),
                  ),
                t('已保存到当前仓库', 'Saved to this repository'),
              )
            )
              edit(false);
          }}
        >
          <label className="ps-control">
            {t('姓名', 'Name')}
            <input required name="name" defaultValue={identity.name.value ?? ''} />
          </label>
          <label className="ps-control">
            {t('邮箱', 'Email')}
            <input required type="email" name="email" defaultValue={identity.email.value ?? ''} />
          </label>
          <div className="ps-inline">
            <button className="primary">{t('保存', 'Save')}</button>
            <button type="button" onClick={() => edit(false)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
export function Accounts() {
  const { api, t, project, thread, report, query, preferences, theme } = useSettings();
  const [accounts, set] = useState<ProductOutput['gitAccounts']>([]);
  const [login, show] = useState<{ label: string; session: ProductOutput['loginGitAccount'] }>();
  const [busy, wait] = useState(false);
  const mounted = useRef(false);
  const current = useRef<ProductOutput['loginGitAccount'] | undefined>(undefined);
  const refresh = () => api.product.gitAccounts({}).then(set).catch(report);
  const close = () => {
    const target = current.current;
    if (target) api.closeTerminal({ ...target, deleteHistory: true }).catch(report);
    current.current = undefined;
  };
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
      close();
    };
  }, []);
  const finish = () => {
    close();
    show(undefined);
    void refresh();
  };
  const matches = accounts.filter((a) =>
    fuzzy(`${a.label} ${t('账号 登录 托管', 'account login hosting')}`, query),
  );
  if (!matches.length) return null;
  return (
    <div className="ps-block">
      <div className="ps-inline">
        <h2>{t('托管账号', 'Hosting accounts')}</h2>
        <button className="ps-end" onClick={refresh}>
          <RefreshCw />
          {t('刷新', 'Refresh')}
        </button>
      </div>
      {matches.map((a) => (
        <div className="ps-row" key={a.provider}>
          <span>
            {a.label}
            <small>
              {a.status === 'missing'
                ? t('未安装命令行工具', 'CLI not installed')
                : a.auth === 'authenticated'
                  ? [a.account, a.host].filter(Boolean).join(' · ') || t('已登录', 'Signed in')
                  : a.auth === 'unauthenticated'
                    ? t('未登录', 'Signed out')
                    : t('状态未知', 'Status unknown')}
            </small>
            {a.accounts
              .filter((x) => !x.active)
              .map((x) => (
                <small key={x.host + '/' + x.account}>
                  {x.account} · {x.host}
                  {!x.authenticated && t(' · 需登录', ' · Sign in required')}
                </small>
              ))}
          </span>
          {a.canLogin && (
            <button
              disabled={busy}
              onClick={async () => {
                if (!project || !thread || project.id !== thread.projectId)
                  return report(t('请先选择项目线程', 'Select a project thread first'));
                wait(true);
                try {
                  const session = await api.product.loginGitAccount({
                    projectId: project.id,
                    threadId: thread.id,
                    provider: a.provider,
                  });
                  current.current = session;
                  if (!mounted.current) return close();
                  show({ label: a.label, session });
                } catch (e) {
                  report(e);
                } finally {
                  wait(false);
                }
              }}
            >
              {a.auth === 'authenticated'
                ? t('切换账号', 'Switch account')
                : t('网页登录', 'Sign in with browser')}
            </button>
          )}
        </div>
      ))}
      {login && (
        <Dialog title={login.label} close={finish}>
          <div className="wb-terminal ps-login">
            <Suspense>
              <Surface target={login.session} preferences={preferences} theme={theme} report={report} />
            </Suspense>
          </div>
          <button onClick={finish}>{t('完成并刷新', 'Done and refresh')}</button>
        </Dialog>
      )}
    </div>
  );
}
