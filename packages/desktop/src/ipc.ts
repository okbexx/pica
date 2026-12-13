import { productCommands } from '../../engine-adapter/src/product-client.ts';
import { constants, openAsBlob } from 'node:fs';
import { Notification, dialog, shell, type BrowserWindow } from 'electron';
import { basename, extname } from 'node:path';
import { access, readFile, stat } from 'node:fs/promises';
import type { DesktopDaemon } from './daemon.ts';
import { createPreview } from './preview.ts';
import { commands, streams, previewCommands, desktopCommands, sandboxCommands, type DesktopHost } from './contract.ts';
import { systemServices } from './system.ts';
import { voiceServices } from './voice.ts';
import { providerDialogs } from './provider-dialog.ts';

// 上游 Webhook 地址带有执行令牌。列表、变更订阅和单项回执都只交付非敏感字段。
function publicTasks(name: string, value: unknown) {
  if (!name.includes('ScheduledTask') || !value || typeof value !== 'object') return value;
  const omitHook = ({ webhook: _, ...task }: { webhook?: unknown }) => task;
  if ('tasks' in value && Array.isArray(value.tasks)) return { tasks: value.tasks.map(omitHook) };
  if ('task' in value) return { task: omitHook(value.task as { webhook?: unknown }) };
  return value;
}
function plain(value: unknown) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
function errorMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : '操作失败。';
}
const imageTypes: Record<string, 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'> = { png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

export function installBridge(window: BrowserWindow, daemon: DesktopDaemon, entry: string, show: () => void, quit: () => void) {
  const wc = window.webContents;
  const preview = createPreview(window, daemon);
  const voice = voiceServices(window, daemon);
  const providers = providerDialogs(window, daemon);
  const subscriptions = new Map<number, () => void>();
  const notifications = new Set<(target: { threadId?: string }) => void>();
  const desktop: Pick<DesktopHost, typeof desktopCommands[number]> = {
    ...systemServices(window, daemon),
    ...voice.api,
    openProviderDialog: providers.open,
    async workspaceStatus(path) {
      try {
        if (!(await stat(path)).isDirectory()) return 'missing';
        await access(path, constants.R_OK | constants.X_OK);
        return 'ready';
      } catch (error) {
        return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '') ? 'missing' : 'denied';
      }
    },
    async openExternal(value) {
      const url = URL.parse(value);
      if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('仅支持无账号信息的网页链接。');
      }
      await shell.openExternal(url.href);
    },
    async chooseDirectory() {
      const result = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
      return result.filePaths[0] ?? null;
    },
    async chooseAttachments() {
      const result = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'] });
      const files = [];
      for (const path of result.filePaths) {
        const image = imageTypes[extname(path).slice(1).toLowerCase()];
        const body = await openAsBlob(path);
        const meta = { name: basename(path), sizeBytes: body.size };
        files.push(await daemon.client.uploadAttachment(image
          ? { ...meta, type: 'image', mimeType: image }
          : { ...meta, type: 'file', mimeType: 'application/octet-stream' }, body));
      }
      return files;
    },
    async importHistory({ projectId, source, sourceProjectId }) {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'], filters: [{ name: '会话副本', extensions: source === 't3' ? ['db', 'sqlite', 'sqlite3'] : ['jsonl'] }],
      });
      const path = result.filePaths[0];
      return path ? daemon.product.importHistory({ projectId, source, path, sourceProjectId }) : null;
    },
    async setConnectorToken(input) { return daemon.product.setConnectorToken(input); },
    async chooseImages() {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile', 'multiSelections'], filters: [{ name: '图片', extensions: Object.keys(imageTypes) }],
      });
      return Promise.all(result.filePaths.map(async path => {
        const mimeType = imageTypes[extname(path).slice(1).toLowerCase()];
        if (!mimeType) throw new Error('不支持的图片格式。');
        const bytes = await readFile(path);
        return { name: basename(path), type: 'image' as const, mimeType, sizeBytes: bytes.length,
          dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}` };
      }));
    },
    async notify({ title, body, threadId }) {
      if (!Notification.isSupported()) return false;
      const note = new Notification({ title, body });
      note.on('click', () => {
        show();
        for (const listener of notifications) listener(threadId ? { threadId } : {});
      });
      note.show();
      return true;
    },
    async showWindow() { show(); },
    async quit() { setImmediate(quit); },
  };
  const trusted = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
    event.sender === wc && event.senderFrame === wc.mainFrame && wc.getURL().split('#')[0] === entry.split('#')[0];
  const groups = new Map<string, { names: readonly string[]; target: () => object }>([
    ['product', { names: productCommands, target: () => daemon.product }],
    ['engine', { names: commands, target: () => daemon.client }],
    ['desktop', { names: desktopCommands, target: () => desktop }],
    ['preview', { names: previewCommands, target: () => preview.host }],
    ['sandbox', { names: sandboxCommands, target: () => preview.sandbox }],
  ]);
  wc.ipc.handle('pica:call', async (event, group: string, name: string, input: unknown) => {
    const allowed = groups.get(group);
    if (!trusted(event) || !allowed?.names.includes(name)) return { ok: false, error: '无权执行该操作。' };
    try {
      if (name === 'visitThread') voice.visit((input as { threadId: string }).threadId);
      if (group === 'sandbox' && name === 'open') voice.cancel();
      const api = allowed.target();
      const result = await Reflect.apply(Reflect.get(api, name), api, [input]);
      return { ok: true, value: plain(publicTasks(name, result)) };
    } catch (error) {
      // 编辑凭据的错误可能包含原始 RPC 编码值，绝不回显。
      return { ok: false, error: name === 'updateSettings' || name === 'upsertScheduledTask' || name === 'setConnectorToken'
        ? '保存失败，请检查输入和连接。' : errorMessage(error) };
    }
  });
  function cancel(id: number) {
    const dispose = subscriptions.get(id);
    subscriptions.delete(id);
    dispose?.();
  }
  wc.ipc.on('pica:cancel', (event, id: number) => { if (trusted(event)) cancel(id); });
  wc.ipc.on('pica:listen', (event, id: number, name: string, input: unknown) => {
    if (!trusted(event) || subscriptions.has(id)) return;
    const send = (kind: string, data?: unknown) => {
      if (!wc.isDestroyed()) wc.send('pica:event', id, kind, plain(data));
    };
    const next = (item: unknown) => send('next', publicTasks(name, item));
    if (name === 'connection') return subscriptions.set(id, daemon.observe(next));
    if (name === 'windowBlur') {
      const blur = () => send('next');
      window.on('blur', blur);
      return subscriptions.set(id, () => window.off('blur', blur));
    }
    if (name === 'notification') {
      notifications.add(next);
      return subscriptions.set(id, () => notifications.delete(next));
    }
    if (!(streams as readonly string[]).includes(name)) return send('error', '未知订阅。');
    let epoch = 0;
    let stop: (() => Promise<void>) | undefined;
    const clear = () => { epoch++; void stop?.(); stop = undefined; };
    const finish = (kind: 'done' | 'error', message?: string) => {
      send(kind, message);
      cancel(id);
    };
    const off = daemon.observe(state => {
      clear();
      if (state !== 'online') {
        if (state === 'stopped' || name === 'runStackedAction') queueMicrotask(() => finish('error', '连接中断，请核对执行结果。'));
        return;
      }
      const version = epoch;
      const client = daemon.client;
      const fail = (cause: unknown) => {
        if (version !== epoch) return;
        // 传输失败由会话重连续订。带副作用的 Git 流只能由用户主动重试。
        if (name !== 'runStackedAction' && (cause as { _tag?: string })?._tag === 'RpcClientError') return;
        finish('error', errorMessage(cause));
      };
      try {
        stop = Reflect.apply(Reflect.get(client, name), client, [input,
          (item: unknown) => { if (version === epoch) next(item); }, fail,
          () => { if (version === epoch) finish('done'); },
        ]);
      } catch (cause) { queueMicrotask(() => fail(cause)); }
    });
    subscriptions.set(id, () => { off(); clear(); });
  });
  const offConnection = daemon.observe(state => {
    if (state !== 'online') {
      voice.cancel();
      void providers.cancel();
      void preview.disconnect().catch(() => {});
    }
  });
  const clearDocument = async () => {
    for (const id of subscriptions.keys()) cancel(id);
    voice.cancel();
    await Promise.all([providers.cancel(), preview.dispose().catch(() => {})]);
  };
  // 被拒绝的导航也会发出开始事件。只有主框架真正换页，才释放原文档的订阅。
  wc.on('did-navigate', clearDocument);
  wc.on('render-process-gone', clearDocument);
  wc.once('destroyed', () => { offConnection(); clearDocument(); });
  return clearDocument;
}
