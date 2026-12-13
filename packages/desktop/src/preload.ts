import { productCommands } from '../../engine-adapter/src/product-client.ts';
import { contextBridge, ipcRenderer } from 'electron';
import { commands, streams, desktopCommands, previewCommands, sandboxCommands } from './contract.ts';

// 预载层只暴露具名函数。不向调用者传递 Electron 事件对象、消息通道或宿主凭据。
function methods(group: string, names: readonly string[]) {
  return Object.fromEntries(names.map(name => [name, async (input?: unknown) => {
    if (['openExternal', 'installCli', 'uninstallCli', 'clearCache', 'startVoice', 'startRecording', 'openProviderDialog',
      'exportBookHtml', 'copyBookMarkdown', 'companionStart', 'companionConfigure', 'companionApprove', 'companionRevoke'].includes(name) &&
        !navigator.userActivation.isActive) throw new Error('请在工作台中点击执行此操作。');
    if (name === 'providerInstall' && (input as { action: string }).action !== 'read' && !navigator.userActivation.isActive)
      throw new Error('请在模型设置中操作。');
    const result = await ipcRenderer.invoke('pica:call', group, name, input);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  }]));
}
let serial = 0;
type Callback = (value: unknown) => void;
const listeners = new Map<number, { next: Callback; error?: ((message: string) => void) | undefined; done?: (() => void) | undefined }>();
ipcRenderer.on('pica:event', (_event, id: number, kind: string, value: unknown) => {
  const listener = listeners.get(id);
  if (!listener) return;
  if (kind === 'next') listener.next(value);
  else {
    listeners.delete(id);
    if (kind === 'error') listener.error?.(String(value));
    else listener.done?.();
  }
});
function subscribe(name: string, input: unknown, next: Callback, error?: (message: string) => void, done?: () => void) {
  const id = ++serial;
  listeners.set(id, { next, error, done });
  ipcRenderer.send('pica:listen', id, name, input);
  return () => {
    if (listeners.delete(id)) ipcRenderer.send('pica:cancel', id);
  };
}
contextBridge.exposeInMainWorld('pica', {
  ...methods('engine', commands),
  ...Object.fromEntries(streams.map(name => [name, (input: unknown, next: Callback, error?: (message: string) => void, done?: () => void) =>
    subscribe(name, input, next, error, done)])),
  preview: methods('preview', previewCommands),
  sandbox: methods('sandbox', sandboxCommands),
  product: methods('product', productCommands),
  desktop: {
    ...methods('desktop', desktopCommands),
    platform: process.platform,
    onMenu: (next: Callback) => {
      const listener = (_event: Electron.IpcRendererEvent, action: string) => next(action);
      ipcRenderer.on('pica:menu', listener);
      return () => { ipcRenderer.off('pica:menu', listener); };
    },
    onConnection: (next: Callback) => subscribe('connection', {}, next),
    onNotification: (next: Callback) => subscribe('notification', {}, next),
    onWindowBlur: (next: () => void) => subscribe('windowBlur', {}, () => next()),
  },
});
