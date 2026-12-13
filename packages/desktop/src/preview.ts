import { WebContentsView, screen, session, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import { is } from 'effect/Schema';
import { ThreadId, PreviewViewportSetting, PreviewZoomFactor, findBrowserProfile, resolveBrowserProfiles,
  type PreviewNavStatus, type PreviewSessionSnapshot } from '@t3tools/contracts';
import { normalizePreviewUrl } from '@t3tools/shared/preview';
import { createPreviewGuest } from '@t3tools/desktop/preview/Manager';
import { MOUSE_NAVIGATE_CHANNEL } from '@t3tools/desktop/preview/GuestProtocol';
import type { DesktopDaemon } from './daemon.ts';
import type { Bounds, Capture, FocusInput, PreviewHost, PreviewTarget, SandboxHost } from './contract.ts';
import { denyPermissions, previewSession } from './sessions.ts';
import { createRecorder } from './recording.ts';
import { createAlbum } from './album.ts';

function webUrl(raw: string) {
  const url = new URL(normalizePreviewUrl(raw));
  if (url.username || url.password) throw new Error('预览地址不能含有账户凭据。');
  return url.href;
}
function bounded(window: BrowserWindow, input: Bounds) {
  const [w, h] = window.getContentSize();
  const x = Math.max(0, Math.round(input.x)), y = Math.max(0, Math.round(input.y));
  const width = Math.min(w! - x, Math.round(input.width)), height = Math.min(h! - y, Math.round(input.height));
  if (!(width > 0 && height > 0)) throw new Error('预览区域超出窗口。');
  return { x, y, width, height };
}

// 从隔离世界读实际视口。截图前后任一条件变化，拒绝用这帧建立对照。
async function measurements(wc: Electron.WebContents) {
  return await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: `({
    width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio, scrollX, scrollY,
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', url: location.href
  })` }]) as Omit<Capture, keyof PreviewTarget | 'capturedAt' | 'dataUrl'>;
}

type Album = Awaited<ReturnType<typeof createAlbum>>;
type Active = {
  view: WebContentsView;
  guest: ReturnType<typeof createPreviewGuest>;
  target: { threadId: ThreadId; tabId: string };
  projectId: string | undefined;
  album: Album | undefined;
  viewport: PreviewViewportSetting;
  zoomFactor: PreviewZoomFactor;
  recorder?: ReturnType<typeof createRecorder>;
};

// 固定视口保持页面的布局尺寸，只把合成结果缩到锚点内。页面缩放独立使用 Chromium 的原生缩放档位。
async function layout(window: BrowserWindow, tab: Active, box: Bounds, viewport = tab.viewport, zoomFactor = tab.zoomFactor) {
  if (!is(PreviewViewportSetting)(viewport) || !is(PreviewZoomFactor)(zoomFactor)) throw new Error('视口或缩放档位无效。');
  const { view } = tab, wc = view.webContents;
  wc.setZoomFactor(zoomFactor);
  if (viewport._tag === 'fill') {
    view.setBounds(box);
    if (tab.viewport._tag !== 'fill') await wc.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
  } else {
    const { width, height } = viewport;
    const scale = Math.min(1, box.width / width, box.height / height);
    const w = Math.round(width * scale), h = Math.round(height * scale);
    view.setBounds({ x: box.x + Math.floor((box.width - w) / 2), y: box.y, width: w, height: h });
    // 上游圈点按设备像素比裁切访客截图，缩放后的屏幕像素必须与页面报告的比例一致。
    const deviceScaleFactor = screen.getDisplayMatching(window.getBounds()).scaleFactor * scale;
    await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width, height, scale, deviceScaleFactor, mobile: false, dontSetVisibleSize: true,
    });
  }
  tab.viewport = viewport;
  tab.zoomFactor = zoomFactor;
}
export function createPreview(window: BrowserWindow, daemon: DesktopDaemon) {
  let active: Active | undefined;
  let opening: Promise<Album> | undefined;
  let generation = 0;
  function current({ tabId, threadId }: PreviewTarget) {
    if (!active || active.target.tabId !== tabId || active.target.threadId !== threadId || active.view.webContents.isDestroyed()) {
      throw new Error('预览已切换或关闭。');
    }
    return active;
  }
  async function cancelRecording(tab: Active) {
    const recorder = tab.recorder;
    delete tab.recorder;
    if (recorder) await (await recorder).cancel();
  }
  async function dispose() {
    generation++;
    const setup = opening;
    opening = undefined;
    const previous = active;
    active = undefined;
    if (setup) await setup.then(album => album.close(), () => {});
    if (!previous) return;
    const { view, guest, target, album } = previous;
    if (!window.isDestroyed()) window.contentView.removeChildView(view);
    try {
      await Promise.all([guest.cancelPickElement(), cancelRecording(previous)]);
    } finally {
      if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false });
      if (album) await album.close();
      else if (daemon.state === 'online') await daemon.client.closePreview(target);
    }
  }
  const preferences = async (projectId?: string) => (await daemon.product.preferences(projectId ? { projectId } : {})).values;
  async function focus(input: FocusInput, album?: Album) {
    const url = webUrl(input.url);
    const bounds = bounded(window, input.bounds);
    const closing = dispose();
    const revision = generation;
    await closing;
    const threadId = ThreadId.make(input.threadId);
    const defaults = album ? undefined : await preferences(input.projectId);
    const viewport = input.viewport ?? defaults?.browserDefaultViewport ?? { _tag: 'fill' };
    const zoomFactor = input.zoomFactor ?? defaults?.browserDefaultZoomFactor ?? 1;
    const profile = findBrowserProfile(resolveBrowserProfiles(defaults?.browserProfiles ?? []), input.profileId ?? defaults?.browserDefaultProfileId ?? 'incognito');
    if (!profile) throw new Error('预览身份不存在，请重新选择。');
    const snapshot: PreviewSessionSnapshot = album ? {
      threadId, tabId: album.id, navStatus: { _tag: 'Idle' }, canGoBack: false, canGoForward: false, updatedAt: new Date().toISOString(),
    } : await daemon.client.openPreview({ threadId, url, viewport, profileId: profile.id });
    const target = { threadId, tabId: snapshot.tabId };
    if (generation !== revision) {
      if (!album && daemon.state === 'online') await daemon.client.closePreview(target);
      throw new Error('已切换预览。');
    }
    const partition = album ? denyPermissions(session.fromPartition(`pica-album-${album.id}`, { cache: false })) : previewSession(profile.id);
    const view = new WebContentsView({ webPreferences: {
      session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: !album,
      navigateOnDragDrop: false, webviewTag: false, preload: join(import.meta.dirname, 'pick.cjs'),
    } });
    const wc = view.webContents;
    const guest = createPreviewGuest(snapshot.tabId, wc, () => active?.view === view);
    const tab: Active = active = { view, guest, target, album, projectId: input.projectId, viewport, zoomFactor };
    const history = wc.navigationHistory;
    function report(navStatus: PreviewNavStatus) {
      if (album || (navStatus._tag !== 'Idle' && navStatus.url === 'about:blank')) return;
      if (active?.view !== view || wc.isDestroyed() || daemon.state !== 'online') return;
      void daemon.client.reportPreviewStatus({ ...target, navStatus, canGoBack: history.canGoBack(), canGoForward: history.canGoForward() }).catch(() => {});
    }
    function success() {
      if (!wc.isDestroyed()) report({ _tag: 'Success', url: wc.getURL(), title: wc.getTitle().slice(0, 512) });
    }
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const checkNavigation = (event: { url: string; preventDefault(): void }) => {
      try {
        if (album || !/^https?:\/\//iu.test(event.url)) return event.preventDefault();
        webUrl(event.url);
      } catch { event.preventDefault(); }
    };
    wc.on('will-navigate', checkNavigation);
    wc.on('will-redirect', checkNavigation);
    wc.on('did-start-navigation', event => {
      if (event.isMainFrame) report({ _tag: 'Loading', url: event.url, title: '' });
    });
    wc.on('did-navigate', () => wc.setZoomFactor(tab.zoomFactor));
    wc.on('did-finish-load', success);
    wc.on('did-navigate-in-page', (_e, _url, main) => { if (main) success(); });
    wc.on('page-title-updated', () => { if (!wc.isLoadingMainFrame()) success(); });
    wc.on('did-fail-load', (_event, code, description, failedUrl, main) => {
      if (main && code !== -3) report({ _tag: 'LoadFailed', url: failedUrl || url, title: '', code, description });
    });
    wc.on('render-process-gone', () => { if (active?.view === view) void dispose().catch(() => {}); });
    wc.ipc.on(MOUSE_NAVIGATE_CHANNEL, (event, { direction }) => {
      if (event.senderFrame !== wc.mainFrame || album) return;
      if (direction === 'back') history.goBack();
      if (direction === 'forward') history.goForward();
    });
    window.contentView.addChildView(view);
    view.setBounds(bounds);
    try {
      await wc.loadURL('about:blank');
      wc.debugger.attach('1.3');
      await layout(window, tab, bounds);
      if (input.theme === 'light' || input.theme === 'dark') {
        await wc.debugger.sendCommand('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-color-scheme', value: input.theme }],
        });
      }
      await wc.loadURL(url);
      current(target);
      history.clear();
      success();
      return { ...snapshot, zoomFactor, navStatus: { _tag: 'Success' as const, url: wc.getURL(), title: wc.getTitle() } };
    } catch (error) {
      if (active?.view === view) await dispose();
      throw error;
    }
  }
  const host: PreviewHost = {
    focus,
    async resize(input) {
      const tab = current(input);
      const previous = tab.viewport;
      await layout(window, tab, bounded(window, input.bounds), input.viewport, input.zoomFactor);
      if (!tab.album && previous !== tab.viewport) await daemon.client.resizePreview({ ...tab.target, viewport: tab.viewport });
    },
    async navigate(input) {
      const { target, view, album } = current(input);
      if (album) throw new Error('相册只能访问临时项目。');
      const url = webUrl(input.url);
      await daemon.client.navigatePreview({ ...target, url });
      await view.webContents.loadURL(url);
    },
    async back(input) { current(input).view.webContents.navigationHistory.goBack(); },
    async forward(input) { current(input).view.webContents.navigationHistory.goForward(); },
    async reload(input) {
      const { target, view, album } = current(input);
      if (!album) await daemon.client.refreshPreview(target);
      view.webContents.reload();
    },
    async pick(input) {
      const tab = current(input);
      if (tab.recorder) throw new Error('请停止录制后再圈点。');
      return tab.guest.pickElement(input.locale === 'en' ? 'en' : 'zh-CN');
    },
    async cancelPick(input) { await current(input).guest.cancelPickElement(); },
    async capture(input) {
      const { guest, view, target } = current(input);
      const wc = view.webContents;
      if (wc.isLoadingMainFrame()) throw new Error('请等待预览载入完成。');
      const before = await measurements(wc);
      const image = await guest.captureScreenshot();
      const after = await measurements(wc);
      if (image.isEmpty() || JSON.stringify(before) !== JSON.stringify(after) || wc.isLoadingMainFrame()) {
        throw new Error('截图时页面发生变化，请重新截图。');
      }
      return { ...target, ...before, dataUrl: image.toDataURL(), capturedAt: new Date().toISOString() };
    },
    async startRecording(input) {
      const tab = current(input);
      if (tab.recorder) throw new Error('此页面正在录制。');
      const setup = tab.recorder = Promise.all([preferences(tab.projectId), tab.guest.cancelPickElement()])
        .then(([defaults]) => createRecorder(window, tab.view, defaults));
      try {
        const recorder = await setup;
        if (tab.recorder !== setup) throw new Error('已取消录制。');
        return await recorder.start();
      } catch (error) {
        if (tab.recorder === setup) await cancelRecording(tab);
        throw error;
      }
    },
    async stopRecording(input) {
      const tab = current(input);
      const setup = tab.recorder;
      if (!setup) throw new Error('当前没有录制。');
      try { return await (await setup).stop(); }
      finally { if (tab.recorder === setup) delete tab.recorder; }
    },
    async cancelRecording(input) { await cancelRecording(current(input)); },
    async release(input) { current(input); await dispose(); },
    async hide(input) {
      current(input).view.setVisible(false);
      if (window.isFocused()) window.webContents.focus();
    },
    async show(input) { current(input).view.setVisible(true); },
  };
  function sample(target: PreviewTarget) {
    const { view, album } = current(target);
    if (!album) throw new Error('临时相册已关闭。');
    return { wc: view.webContents, album };
  }
  const sandbox: SandboxHost = {
    async open({ bounds, locale }) {
      if (opening) throw new Error('正在打开临时相册。');
      const setup = opening = createAlbum(locale === 'en' ? 'en' : 'zh-CN');
      let album: Album;
      try {
        album = await setup;
        if (opening !== setup) throw new Error('已取消临时相册。');
      } finally { if (opening === setup) opening = undefined; }
      try {
        const { threadId, tabId } = await focus({ threadId: album.id, url: album.url, bounds, theme: 'light' }, album);
        return { threadId, tabId, originalLabel: album.label, suggestion: album.suggestion };
      } catch (error) { await album.close(); throw error; }
    },
    async apply(input) {
      const { wc, album } = sample(input);
      await host.cancelPick(input);
      return album.apply(wc, () => host.capture(input), input.label);
    },
    async decide(input) {
      const { wc, album } = sample(input);
      return album.decide(wc, input.revision, input.verdict);
    },
    async close(input) { sample(input); await dispose(); },
  };
  return { host, sandbox, dispose, async disconnect() { if (!active?.album) await dispose(); } };
}
