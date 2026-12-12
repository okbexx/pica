import { BrowserWindow, session, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ProviderAuthState, ProviderAuthInteraction } from '@t3tools/contracts';
import type { ProductClient } from '../../engine-adapter/src/product-client.ts';
import type { ProviderDialog } from './contract.ts';
import type { DesktopDaemon } from './daemon.ts';
import { denyPermissions } from './sessions.ts';

export type Prompt = Pick<ProviderDialog, 'action' | 'theme' | 'locale'> & {
  name: string; target: string; method: string;
};
export type Reply =
  | { type: 'confirm'; value?: string }
  | { type: 'terminal'; id: string; data: string }
  | { type: 'credentials'; id: string; values: Record<string, string> }
  | { type: 'browser'; id: string }
  | { type: 'callback'; id: string; value: string }
  | { type: 'cancel' };

// 打开地址只能来自当前登录流。窗口只需展示站点，完整地址留在主进程。
function website(interaction: Extract<ProviderAuthInteraction, { type: 'browser' | 'deviceCode' }>) {
  const url = new URL(interaction.url);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error('登录地址不可用');
  }
  return url;
}

async function target(product: ProductClient, input: ProviderDialog) {
  const { instanceId, action, methodId } = input;
  const { instances } = await product.providerAccounts({});
  const row = instances.find((item) => item.instanceId === instanceId);
  if (!row) throw new Error('未找到实例');
  const method = methodId === undefined ? row.methods[0] : row.methods.find((item) => item.id === methodId);
  const supported = action === 'login' ? row.canLogin && (methodId === undefined ? row.methods.length <= 1 : !!method)
    : action === 'logout' ? row.canLogout
    : action === 'setSecret' ? row.canSetSecret
    : action === 'clearSecret' && row.canSetSecret && row.hasSecret;
  if (!supported || (action !== 'login' && methodId !== undefined)) throw new Error('操作不可用');
  return { instanceId: row.instanceId, driver: row.driver, name: row.displayName ?? row.driver,
    baseUrl: row.baseUrl, method: action === 'login' ? method : undefined };
}

async function present(parent: BrowserWindow, product: ProductClient, input: ProviderDialog, signal: AbortSignal) {
  const { action, locale, theme } = input;
  if (Object.keys(input).some(key => !['instanceId', 'action', 'methodId', 'locale', 'theme'].includes(key))) {
    throw new Error('参数无效');
  }
  const expected = await target(product, input);
  const { instanceId } = expected;
  if (signal.aborted || parent.isDestroyed()) return 'cancelled';
  const entry = pathToFileURL(join(import.meta.dirname, 'provider.html')).href;
  const dialog = new BrowserWindow({
    parent, modal: true, show: false, useContentSize: true, width: 486, height: 292,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    title: 'Pica', autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, 'provider-preload.cjs'), contextIsolation: true, sandbox: true,
      session: denyPermissions(session.fromPartition('pica-provider', { cache: false })),
      nodeIntegration: false, webviewTag: false, webSecurity: true, navigateOnDragDrop: false,
      devTools: false, spellcheck: false,
    },
  });
  dialog.setContentProtection(true);
  const wc = dialog.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', event => event.preventDefault());
  wc.on('will-redirect', event => event.preventDefault());
  const { promise, resolve } = Promise.withResolvers<'completed' | 'cancelled' | 'failed'>();
  let closed = false, confirmed = false, timer: NodeJS.Timeout | undefined;
  let flowId: string | null = null, interaction: ProviderAuthInteraction | null = null;
  let starting: Promise<ProviderAuthState> | undefined;
  let queue = Promise.resolve();
  const finish = (result: Awaited<typeof promise>) => {
    closed = true;
    clearTimeout(timer);
    resolve(result);
  };
  const cancel = () => finish('cancelled');
  signal.addEventListener('abort', cancel, { once: true });
  // 写入或退出一经确认就不再显示为可取消。登录仍可随时关窗中止。
  dialog.on('close', event => { if (confirmed && action !== 'login' && !closed) event.preventDefault(); });
  dialog.once('closed', cancel);
  wc.once('render-process-gone', cancel);
  // 交互回复与读取顺序执行。取消独立于队列，能中断正在等待输入的驱动。
  function schedule(task: () => Promise<void>) {
    queue = queue.then(() => closed ? undefined : task()).catch(() => finish('failed'));
  }
  function update(state: ProviderAuthState) {
    if (closed) return;
    if (state.instanceId !== instanceId || state.flowId !== flowId) return finish('failed');
    if (state.phase === 'succeeded' || state.phase === 'failed' || state.phase === 'cancelled') {
      flowId = null;
      return finish(state.phase === 'succeeded' ? 'completed' : state.phase);
    }
    if (!flowId || state.phase === 'idle') return finish('failed');
    const next = state.interaction ?? null;
    if (JSON.stringify(next) !== JSON.stringify(interaction)) {
      const wasTerminal = interaction?.type === 'terminal';
      interaction = next;
      const terminal = next?.type === 'terminal';
      if (!wasTerminal || !terminal) dialog.setContentSize(terminal ? 740 : 486, terminal ? 554 : next ? 404 : 292);
      wc.send('provider:interaction', next?.type === 'browser' || next?.type === 'deviceCode'
        ? { ...next, url: website(next).origin } : next);
    }
    clearTimeout(timer);
    timer = setTimeout(() => schedule(async () => update(await product.providerAuth({ instanceId, action: 'read' }))), 180);
  }
  async function handle(reply: Reply) {
    if (reply.type === 'confirm' && !confirmed) {
      confirmed = true;
      const current = await target(product, input);
      if (closed) return;
      if (JSON.stringify(current) !== JSON.stringify(expected)) return finish('failed');
      if (action === 'login') {
        starting = product.providerAuth({ instanceId, action: 'start', methodId: expected.method?.id });
        const state = await starting;
        flowId = state.flowId;
        update(state);
      } else if (action === 'logout') {
        const state = await product.providerAuth({ instanceId, action: 'logout' });
        finish(state.phase === 'idle' || state.phase === 'succeeded' ? 'completed' : 'failed');
      } else {
        if (action === 'setSecret' && !reply.value) return finish('failed');
        await product.setProviderSecret({ instanceId, value: action === 'clearSecret' ? null : reply.value!,
          ...(expected.baseUrl ? { baseUrl: expected.baseUrl } : {}) });
        finish('completed');
      }
      return;
    }
    if (!flowId || !interaction || !('id' in reply) || reply.id !== interaction.id) return;
    const scope = { instanceId, flowId, interactionId: interaction.id, action: 'respond' as const };
    if (reply.type === 'terminal' && interaction.type === 'terminal') {
      update(await product.providerAuth({ ...scope, response: { type: 'terminal', data: reply.data } }));
    } else if (reply.type === 'credentials' && interaction.type === 'credentials') {
      const values = Object.fromEntries(interaction.fields.map(({ name }) => [name, reply.values[name]!]));
      update(await product.providerAuth({ ...scope, response: { type: 'credentials', values } }));
    } else if (reply.type === 'callback' && interaction.type === 'browser' && interaction.acceptsCallback) {
      update(await product.providerAuth({ instanceId, flowId, action: 'complete', callbackUrl: reply.value }));
    } else if (reply.type === 'browser' && (interaction.type === 'browser' || interaction.type === 'deviceCode')) {
      await shell.openExternal(website(interaction).href);
      if (!closed && interaction.type === 'browser' && interaction.requiresConsent)
        update(await product.providerAuth({ ...scope, response: { type: 'browser', action: 'accept' } }));
    }
  }
  wc.ipc.on('provider:reply', (event, reply: Reply) => {
    if (event.sender !== wc || event.senderFrame !== wc.mainFrame || wc.getURL() !== entry || closed) return;
    if (reply.type === 'cancel') cancel();
    else schedule(() => handle(reply));
  });
  try {
    await dialog.loadURL(entry);
    if (!closed) {
      wc.send('provider:prompt', {
        action, name: expected.name, method: expected.method?.name ?? '', target: expected.baseUrl ?? instanceId,
        locale: locale === 'en' ? 'en' : 'zh-CN', theme: theme === 'dark' || theme === 'light' ? theme : 'system',
      } satisfies Prompt);
      if (parent.isVisible()) dialog.show();
    }
    return await promise;
  } finally {
    closed = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    if (!dialog.isDestroyed()) dialog.destroy();
    // 用户可能在 start 返回之前就关窗。等拿到本次流程号再取消，不能误伤下一次登录。
    if (starting) await starting.catch(() => {});
    if (flowId) await product.providerAuth({ instanceId, flowId, action: 'cancel' }).catch(() => {});
  }
}

export function providerDialogs(parent: BrowserWindow, daemon: DesktopDaemon) {
  let active: { controller: AbortController; done: ReturnType<typeof present> } | undefined;
  async function cancel() {
    active?.controller.abort();
    await active?.done.catch(() => {});
  }
  parent.on('hide', cancel);
  async function open(input: ProviderDialog) {
    const previous = cancel();
    const controller = new AbortController();
    const done = previous.then(() => present(parent, daemon.product, input, controller.signal));
    const current = active = { controller, done };
    try {
      const result = await done;
      if (result !== 'failed') return result;
    } catch { /* 原始驱动错误可能包含账号、登录地址或口令。 */ }
    finally { if (active === current) active = undefined; }
    throw new Error(input?.locale === 'en' ? 'Check the provider settings and try again.' : '操作未完成，请核对模型服务设置后重试。');
  }
  return { open, cancel };
}
