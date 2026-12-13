import { app, BrowserWindow, net, protocol } from 'electron';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { mkdirSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { prepareDirectory } from '../../engine-adapter/src/paths.ts';
import { installMenu } from './menu.ts';
import { installShellEnvironment } from './shell-environment.ts';
import { DesktopDaemon } from './daemon.ts';
import { installBridge } from './ipc.ts';
import { denyPermissions } from './sessions.ts';

const origin = 'pica://workbench/';
function entryPoint(dev?: string) {
  if (!dev) return origin;
  const url = new URL(dev);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:' || url.username || url.password) {
    throw new Error('开发入口仅接受本机 HTTP 地址。');
  }
  return url.href;
}
function serveWorkbench() {
  const root = realpathSync(resolve(import.meta.dirname, '../../workbench/dist'));
  protocol.handle('pica', async request => {
    const url = new URL(request.url);
    if (url.host !== 'workbench' || request.method !== 'GET') return new Response(null, { status: 403 });
    try {
      const path = realpathSync(resolve(root, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`));
      if (!path.startsWith(root + sep)) return new Response(null, { status: 403 });
      const file = await net.fetch(pathToFileURL(path).href);
      const headers = new Headers(file.headers);
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
      return new Response(file.body, { status: file.status, headers });
    } catch { return new Response(null, { status: 404 }); }
  });
}
export async function startDesktop(options: { directory?: string; headless?: boolean; devUrl?: string; key?: Buffer | Promise<Buffer>; hidden?: boolean }) {
  app.setName('Pica');
  app.setAppUserModelId('org.pica.ade');
  const directory = prepareDirectory(options.directory ?? join(homedir(), '.pica'));
  const profile = join(directory, 'desktop');
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  if (realpathSync(profile) !== profile) throw new Error('桌面配置目录必须位于独立数据目录内。');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.setPath('crashDumps', join(profile, 'crashes'));
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  protocol.registerSchemesAsPrivileged([{ scheme: 'pica', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  const daemon = new DesktopDaemon(directory, options.key);
  let window: BrowserWindow | undefined;
  let clearDocument: (() => Promise<void>) | undefined;
  let quitting = false;
  const show = () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };
  const quit = () => app.quit();
  app.on('activate', show);
  app.on('second-instance', show);
  app.on('window-all-closed', () => {});
  app.on('before-quit', event => {
    if (quitting) return event.preventDefault();
    event.preventDefault();
    quitting = true;
    void Promise.resolve(clearDocument?.()).then(() => daemon.stop()).then(() => app.exit(0), () => app.exit(1));
  });
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
  try {
    await Promise.all([app.whenReady(), installShellEnvironment()]);
    if (quitting) return;
    if (options.headless || options.hidden) app.dock?.hide();
    await daemon.start();
    if (quitting) return;
    if (options.headless) return { daemon };
    const entry = entryPoint(options.devUrl);
    if (entry === origin) serveWorkbench();
    window = new BrowserWindow({ title: 'Pica', width: 1440, height: 900, minWidth: 640, minHeight: 460, show: false,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 19 } } : {}),
      webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, webviewTag: false, webSecurity: true, navigateOnDragDrop: false,
    } });
    installMenu(window, show);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => {
      if (event.url !== entry) event.preventDefault();
    });
    window.webContents.on('will-redirect', e => e.preventDefault());
    denyPermissions(window.webContents.session);
    window.on('close', e => {
      if (!quitting) { e.preventDefault(); window?.hide(); }
    });
    window.webContents.on('render-process-gone', () => {
      if (!quitting && !window?.isDestroyed()) window?.webContents.reload();
    });
    clearDocument = installBridge(window, daemon, entry, show, quit);
    await window.loadURL(entry);
    if (!options.hidden) show();
    return { daemon, window };
  } catch (error) {
    await daemon.stop();
    if (quitting) return;
    throw error;
  }
}
