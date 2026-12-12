import { Select } from '../ui/Select.tsx';
import { PREVIEW_ZOOM_LEVELS } from '@t3tools/contracts';
import { useState, useEffect } from 'react';
import { uid } from '../ui.tsx';
import type { Connector, ProductOutput, EventOf } from '../shared.ts';
import { cacheSize, clearCache } from '../product/context.tsx';
import { Companion } from './Companion.tsx';
import { Library } from './Library.tsx';
import { Basic } from './Basics.tsx';
import { Row, Reset, Remove, Toggle, Field, useSettings, fuzzy, formValues } from './common.tsx';
function Connectors() {
  const {
    t,
    project,
    api,
    query,
    scoped,
    configure,
    data: {
      values: { connectors },
    },
    run,
    report,
  } = useSettings();
  const [servers, set] = useState<ProductOutput['discover']>([]);
  if (
    !fuzzy(
      [
        'MCP',
        t('连接器 分享 工具 权限', 'Connectors share tool permissions'),
        ...connectors.map((c) => c.name),
      ].join(' '),
      query,
    )
  )
    return null;
  const put = (target: Connector, next: Partial<Connector>) =>
    configure({ connectors: connectors.map((c) => (c === target ? { ...c, ...next } : c)) });
  return (
    <div className="ps-block">
      <div className="ps-inline">
        <h2>MCP</h2>
        <Reset pref="connectors" />
        {project && scoped && connectors.some((c) => c.enabled) && (
          <button
            className="ps-end"
            onClick={() => api.product.discover({ projectId: project.id }).then(set).catch(report)}
          >
            {t('发现工具', 'Discover tools')}
          </button>
        )}
      </div>
      {connectors.map((c) => {
        const server = servers.find((s) => s.id === c.id);
        return (
          <div key={c.id}>
            <div className="ps-row">
              <span>
                {c.name}
                <small>{c.endpoint}</small>
              </span>
              <Toggle label={c.name} value={c.enabled} onChange={(enabled) => put(c, { enabled })} />
              <Remove onRemove={() => configure({ connectors: connectors.filter((x) => x !== c) })} />
            </div>
            {scoped && project && (
              <details>
                <summary>{t('访问令牌', 'Access token')}</summary>
                <form
                  onSubmit={(e) => {
                    const f = formValues(e);
                    e.currentTarget.reset();
                    void run(
                      () =>
                        api.desktop.setConnectorToken({
                          projectId: project.id,
                          connectorId: c.id,
                          token: f('token'),
                        }),
                      t('已保存', 'Saved'),
                    );
                  }}
                >
                  <input type="password" required name="token" autoComplete="new-password" />
                  <div className="ps-inline">
                    <button>{t('保存', 'Save')}</button>
                    <Remove
                      onRemove={() =>
                        run(
                          () =>
                            api.desktop.setConnectorToken({
                              projectId: project.id,
                              connectorId: c.id,
                              token: null,
                            }),
                          t('已删除', 'Deleted'),
                        )
                      }
                    />
                  </div>
                </form>
              </details>
            )}
            {c.enabled && server && !server.online && <small>{t('连接失败', 'Connection failed')}</small>}
            {c.enabled &&
              [...new Set([...c.shareTools, ...(server?.tools.map((tool) => tool.name) ?? [])])].map(
                (name) => {
                  const tool = server?.tools.find((x) => x.name === name),
                    checked = c.shareTools.includes(name);
                  return (
                    <div className="ps-row" key={name}>
                      <span title={tool?.description}>
                        {name}
                        <small>
                          {tool?.share
                            ? t('可分享', 'Available to share')
                            : t('分享许可', 'Sharing permission')}
                        </small>
                      </span>
                      <Toggle
                        value={checked}
                        label={name}
                        onChange={(allowed) =>
                          put(c, {
                            shareTools: allowed
                              ? [...c.shareTools, name]
                              : c.shareTools.filter((x) => x !== name),
                          })
                        }
                      />
                    </div>
                  );
                },
              )}
          </div>
        );
      })}
      <details>
        <summary>{t('添加 MCP 连接器', 'Add MCP connector')}</summary>
        <form
          onSubmit={async (e) => {
            const f = formValues(e),
              form = e.currentTarget;
            if (
              await configure({
                connectors: [
                  ...connectors,
                  { id: uid(), name: f('name'), endpoint: f('url'), enabled: true, shareTools: [] },
                ],
              })
            )
              form.reset();
          }}
        >
          <input name="name" required placeholder={t('名称', 'Name')} />
          <input name="url" type="url" required placeholder="Streamable HTTP URL" />
          <button className="primary">{t('添加', 'Add')}</button>
        </form>
      </details>
    </div>
  );
}
export function Extensions() {
  const {
    t,
    configure,
    data: { values: v },
  } = useSettings();
  const size = v.browserDefaultViewport;
  return (
    <>
      <Row label={t('预览视口', 'Viewport')} pref="browserDefaultViewport">
        <Select
          label={t('视口', 'Viewport')}
          value={size._tag}
          onChange={(next) =>
            configure({
              browserDefaultViewport:
                next === 'fill' ? { _tag: 'fill' } : { _tag: 'freeform', width: 390, height: 844 },
            })
          }
          items={[
            { value: 'fill', label: t('填充', 'Fill') },
            { value: 'freeform', label: t('自定义', 'Custom') },
            ...(size._tag === 'preset' ? [{ value: 'preset', label: size.presetId }] : []),
          ]}
        />
        {size._tag !== 'fill' &&
          (['width', 'height'] as const).map((k) => (
            <Field
              label={k}
              key={k}
              min={240}
              max={3840}
              value={size[k]}
              onChange={(s) =>
                configure({
                  browserDefaultViewport: {
                    _tag: 'freeform',
                    width: size.width,
                    height: size.height,
                    [k]: Number(s),
                  },
                })
              }
            />
          ))}
      </Row>
      <Basic
        label={t('缩放', 'Zoom')}
        pref="browserDefaultZoomFactor"
        options={Object.fromEntries(PREVIEW_ZOOM_LEVELS.map((v) => [v, Math.round(v * 100) + '%']))}
      />
      <Basic
        label={t('浏览器身份', 'Browser profile')}
        pref="browserDefaultProfileId"
        options={{
          default: t('默认', 'Default'),
          incognito: t('无痕', 'Incognito'),
          ...Object.fromEntries(v.browserProfiles.map((p) => [p.id, p.name])),
        }}
      />
      <Row label={t('独立浏览器身份', 'Custom profiles')} pref="browserProfiles">
        <form
          onSubmit={async (e) => {
            const f = formValues(e),
              form = e.currentTarget;
            if (
              await configure({
                browserProfiles: [...v.browserProfiles, { id: uid(), name: f('name'), kind: 'persistent' }],
              })
            )
              form.reset();
          }}
        >
          <input required name="name" maxLength={48} placeholder={t('名称', 'Name')} />
          <button>{t('添加', 'Add')}</button>
        </form>
      </Row>
      {v.browserProfiles.map((p) => (
        <Row key={p.id} label={p.name}>
          <Remove
            onRemove={() =>
              configure({
                browserProfiles: v.browserProfiles.filter((x) => x !== p),
                ...(p.id === v.browserDefaultProfileId ? { browserDefaultProfileId: 'default' } : {}),
              })
            }
          />
        </Row>
      ))}
      <Basic
        label={t('录屏帧率', 'Recording FPS')}
        pref="browserRecordingFrameRate"
        options={{ 30: '30', 60: '60' }}
      />
      <Basic label={t('录屏显示点击', 'Show clicks')} pref="browserRecordingShowMousePresses" />
      <Basic label={t('录屏显示按键', 'Show keys')} pref="browserRecordingShowKeyPresses" />
      <Connectors />
    </>
  );
}
function Maintenance() {
  const {
    api: { desktop },
    config,
    t,
    report,
    notify,
    query,
  } = useSettings();
  const [info, set] = useState<Awaited<ReturnType<typeof desktop.systemInfo>>>();
  const [licenses, list] = useState<Awaited<ReturnType<typeof desktop.licenses>>>();
  const [busy, wait] = useState(false);
  const refresh = () => desktop.systemInfo().then(set).catch(report);
  useEffect(() => {
    void refresh();
  }, []);
  if (!info) return null;
  const bytes = (value: number) =>
    value < 1024
      ? `${value} B`
      : value < 1048576
        ? `${(value / 1024).toFixed(1)} KB`
        : `${(value / 1048576).toFixed(1)} MB`;
  const state = {
    online: t('在线', 'Online'),
    stopped: t('离线', 'Offline'),
    starting: t('启动中', 'Starting'),
    reconnecting: t('重连中', 'Reconnecting'),
  };
  const installed = info.cli.state === 'installed';
  const exported = (path: string | null) => {
    if (path) notify(t('已导出', 'Exported'));
  };
  async function change(action: () => Promise<unknown>) {
    wait(true);
    try {
      await action();
      await refresh();
    } catch (error) {
      report(error);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {fuzzy(
        t('运行 本地引擎 端口 数据目录 版本 连接', 'Runtime local engine port directory version connection'),
        query,
      ) && (
        <div className="ps-block">
          <h2>{t('本地引擎', 'Local engine')}</h2>
          <div className="ps-stats">
            <div>
              <small>{t('连接', 'Connection')}</small>
              {state[info.connection]}
              {info.port && ` · ${info.port}`}
            </div>
            <div>
              <small>{t('数据目录', 'Data directory')}</small>…/{info.directory.split(/[\\/]/).at(-1)}
            </div>
            <div>
              <small>Pica</small>
              {info.version} · {info.engineCommit.slice(0, 8)}
            </div>
          </div>
          <small>
            Electron {info.electron} · Node {info.node} · {config.environment.platform.os}{' '}
            {config.environment.platform.arch}
          </small>
          {config.issues.map((issue, i) => (
            <p key={i}>{issue.message}</p>
          ))}
          <button onClick={refresh}>{t('刷新', 'Refresh')}</button>
        </div>
      )}
      <Companion />
      {info.databases.map((db) => (
        <Row key={db.name} label={db.name} keywords={t('数据库 存储', 'Database storage')}>
          <small>{bytes(db.bytes + db.walBytes)}</small>
        </Row>
      ))}
      <Row label={t('网页缓存', 'Web cache')}>
        <small>{bytes(info.cacheBytes)}</small>
        {!!info.cacheBytes && (
          <button disabled={busy} onClick={() => change(() => desktop.clearCache())}>
            {t('清理缓存', 'Clear cache')}
          </button>
        )}
      </Row>
      <Row label={t('命令行工具', 'Command line')} keywords="CLI">
        <small>
          ~/.local/bin/pica{installed && !info.cli.onPath && t(' · 未加入 PATH', ' · Outside PATH')}
        </small>
        {info.cli.state === 'conflict' ? (
          <small>{t('已有同名文件', 'Path already in use')}</small>
        ) : (
          <button
            disabled={busy}
            onClick={() => change(() => (installed ? desktop.uninstallCli() : desktop.installCli()))}
          >
            {installed ? t('卸载', 'Uninstall') : t('安装', 'Install')}
          </button>
        )}
      </Row>
      <Row label={t('诊断报告', 'Diagnostics')}>
        <button onClick={() => desktop.exportDiagnostics().then(exported).catch(report)}>
          {t('导出', 'Export')}
        </button>
      </Row>
      <Row label={t('开源许可', 'Open source licenses')}>
        <button onClick={() => (licenses ? list(undefined) : desktop.licenses().then(list).catch(report))}>
          {licenses ? t('收起', 'Hide') : t('查看', 'View')}
        </button>
        <button onClick={() => desktop.exportChromiumLicenses().then(exported).catch(report)}>
          {t('导出 Chromium 许可', 'Export Chromium licenses')}
        </button>
      </Row>
      {licenses?.map((item) => (
        <details key={item.name}>
          <summary>{item.name}</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.text}</pre>
        </details>
      ))}
    </>
  );
}
export function System() {
  const { api, project, edit, t, notify, query, run, report, scoped } = useSettings();
  const [archived, set] = useState<
      Extract<EventOf<'subscribeArchivedShell'>, { kind: 'snapshot' }>['snapshot']['threads']
    >([]),
    [size, count] = useState(cacheSize);
  useEffect(
    () =>
      api.subscribeArchivedShell(
        {},
        (s) =>
          set((old) =>
            s.kind === 'snapshot'
              ? s.snapshot.threads
              : s.kind === 'thread.removed'
                ? old.filter((x) => x.id !== s.threadId)
                : [s.thread, ...old.filter((x) => x.id !== s.thread.id)],
          ),
        report,
      ),
    [api],
  );
  const list = archived.filter((x) => !scoped || x.projectId === project?.id);
  return (
    <>
      <Maintenance />
      {project && <Library />}
      {project && (
        <Row label={t('项目全文索引', 'Project search index')}>
          <button
            onClick={async () => {
              if (await edit({ type: 'index.rebuild' })) notify(t('已重建', 'Index rebuilt'));
            }}
          >
            {t('重建索引', 'Rebuild index')}
          </button>
        </Row>
      )}
      <Row label={t('画布缩略图缓存', 'Canvas thumbnail cache')}>
        <small>{size}</small>
        {size > 0 && (
          <button
            onClick={() => {
              clearCache();
              count(0);
            }}
          >
            {t('清理缓存', 'Clear cache')}
          </button>
        )}
      </Row>
      {list.length > 0 && fuzzy(t('已归档线程', 'Archived threads'), query) && (
        <details>
          <summary>
            {t('已归档线程', 'Archived threads')} · {list.length}
          </summary>
          {list.map((row) => (
            <div className="ps-row" key={row.id}>
              <span>{row.title}</span>
              <button onClick={() => run(() => api.unarchiveThread({ threadId: row.id }))}>
                {t('恢复', 'Restore')}
              </button>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
