import { Tabs } from '../ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import {
  SlidersHorizontal,
  Palette,
  Keyboard,
  Box,
  Workflow as Flow,
  Clock,
  GitPullRequest,
  GitBranch,
  Plug,
  Server,
  Search,
  X,
} from 'lucide-react';
import { Logo, Icon, matches } from '../ui.tsx';
import type { SettingsViewProps, ProductOutput, ProductSnapshot } from '../shared.ts';
import { SettingsContext, type Pref, type Settings, type Overrides, type Update, fuzzy } from './common.tsx';
import { General, Appearance, Shortcuts } from './Basics.tsx';
import { Providers, Workflow } from './Models.tsx';
import { Tasks, Delivery, Git } from './Development.tsx';
import { Extensions, System } from './System.tsx';
import './settings.css';
export default function SettingsView(props: SettingsViewProps & { showProviders: boolean }) {
  return <Panel key={props.project?.id} {...props} />;
}
function Panel(props: SettingsViewProps & { showProviders: boolean }) {
  const { api, project, t, report, notify, refreshSettings, config } = props;
  const [scoped, scope] = useState(false),
    [domain, go] = useState(props.showProviders ? 3 : 0),
    [term, search] = useState(''),
    [data, set] = useState<ProductOutput['preferences']>(),
    [book, read] = useState<ProductSnapshot>();
  const input = useRef<HTMLInputElement>(null),
    area = useRef<HTMLDivElement>(null);
  const projectId = scoped ? project?.id : undefined;
  const overrides: Overrides = projectId
    ? (config.settings.projectSettingsOverrides[
        projectId as keyof typeof config.settings.projectSettingsOverrides
      ] ?? {})
    : {};
  const version = useRef(0);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    const id = ++version.current;
    set(undefined);
    api.product
      .preferences({ projectId })
      .then((v) => {
        if (id === version.current) set(v);
      })
      .catch(report);
  }, [projectId]);
  const reload = async () => {
    if (project) read(await api.product.snapshot({ projectId: project.id }));
  };
  useEffect(() => {
    reload().catch(report);
  }, [project?.id]);
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if (!e.isComposing && !document.querySelector('[data-overlay][data-open]') && matches(e, 'Mod+F')) {
        e.preventDefault();
        input.current?.select();
      }
    }
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  useEffect(() => {
    area.current?.scrollTo(0, 0);
  }, [domain, term, projectId]);
  const run: Settings['run'] = async (action, success) => {
    try {
      await action();
      if (success) notify(success);
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  };
  const configure: Settings['configure'] = (patch, reset) =>
    run(async () => {
      const id = version.current;
      const result = await api.product.configure({ projectId, patch, reset });
      if (id === version.current) set(result);
      await refreshSettings();
    });
  // 上游按项目整项替换，连续修改时从上一次已提交的配置合并。
  const server: Settings['server'] = (patch, reset) => {
    const saved = writes.current.then(async () => {
      if (!projectId) {
        await api.updateSettings({ patch: patch as Update['patch'] });
        return;
      }
      const { projectSettingsOverrides: all } = await api.getSettings();
      const next = { ...all[projectId as keyof typeof all], ...patch };
      if (reset) delete next[reset];
      if (reset === 'providerInstances') next.providerInstances = {};
      await api.updateSettings({ patch: { projectSettingsOverrides: { [projectId]: next } } });
    });
    writes.current = saved.catch(() => {});
    return run(() => saved);
  };
  const edit: Settings['edit'] = (action) =>
    run(async () => {
      if (project) read(await api.product.edit({ projectId: project.id, action }));
    });
  const keys = (Object.keys(data?.sources ?? {}) as Pref[]).filter((k) => data?.sources[k] === 'project');
  const count = keys.length + Object.keys(overrides).length;
  const groups = [
    t('基础体验', 'Basics'),
    t('AI 与流程', 'AI & workflow'),
    t('研发与交付', 'Development'),
    t('互联与系统', 'System'),
  ];
  const names = [
    t('常规与交互', 'General'),
    t('外观与排版', 'Appearance'),
    t('快捷键', 'Shortcuts'),
    t('模型与 Provider', 'Models & providers'),
    t('流程预设与规则', 'Workflows & rules'),
    t('定时任务', 'Scheduled tasks'),
    t('项目与交付动作', 'Projects & delivery'),
    t('源码托管与 Git', 'Source control & Git'),
    t('预览与扩展集成', 'Preview & extensions'),
    t('引擎、远程与存储', 'Engine, remote & storage'),
  ];
  const pages = [
    General,
    Appearance,
    Shortcuts,
    Providers,
    Workflow,
    Tasks,
    Delivery,
    Git,
    Extensions,
    System,
  ];
  const icons = [
    SlidersHorizontal,
    Palette,
    Keyboard,
    Box,
    Flow,
    Clock,
    GitPullRequest,
    GitBranch,
    Plug,
    Server,
  ];
  const query = term.trim();
  return (
    <main className="ps-root">
      <header className="drag ps-titlebar">
        <strong>
          <Logo />
          {t('系统设置', 'Settings')}
        </strong>
        <label>
          <Search />
          <input
            type="search"
            ref={input}
            aria-label={t('搜索设置项', 'Find settings')}
            placeholder={t('搜索设置项…', 'Find settings…')}
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <small>⌘ F</small>
        </label>
        <Tabs
          label={t('作用域', 'Scope')}
          value={Number(scoped)}
          onChange={(v) => scope(v === 1)}
          items={[
            t('全局默认', 'Global'),
            ...(project ? [`${project.title} ${t('覆写', 'Overrides')}`] : []),
          ]}
        />
        {scoped && count > 0 && (
          <button
            className="ps-reset"
            onClick={async () => {
              if (keys.length && !(await configure({}, keys))) return;
              await writes.current;
              if (projectId && Object.keys(overrides).length)
                await run(() =>
                  api.updateSettings({ patch: { projectSettingsOverrides: { [projectId]: null } } }),
                );
            }}
          >
            {t(`重置 ${count} 项`, `Reset ${count}`)}
          </button>
        )}
        <Icon title={t('返回', 'Back')} onClick={props.close}>
          <X />
        </Icon>
      </header>
      <div className="ps-body">
        <nav>
          {groups.map((name, i) => (
            <div key={i}>
              <small>{name}</small>
              {icons.slice(i * 3, i * 3 + 3).map((I, j) => {
                const n = i * 3 + j;
                return (
                  <button
                    key={n}
                    aria-pressed={domain === n && !query}
                    onClick={() => {
                      search('');
                      go(n);
                    }}
                  >
                    <I />
                    {names[n]}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="ps-scroll" ref={area}>
          {data &&
            pages.map((Page, i) =>
              query || domain === i ? (
                <SettingsContext.Provider
                  key={i}
                  value={{
                    ...props,
                    scoped,
                    data,
                    overrides,
                    book,
                    reload,
                    query: fuzzy(names[i]!, query) ? '' : query,
                    domain: i,
                    run,
                    configure,
                    edit,
                    server,
                  }}
                >
                  <section className={Page === Providers ? 'ps-page ps-providers' : 'ps-page'}>
                    <h1>{names[i]}</h1>
                    <Page />
                  </section>
                </SettingsContext.Provider>
              ) : null,
            )}
          {data && query && <p className="ps-none">{t('未找到设置项', 'No matching settings')}</p>}
        </div>
      </div>
    </main>
  );
}
