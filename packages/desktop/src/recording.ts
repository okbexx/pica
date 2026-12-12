import { WebContentsView, dialog, screen, session, type BrowserWindow } from 'electron';
import { constants } from 'node:fs';
import { copyFile, mkdtemp, open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Preferences } from '../../engine-adapter/src/product-client.ts';
import type { Recording } from './contract.ts';

// 输入框连同跨域内嵌页均不进画面。按键提示只使用固定符号，字符、修饰键组合和输入法文本不送给网页。
const symbols: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Tab: '⇥', Enter: '↵', Escape: '⎋' };
const worldName = 'pica-recording';
const guard = `(() => {
  if (window !== window.top || globalThis.releasePrivacyGuard) return;
  const stop = e => { e.preventDefault(); e.stopImmediatePropagation() };
  const events = ['beforeinput','paste','drop','compositionstart','compositionupdate','compositionend'];
  const style = new CSSStyleSheet();
  style.replaceSync('input:not([type=button]):not([type=submit]),textarea,[contenteditable]:not([contenteditable=false]),iframe,frame,object,embed { opacity:0 !important; pointer-events:none !important }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
  for (const event of events) addEventListener(event,stop,true);
  globalThis.releasePrivacyGuard = () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== style);
    for (const event of events) removeEventListener(event,stop,true);
    delete globalThis.releasePrivacyGuard;
  };
})()`;

export async function createRecorder(window: BrowserWindow, view: WebContentsView, prefs: Preferences) {
  const wc = view.webContents;
  const frameRate = prefs.browserRecordingFrameRate;
  const showMousePresses = prefs.browserRecordingShowMousePresses;
  const showKeyPresses = prefs.browserRecordingShowKeyPresses;
  const directory = await mkdtemp(join(tmpdir(), 'pica-video-'));
  const file = join(directory, 'preview.webm');
  const output = await open(file, 'wx', 0o600);
  const partition = session.fromPartition('pica-encoder', { cache: false });
  const encoder = new WebContentsView({ webPreferences: {
    session: partition, preload: join(import.meta.dirname, 'encoder.cjs'),
    sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
  } }).webContents;
  const ready = Promise.withResolvers<{ width: number; height: number }>();
  const finished = Promise.withResolvers<void>();
  let failed = false, started = 0, done = false;
  let script: string | undefined;
  function failure() {
    failed = true;
    ready.resolve({ width: 0, height: 0 });
    finished.resolve();
  }
  function keyboard(event: Electron.Event, input: Electron.Input) {
    const symbol = symbols[input.code];
    if (!symbol || input.isComposing || input.control || input.meta || input.alt) event.preventDefault();
    if (showKeyPresses && input.type === 'keyDown' && !encoder.isDestroyed()) encoder.send('key', symbol ?? '⌨');
  }
  function mouse(_event: Electron.Event, input: Electron.MouseInputEvent) {
    if (showMousePresses && input.type === 'mouseDown' && !encoder.isDestroyed()) {
      const { width, height } = view.getBounds();
      encoder.send('press', input.x / width, input.y / height);
    }
  }
  async function privacy(expression: string) {
    const { frameTree } = await wc.debugger.sendCommand('Page.getFrameTree');
    const { executionContextId } = await wc.debugger.sendCommand('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName });
    const result = await wc.debugger.sendCommand('Runtime.evaluate', { contextId: executionContextId, expression });
    if (result.exceptionDetails) throw new Error('无法启用录制隐私保护。');
  }
  async function cleanup() {
    if (done) return;
    done = true;
    failure();
    partition.setDisplayMediaRequestHandler(null);
    if (!encoder.isDestroyed()) encoder.close();
    if (!wc.isDestroyed()) {
      wc.off('before-input-event', keyboard);
      wc.off('before-mouse-event', mouse);
      if (script) await wc.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument', { identifier: script }).catch(() => {});
      await privacy('globalThis.releasePrivacyGuard?.()').catch(() => {});
    }
    await output.close();
  }
  async function cancel() {
    await cleanup();
    await rm(directory, { recursive: true, force: true });
  }
  async function start(): Promise<Recording> {
    const timer = setTimeout(failure, 10000);
    try {
      wc.on('before-input-event', keyboard);
      wc.on('before-mouse-event', mouse);
      await wc.debugger.sendCommand('Page.enable');
      script = (await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: guard, worldName })).identifier;
      await privacy(guard);
      await encoder.loadFile(join(import.meta.dirname, 'encoder.html'));
      encoder.once('render-process-gone', failure);
      encoder.ipc.once('failed', failure);
      encoder.ipc.once('ready', (_event, size) => ready.resolve(size));
      encoder.ipc.once('finished', () => finished.resolve());
      encoder.ipc.handle('chunk', async (_event, bytes: ArrayBuffer) => {
        try { await output.writeFile(Buffer.from(bytes)); } catch { failure(); }
      });
      partition.setDisplayMediaRequestHandler((request, grant) => {
        if (wc.isDestroyed() || encoder.isDestroyed() || request.frame !== encoder.mainFrame ||
            !request.videoRequested || request.audioRequested || !request.userGesture) return grant(null);
        grant({ video: wc.mainFrame });
      }, { useSystemPicker: false });
      encoder.ipc.once('prepared', () => {
        void encoder.executeJavaScript("dispatchEvent(new Event('start-recording'))", true).catch(failure);
      });
      const { width, height } = view.getBounds();
      const scale = Math.min(screen.getDisplayMatching(window.getBounds()).scaleFactor, 1920 / Math.max(width, height), 1080 / Math.min(width, height));
      encoder.send('encode', frameRate, Math.round(width * scale), Math.round(height * scale));
      const size = await ready.promise;
      if (failed || !size.width || !size.height) throw new Error('无法录制当前预览。');
      started = Date.now();
      return { ...size, frameRate, showMousePresses, showKeyPresses, startedAt: new Date(started).toISOString() };
    } finally { clearTimeout(timer); }
  }
  async function stop() {
    const durationMs = Date.now() - started;
    const timer = setTimeout(failure, 10000);
    try {
      if (!started || failed) throw new Error('当前预览未在录制。');
      encoder.send('stop');
      await finished.promise;
      if (failed) throw new Error('录制中断，请检查可用磁盘空间。');
      await cleanup();
      const { size: sizeBytes } = await stat(file);
      if (!sizeBytes) throw new Error('尚未获取到预览画面。');
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        defaultPath: 'preview.webm', filters: [{ name: 'WebM', extensions: ['webm'] }],
      });
      if (canceled || !filePath) return null;
      await copyFile(file, filePath, constants.COPYFILE_EXCL);
      return { path: filePath, sizeBytes, durationMs };
    } finally { clearTimeout(timer); await cancel(); }
  }
  return { start, stop, cancel };
}
