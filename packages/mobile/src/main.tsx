import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ChevronLeft,
  LockKeyhole,
  Moon,
  Settings,
  WifiOff,
  ScanLine,
  ChevronRight,
  Check,
  RefreshCw,
} from 'lucide-react';
import type { Permission } from '@pica/companion-client';
import {
  appInfo,
  checkUpdate,
  installUpdate,
  minimize,
  onActive,
  onBack,
  onNetwork,
  platform,
  scan,
  startupUpdate,
  type Update,
} from './native.ts';
import {
  Context,
  client,
  localize,
  Mark,
  permissionNames,
  print,
  Sheet,
  useApp,
  type Panel,
  type Translate,
} from './common.tsx';
import { Projects, Receipts } from './Projects.tsx';
import { Conversation } from './Conversation.tsx';
import './mobile.css';

function Pair() {
  const {
    t,
    state: { ready, pairing },
    busy,
    panel,
    show,
    run,
  } = useApp();
  const [permissions, choose] = useState<Permission[]>(['read', 'review']);
  const [now, tick] = useState(Date.now);
  const names = permissionNames(t);
  useEffect(() => {
    if (!pairing) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [pairing]);
  const left = pairing && Math.max(0, Math.ceil((pairing.expiresAt - now) / 1000));
  return (
    <main className="pair">
      <div>
        {pairing ? (
          <>
            <h1>{t('核对指纹', 'Compare fingerprints')}</h1>
            <p>
              {t(
                '确认两端一致后，在电脑上允许访问。',
                'Allow access on your computer only if both fingerprints match.',
              )}
            </p>
            <strong className="fingerprint">
              {pairing.fingerprint && left ? print(pairing.fingerprint) : t('连接中…', 'Connecting…')}
            </strong>
            <button onClick={client.cancelPairing}>
              {t('取消配对', 'Cancel pairing')} · {left}s
            </button>
          </>
        ) : ready ? (
          <>
            <h1>{t('连接电脑', 'Connect your computer')}</h1>
            <p>
              {t(
                '在电脑的 Pica 设置中打开「引擎、远程与存储」，选择「配对手机」。',
                'In Pica settings, open Engine, remote & storage and select Pair phone.',
              )}
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const qr = await scan();
                  if (qr) await client.pair(qr, permissions);
                })
              }
            >
              <ScanLine />
              {t('扫码连接', 'Scan QR code')}
            </button>
            <button
              className="quiet"
              aria-label={t('访问权限', 'Access')}
              onClick={() => show('permissions')}
            >
              {permissions
                .map(
                  (p) =>
                    ({
                      read: t('查看', 'View'),
                      review: t('审阅', 'Review'),
                      dispatch: t('派活', 'Tasks'),
                      deliver: t('交付', 'Delivery'),
                    })[p],
                )
                .join(' · ')}
              <ChevronRight size={15} />
            </button>
          </>
        ) : (
          <button disabled={busy} onClick={() => run(client.start)}>
            {busy ? t('正在打开…', 'Opening…') : t('重试', 'Retry')}
          </button>
        )}
      </div>
      {panel === 'permissions' && (
        <Sheet title={t('访问权限', 'Access')}>
          {(Object.keys(names) as Permission[]).map((p) => (
            <button
              className="line"
              key={p}
              disabled={p === 'read'}
              aria-pressed={permissions.includes(p)}
              onClick={() =>
                choose(permissions.includes(p) ? permissions.filter((v) => v !== p) : [...permissions, p])
              }
            >
              {names[p]}
              {permissions.includes(p) && <Check />}
            </button>
          ))}
          <button className="primary" onClick={() => show(null)}>
            {t('完成', 'Done')}
          </button>
        </Sheet>
      )}
    </main>
  );
}

function App() {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const [language, lang] = useState(
    () => localStorage.getItem('language') ?? (navigator.language.startsWith('zh') ? 'zh-CN' : 'en'),
  );
  const [theme, paint] = useState(() => localStorage.getItem('theme') ?? 'system');
  const t: Translate = (zh, en) => (language === 'en' ? en : zh);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, wait] = useState(true),
    [error, fail] = useState(''),
    [network, connect] = useState(navigator.onLine);
  const [route, go] = useState<{ projectId?: string; threadId?: string }>({});
  const [query, search] = useState<string | null>(null);
  const [update, offer] = useState<Update | null>(null),
    [version, identify] = useState(''),
    [checked, mark] = useState(false);
  const project = state.projects.find((p) => p.id === route.projectId);
  const thread = project?.threads.find((v) => v.id === route.threadId);
  const online = network && state.connection === 'online';
  function show(next: Panel | null) {
    fail('');
    setPanel(next);
  }
  async function run(operation: () => Promise<unknown>) {
    wait(true);
    fail('');
    try {
      await operation();
    } catch (e) {
      fail(
        e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
          ? e.message
          : t('操作失败，请重试。', 'Please try again.'),
      );
    } finally {
      wait(false);
    }
  }
  function back() {
    if (panel) show(null);
    else if (state.pairing) void client.cancelPairing();
    else if (query !== null) search(null);
    else if (thread && project) go({ projectId: project.id });
    else if (project) go({});
    else void minimize();
  }
  useEffect(() => onBack(back), [panel, state.pairing, query, project, thread]);
  useEffect(() => {
    void run(client.start);
    void appInfo().then((info) => identify(`${info.version} (${info.build})`));
    void startupUpdate.then((value) => {
      if (value) {
        offer(value);
        setPanel((current) => current ?? 'update');
      }
    });
    const active = onActive((value) => {
      document.documentElement.classList.toggle('away', !value);
      if (value) void client.refresh();
    });
    const network = onNetwork((value) => {
      connect(value);
      if (value) void client.refresh();
    });
    return () => {
      active();
      network();
      client.stop();
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    localStorage.setItem('language', language);
  }, [theme, language]);
  useEffect(() => {
    if (!state.paired) {
      go({});
      search(null);
      setPanel((p) => (p === 'update' ? p : null));
    }
  }, [state.paired]);
  useEffect(() => {
    if (panel === 'settings' && platform === 'android') {
      mark(false);
      let current = true;
      void checkUpdate()
        .then((next) => {
          if (current) offer(next);
        })
        .catch(() => {});
      return () => {
        current = false;
      };
    }
  }, [panel]);
  const issue = localize(error || state.error || '', t);
  const status = online ? (
    <>
      <LockKeyhole />
      {t('在线', 'Online')}
    </>
  ) : network && state.connection === 'waiting' ? (
    <>
      <Moon />
      {t('电脑休眠', 'Computer asleep')}
    </>
  ) : (
    <>
      <WifiOff />
      {t('离线', 'Offline')}
    </>
  );
  return (
    <Context.Provider value={{ state, t, online, busy, panel, show, error: localize(error, t), run }}>
      <header className={project ? 'inside' : ''}>
        {project ? (
          <>
            <button aria-label={t('返回', 'Back')} onClick={back}>
              <ChevronLeft />
            </button>
            <strong>
              <span>{project.title}</span>
              {thread && (
                <>
                  <i>/</i>
                  <span>{thread.title}</span>
                </>
              )}
            </strong>
          </>
        ) : (
          <b>
            <Mark />
            Pica
          </b>
        )}
        <button className="settings" aria-label={t('设置', 'Settings')} onClick={() => show('settings')}>
          {state.paired ? <span>{status}</span> : <Settings />}
        </button>
      </header>
      {issue && !panel && (
        <button
          className="issue"
          role="alert"
          onClick={() => run(state.ready ? client.refresh : client.start)}
        >
          {issue}
          <RefreshCw size={16} />
        </button>
      )}
      {!state.paired ? (
        <Pair />
      ) : project && thread ? (
        <Conversation key={thread.id} project={project} thread={thread} />
      ) : (
        <Projects
          key={project?.id ?? ''}
          query={query}
          search={search}
          project={project}
          open={(projectId, threadId) => {
            search(null);
            go(threadId ? { projectId, threadId } : { projectId });
            if (threadId) void run(() => client.open(projectId, threadId));
          }}
        />
      )}
      {panel === 'settings' && (
        <Sheet title={t('设置', 'Settings')}>
          {state.fingerprint && (
            <>
              <div className="line">
                {t('设备指纹', 'Fingerprint')}
                <code>{print(state.fingerprint)}</code>
              </div>
              <small>{state.permissions.map((p) => permissionNames(t)[p]).join(' · ')}</small>
              <button
                className="line"
                disabled={state.syncing}
                onClick={() =>
                  run(async () => {
                    await client.refresh();
                    show(null);
                  })
                }
              >
                {t('同步', 'Sync')}
                <RefreshCw size={18} />
              </button>
            </>
          )}
          <label className="line">
            {t('外观', 'Appearance')}
            <select value={theme} onChange={(e) => paint(e.target.value)}>
              <option value="system">{t('跟随系统', 'System')}</option>
              <option value="light">{t('冷白', 'Light')}</option>
              <option value="dark">{t('石墨', 'Graphite')}</option>
            </select>
          </label>
          <label className="line">
            {t('语言', 'Language')}
            <select value={language} onChange={(e) => lang(e.target.value)}>
              <option value="zh-CN">简体中文</option>
              <option value="en">English</option>
            </select>
          </label>
          <div className="line">
            <small>Pica {version}</small>
            {platform === 'android' && (
              <button
                disabled={busy}
                onClick={() =>
                  update
                    ? show('update')
                    : run(async () => {
                        const next = await checkUpdate();
                        offer(next);
                        mark(true);
                        if (next) show('update');
                      })
                }
              >
                {update
                  ? `${t('更新至', 'Update to')} ${update.versionName}`
                  : checked
                    ? t('暂无可用更新', 'No update available')
                    : t('检查更新', 'Check for updates')}
              </button>
            )}
          </div>
          {state.paired && (
            <button className="danger" onClick={() => show('disconnect')}>
              {t('解除连接', 'Disconnect')}
            </button>
          )}
        </Sheet>
      )}
      {panel === 'disconnect' && (
        <Sheet title={t('解除连接？', 'Disconnect?')}>
          <p>
            {t(
              '将清除本机对话、图片和待发送记录。请在电脑上撤销这台设备的访问权限。',
              'This removes local chats, images and pending requests. Revoke this device on your computer too.',
            )}
          </p>
          <button disabled={busy} className="primary" onClick={() => run(client.disconnect)}>
            {t('解除并清除', 'Disconnect and clear')}
          </button>
        </Sheet>
      )}
      {panel === 'update' && update && (
        <Sheet title={`Pica ${update.versionName}`}>
          <p>{update.changelog}</p>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await installUpdate(update.versionCode);
                show(null);
              })
            }
          >
            {busy ? t('正在准备…', 'Preparing…') : t('下载并安装', 'Download and install')}
          </button>
        </Sheet>
      )}
      {panel === 'receipts' && (
        <Receipts
          open={(projectId, threadId) => {
            show(null);
            search(null);
            go({ projectId, threadId });
            void run(() => client.open(projectId, threadId));
          }}
        />
      )}
    </Context.Provider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
