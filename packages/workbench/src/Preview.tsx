import { MenuItem, Popover, PopoverAction } from './ui/Controls.tsx';
import { Combobox, Select } from './ui/Select.tsx';
import { PREVIEW_ZOOM_LEVELS } from '@t3tools/contracts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Scan,
  Camera,
  Video,
  Square,
  Monitor,
  Smartphone,
  X,
  Rewind as History,
  Globe,
} from 'lucide-react';
import type { Capture, PreviewTarget, Recording } from '@pica/desktop/contract';
import type { EventOf, PreviewIntent, ProductSnapshot } from './shared.ts';
import { api, Dialog, Icon, Menu, useDesk } from './ui.tsx';
import { Rewind } from './Rewind.tsx';
const preview = api.preview;
const addresses = new Map<string, string>();
type Tab = Awaited<ReturnType<typeof preview.focus>>;
type Pair = ProductSnapshot['rewind'][number];
const bounds = (el: HTMLElement) => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x, y, width, height };
};
function Evidence({
  frame,
  snapshot,
  intent,
  close,
  refresh,
}: {
  frame: Capture;
  snapshot: ProductSnapshot;
  intent: PreviewIntent | undefined;
  close: () => void;
  refresh: () => void;
}) {
  const { project, t, edit, report, notify } = useDesk();
  const [scenarioId, select] = useState(intent?.scenarioId ?? snapshot.scenarios[0]?.id ?? ''),
    [busy, wait] = useState(false);
  const changes = snapshot.changes.filter((x) => !x.scenarioId || x.scenarioId === scenarioId);
  return (
    <Dialog title={t('截图', 'Screenshot')} close={close}>
      <img className="wb-capture" src={frame.dataUrl} alt="" />
      <button
        className="wb-result"
        onClick={() => {
          const raw = frame.dataUrl.split(',')[1]!;
          edit((d) => ({
            ...d,
            attachments: [
              ...(d.attachments ?? []),
              {
                type: 'image',
                name: 'preview.png',
                mimeType: 'image/png',
                sizeBytes: atob(raw).length,
                dataUrl: frame.dataUrl,
              },
            ],
          }));
          close();
        }}
      >
        {t('添加到对话草稿', 'Attach to draft')}
      </button>
      {snapshot.scenarios.length > 0 && snapshot.changes.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            wait(true);
            api.product
              .capture({
                projectId: project.id,
                scenarioId,
                changeId: String(form.get('change')),
                state: String(form.get('state')),
                summary: String(form.get('summary')),
                phase: form.get('phase') === 'before' ? 'before' : 'after',
                capture: frame,
              })
              .then(() => {
                notify(t('已保存截图', 'Screenshot saved'));
                refresh();
                close();
              })
              .catch(report)
              .finally(() => wait(false));
          }}
        >
          <Combobox
            label={t('场景', 'Scenario')}
            value={scenarioId}
            onChange={select}
            items={snapshot.scenarios.map((s) => ({ value: s.id, label: s.title }))}
          />
          {changes.length > 0 && (
            <>
              <Combobox
                name="change"
                key={scenarioId}
                label={t('改动', 'Change')}
                defaultValue={intent?.changeId}
                items={changes.map((c) => ({ value: c.id, label: c.title }))}
              />
              <input
                required
                name="state"
                defaultValue={intent?.state}
                placeholder={t('页面状态（前后保持一致）', 'Page state (match both captures)')}
              />
              <input required name="summary" placeholder={t('截图说明', 'Caption')} />
              <Select
                name="phase"
                label={t('阶段', 'Phase')}
                items={[
                  { value: 'before', label: t('改前', 'Before') },
                  { value: 'after', label: t('改后', 'After') },
                ]}
              />
              <button disabled={busy} className="primary">
                {t('保存为证据', 'Save as evidence')}
              </button>
            </>
          )}
        </form>
      )}
    </Dialog>
  );
}
export function Preview({ intent }: { intent: PreviewIntent | undefined }) {
  const { thread, project, config, t, report, preferences, edit, online, theme, notify } = useDesk();
  const threadId = thread.id,
    projectId = project.id;
  const box = useRef<HTMLDivElement>(null);
  const initial = useRef(true);
  const [address, setAddress] = useState(intent?.url ?? addresses.get(threadId) ?? ''),
    [url, focus] = useState(address),
    [tab, setTab] = useState<Tab>(),
    [picking, pick] = useState(false),
    [servers, discover] = useState<EventOf<'subscribeDiscoveredLocalServers'>['servers']>([]),
    [viewOverride, viewport] = useState<typeof preferences.browserDefaultViewport>(),
    [zoomOverride, setZoom] = useState<typeof preferences.browserDefaultZoomFactor>(),
    [profileOverride, profile] = useState<string>(),
    [recording, record] = useState<Recording>(),
    [saving, wait] = useState(false),
    [snapshot, set] = useState<ProductSnapshot>(),
    [frame, capture] = useState<Capture>(),
    [pair, compare] = useState<{ before: string; after: string }>();
  const size = viewOverride ?? preferences.browserDefaultViewport;
  const zoom = zoomOverride ?? preferences.browserDefaultZoomFactor;
  const profileId = profileOverride ?? preferences.browserDefaultProfileId;
  const target: PreviewTarget | undefined = tab ? { threadId, tabId: tab.tabId } : undefined;
  const refresh = () => api.product.snapshot({ projectId }).then(set).catch(report);
  useEffect(() => {
    if (online) void refresh();
  }, [projectId, online, intent]);
  const configuredUrls = [
    ...new Set(
      [...project.scripts, ...config.settings.defaultProjectScripts].flatMap((script) =>
        script.previewUrl ? [script.previewUrl] : [],
      ),
    ),
  ];
  useEffect(
    () => api.subscribeDiscoveredLocalServers({ configuredUrls }, (x) => discover(x.servers), report),
    [configuredUrls.join('\n')],
  );
  useLayoutEffect(() => {
    if (!url || !online) return;
    const el = box.current!;
    let live = true,
      active: PreviewTarget | undefined,
      hidden = false,
      last = '';
    function position() {
      if (!active || !live) return;
      const rect = bounds(el);
      const key = JSON.stringify(rect);
      const obstructed =
        !!document.querySelector('[data-overlay][data-open],.wb-scrim,.wb-rewind,.wb-toast') ||
        !rect.width ||
        !rect.height;
      if (obstructed !== hidden) {
        hidden = obstructed;
        (hidden ? preview.hide(active) : preview.show(active)).catch((e) => {
          if (live) report(e);
        });
      }
      if (!hidden && last !== key) {
        last = key;
        preview.resize({ ...active, bounds: rect }).catch((e) => {
          if (live) report(e);
        });
      }
    }
    const observer = new ResizeObserver(position);
    observer.observe(el);
    const mutations = new MutationObserver(position);
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-open', 'style', 'class'],
    });
    window.addEventListener('resize', position);
    const update = (s: Tab) => {
      setTab(s);
      if (s.navStatus._tag !== 'Idle') {
        setAddress(s.navStatus.url);
        if (s.navStatus._tag === 'Success') addresses.set(threadId, s.navStatus.url);
      }
    };
    const off = api.subscribePreviewEvents(
      {},
      (e) => {
        if (e.threadId !== threadId || e.tabId !== active?.tabId) return;
        if ('snapshot' in e) update(e.snapshot);
        if (e.type === 'failed') report(e.description);
        if (e.type === 'closed') {
          active = undefined;
          setTab(undefined);
          focus('');
        }
      },
      report,
    );
    const destination = initial.current ? url : (addresses.get(threadId) ?? url);
    initial.current = false;
    preview
      .focus({
        url: destination,
        projectId,
        threadId,
        bounds: bounds(el),
        theme,
        ...(profileOverride ? { profileId: profileOverride } : {}),
        ...(viewOverride ? { viewport: viewOverride } : {}),
        ...(zoomOverride ? { zoomFactor: zoomOverride } : {}),
      })
      .then((s) => {
        active = { threadId, tabId: s.tabId };
        if (!live) {
          void preview.release(active).catch(() => {});
          return;
        }
        update(s);
        position();
      })
      .catch((e) => {
        if (live) {
          report(e);
          addresses.delete(threadId);
          focus('');
        }
      });
    return () => {
      live = false;
      observer.disconnect();
      mutations.disconnect();
      off();
      window.removeEventListener('resize', position);
      if (active) void preview.release(active).catch(() => {});
      setTab(undefined);
      pick(false);
      record(undefined);
    };
  }, [threadId, projectId, url, online, theme, profileOverride]);
  async function resize(view: typeof size, factor: typeof zoom) {
    if (!target || !box.current) return;
    await preview.resize({ ...target, bounds: bounds(box.current), viewport: view, zoomFactor: factor });
    viewport(view);
    setZoom(factor);
  }
  async function video(action: 'start' | 'save' | 'cancel') {
    if (!target) return;
    wait(true);
    try {
      if (action === 'start') record(await preview.startRecording(target));
      else if (action === 'cancel') await preview.cancelRecording(target);
      else {
        const saved = await preview.stopRecording(target);
        if (saved) notify(t('视频已保存', 'Video saved') + ` · ${(saved.sizeBytes / 1048576).toFixed(1)} MB`);
      }
    } finally {
      if (action !== 'start') record(undefined);
      wait(false);
    }
  }
  function go(value: string) {
    if (!value.trim()) return;
    setAddress(value);
    compare(undefined);
    if (target) preview.navigate({ ...target, url: value }).catch(report);
    else {
      addresses.set(threadId, value);
      focus(value);
    }
  }
  async function annotate() {
    if (!target) return;
    if (picking) return preview.cancelPick(target);
    pick(true);
    try {
      const result = await preview.pick({ ...target, locale: preferences.locale });
      if (result) {
        edit((d) => ({ ...d, annotations: [...(d.annotations ?? []), result.annotation] }));
        if (result.screenshotFailed)
          notify(t('已添加批注，局部截图失败', 'Annotation added without screenshot'));
      }
    } finally {
      pick(false);
    }
  }
  const pairs =
    snapshot?.rewind.filter(
      (x) =>
        (!intent?.scenarioId || intent.scenarioId === x.scenarioId) &&
        (!intent?.changeId || intent.changeId === x.changeId),
    ) ?? [];
  async function review(x: Pair) {
    const [before, after] = await Promise.all(
      [x.beforeId, x.afterId].map((id) => api.product.image({ projectId, id })),
    );
    if (before && after) compare({ before, after });
  }
  return (
    <>
      <div className="wb-url">
        {recording ? (
          <>
            <small>
              {t('录制中', 'Recording')} · {recording.frameRate} fps
            </small>
            <div className="wb-flex" />
            <Icon
              disabled={saving}
              title={t('取消录制', 'Discard recording')}
              onClick={() => video('cancel').catch(report)}
            >
              <X />
            </Icon>
            <button disabled={saving} onClick={() => video('save').catch(report)}>
              <Square />
              {t('停止并保存', 'Stop and save')}
            </button>
          </>
        ) : pair ? (
          <Icon title={t('回到实景', 'Back to live view')} onClick={() => compare(undefined)}>
            <X />
          </Icon>
        ) : (
          <>
            {target && (
              <>
                <Icon
                  title={t('后退', 'Back')}
                  disabled={!tab?.canGoBack}
                  onClick={() => preview.back(target).catch(report)}
                >
                  <ArrowLeft />
                </Icon>
                <Icon
                  title={t('前进', 'Forward')}
                  disabled={!tab?.canGoForward}
                  onClick={() => preview.forward(target).catch(report)}
                >
                  <ArrowRight />
                </Icon>
                <Icon title={t('重新加载', 'Reload')} onClick={() => preview.reload(target).catch(report)}>
                  <RefreshCw />
                </Icon>
              </>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                go(address);
              }}
            >
              <input
                type="text"
                aria-label={t('预览地址', 'Preview URL')}
                placeholder={t('输入预览地址', 'Enter preview URL')}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            </form>
            {!!servers.length && target && (
              <Menu trigger={<Globe />} label={t('本地服务', 'Local servers')}>
                {servers.map((s) => (
                  <MenuItem key={s.url} onClick={() => go(s.url)}>
                    {s.url}
                  </MenuItem>
                ))}
              </Menu>
            )}
            {target && (
              <>
                <Popover
                  label={t('视口', 'Viewport')}
                  trigger={size._tag === 'fill' ? <Monitor /> : <Smartphone />}
                >
                  <small>
                    {t('视口', 'Viewport')}
                    {size._tag !== 'fill' && ` · ${size.width} × ${size.height}`}
                  </small>
                  <PopoverAction
                    aria-pressed={size._tag === 'fill'}
                    onClick={() => resize({ _tag: 'fill' }, zoom).catch(report)}
                  >
                    {t('自适应', 'Fit panel')}
                  </PopoverAction>
                  {[
                    [390, 664],
                    [375, 667],
                    [430, 800],
                  ].map(([width, height]) => (
                    <PopoverAction
                      key={width}
                      aria-pressed={
                        size._tag === 'freeform' && size.width === width && size.height === height
                      }
                      onClick={() =>
                        resize({ _tag: 'freeform', width: width!, height: height! }, zoom).catch(report)
                      }
                    >
                      {width} × {height}
                    </PopoverAction>
                  ))}
                  <small>{t('浏览器身份', 'Browser profile')}</small>
                  {[
                    { id: 'default', name: t('默认', 'Default') },
                    { id: 'incognito', name: t('无痕', 'Incognito') },
                    ...preferences.browserProfiles,
                  ].map((p) => (
                    <PopoverAction key={p.id} aria-pressed={profileId === p.id} onClick={() => profile(p.id)}>
                      {p.name}
                    </PopoverAction>
                  ))}
                  <label className="wb-zoom">
                    {t('缩放', 'Zoom')}
                    <Select
                      label={t('缩放', 'Zoom')}
                      value={String(zoom)}
                      onChange={(v) =>
                        resize(
                          size,
                          PREVIEW_ZOOM_LEVELS.find((f) => String(f) === v)!,
                        ).catch(report)
                      }
                      items={PREVIEW_ZOOM_LEVELS.map((f) => ({
                        value: String(f),
                        label: `${Math.round(f * 100)}%`,
                      }))}
                    />
                  </label>
                </Popover>
                <Icon
                  title={t('录制预览', 'Record preview')}
                  disabled={saving || picking}
                  onClick={() => video('start').catch(report)}
                >
                  <Video />
                </Icon>
                <Icon
                  title={t('截图', 'Capture')}
                  onClick={() => preview.capture(target).then(capture).catch(report)}
                >
                  <Camera />
                </Icon>
                <Icon
                  title={picking ? t('取消圈点', 'Cancel selection') : t('圈点批注', 'Annotate')}
                  aria-pressed={picking}
                  onClick={() => annotate().catch(report)}
                >
                  <Scan />
                </Icon>
              </>
            )}
          </>
        )}
        {!recording && pairs.length > 0 && (
          <Menu label={t('前后对照', 'Compare')} trigger={<History />}>
            {pairs.map((x) => (
              <MenuItem key={x.afterId} onClick={() => review(x).catch(report)}>
                {snapshot?.scenarios.find((s) => s.id === x.scenarioId)?.title} ·{' '}
                {snapshot?.changes.find((c) => c.id === x.changeId)?.title}
              </MenuItem>
            ))}
          </Menu>
        )}
      </div>
      <div className="wb-stage">
        <div className="wb-anchor" ref={box}>
          {!url && !pair && (
            <div className="wb-servers">
              {servers.map((s) => (
                <button key={s.url} onClick={() => go(s.url)}>
                  <Globe />
                  {s.url}
                  <ArrowRight />
                </button>
              ))}
            </div>
          )}
          {pair && <Rewind {...pair} t={t} shortcut={preferences.shortcuts.rewind} />}
        </div>
      </div>
      {frame && snapshot && (
        <Evidence
          frame={frame}
          snapshot={snapshot}
          intent={intent}
          refresh={refresh}
          close={() => capture(undefined)}
        />
      )}
    </>
  );
}
