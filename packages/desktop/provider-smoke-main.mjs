import { app, BrowserWindow, dialog, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { startDesktop } from './dist/runtime.mjs';

const secret = readFileSync(0, 'utf8');
const directory = join(process.cwd(), 'data');
let stage = '启动', hits = 0, leaked = false;
const server = createServer((request, response) => {
  if (request.url === '/host') return response.end('<!doctype html><title>Pica</title>');
  if (request.headers.authorization === `Bearer ${secret}`) {
    if (request.url !== '/v1/models') leaked = true;
    hits++;
  }
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({ data: [{ id: 'temporary' }] }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;
async function until(read) {
  for (let i = 0; i < 160; i++) {
    const result = await read();
    if (result) return result;
    await delay(40);
  }
  throw new Error('超时');
}
async function test() {
  const { window, daemon } = await startDesktop({ directory, key: randomBytes(32), devUrl: baseUrl + '/host', hidden: true });
  const run = (code, user = false) => window.webContents.executeJavaScript(code, user);
  const account = async id => (await daemon.product.providerAccounts({})).instances.find(a => a.instanceId === id);
  let modal;
  const view = code => modal.webContents.executeJavaScript(code, true);
  const submit = () => view(`document.querySelector('button[type=submit]').click()`);
  async function open(input) {
    await run(`window.done = pica.desktop.openProviderDialog(${JSON.stringify(input)}).catch(error=>error.message); undefined`, true);
    modal = await until(() => BrowserWindow.getAllWindows().find(w => w !== window && w.webContents.getURL().endsWith('/provider.html')));
    await until(() => view(`!!document.querySelector('h1')`));
    assert(!modal.webContents.session.getStoragePath());
    assert.equal(await view(`typeof pica + typeof require`), 'undefinedundefined');
    assert(modal.webContents.session !== window.webContents.session);
  }
  const login = { instanceId: 'codex', action: 'login', methodId: 'cli' };
  stage = '权限';
  assert(await run(`!pica.product.providerAuth && !pica.product.setProviderSecret && !pica.desktop.providerAuth && !pica.desktop.setProviderSecret`));
  await assert.rejects(run(`pica.desktop.openProviderDialog(${JSON.stringify(login)})`));
  await until(async () => (await account('codex'))?.canLogin);
  await assert.rejects(run(`pica.desktop.openProviderDialog({instanceId:'codex',action:'login',methodId:'other'})`, true));
  stage = '原生终端取消';
  const terminal = async () => {
    await open(login);
    assert(await view(`document.body.innerText.includes('offline.mjs login')`));
    await submit();
    await until(() => view(`!!document.querySelector('.xterm')`));
  };
  await terminal();
  modal.close();
  assert.equal(await run('done'), 'cancelled');
  assert.equal((await daemon.product.providerAuth({ instanceId: 'codex', action: 'read' })).phase, 'cancelled');
  stage = '原生终端登录';
  await terminal();
  await until(async () => (await daemon.product.providerAuth({ instanceId: 'codex', action: 'read' })).interaction?.output.includes('offline-login'));
  await modal.webContents.insertText('accept');
  modal.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  modal.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  assert.equal(await run('done'), 'completed');
  await until(async () => (await account('codex')).auth === 'authenticated');
  stage = '临时网关';
  const instanceId = 'temporary';
  const configure = (operation, version) => daemon.client.updateSettings({ patch: {}, providerInstanceMutation: {
    operation, instanceId, instance: { driver: 'openai-compatible', enabled: true, displayName: '测试网关', config: { baseUrl: `${baseUrl}/${version}` } },
  } });
  await configure('create', 'v1');
  await until(async () => (await account(instanceId))?.canSetSecret);
  const set = async () => {
    await open({ instanceId, action: 'setSecret', theme: 'dark', locale: 'en' });
    assert(await view(`document.querySelector('code').textContent === '${baseUrl}/v1' && !!document.querySelector('input[type=password]')`));
    await modal.webContents.insertText(secret);
    assert(await view('document.querySelector("input").value.length > 0'));
  };
  await set();
  modal.close();
  assert.equal(await run('done'), 'cancelled');
  assert(!(await account(instanceId)).hasSecret);
  await set();
  await submit();
  assert.equal(await run('done'), 'completed');
  await until(async () => (await account(instanceId)).hasSecret && hits > 0);
  stage = '换址与清除';
  await set();
  await configure('upsert', 'v2');
  await until(async () => (await account(instanceId))?.baseUrl === `${baseUrl}/v2`);
  await submit();
  const error = await run('done');
  assert(!error.includes(secret) && error !== 'completed');
  assert(!(await account(instanceId)).hasSecret && !leaked);
  await configure('upsert', 'v1');
  await until(async () => (await account(instanceId))?.hasSecret);
  await open({ instanceId, action: 'clearSecret' });
  await submit();
  assert.equal(await run('done'), 'completed');
  assert(!(await account(instanceId)).hasSecret);
  stage = '驱动交互';
  // 其余原生协议使用临时驱动状态，浏览器调用只在测试进程中接收，不实际启动外部应用。
  const opened = [];
  shell.openExternal = async url => { opened.push(url); };
  const auth = daemon.product.providerAuth;
  const browser = { id: 'web', type: 'browser', url: `${baseUrl}/login?state=${secret}`, requiresConsent: true };
  const steps = [browser, { id: 'device', type: 'deviceCode', url: baseUrl, userCode: 'sample-code' },
    { id: 'creds', type: 'credentials', fields: [{ name: 'token', label: '口令', secret: true }] },
    { ...browser, id: 'return', requiresConsent: false, acceptsCallback: true }];
  let index = 0;
  daemon.product.providerAuth = async input => {
    if (input.action === 'respond' && input.response.action === 'accept' && index === 0) index++;
    else if (input.action === 'respond' && input.response.values?.token === secret && index === 2) index++;
    else if (input.action === 'complete' && input.callbackUrl === secret && index === 3) index++;
    return { instanceId: 'codex', flowId: 'temporary', phase: index === steps.length ? 'succeeded' : 'waiting', interaction: steps[index] };
  };
  await open(login);
  await submit();
  await until(() => view(`document.querySelector('code')?.textContent === '${baseUrl}'`));
  await submit();
  await until(() => view(`document.querySelector('strong')?.textContent === 'sample-code'`));
  assert(opened[0] === browser.url);
  await submit();
  await until(() => opened.length === 2);
  index++;
  await until(() => view(`!!document.querySelector('input[type=password]')`));
  await modal.webContents.insertText(secret);
  await submit();
  await until(() => view(`!!document.querySelector('main button')`));
  await view(`document.querySelector('main button').click()`);
  await modal.webContents.insertText(secret);
  await submit();
  assert.equal(await run('done'), 'completed');
  stage = '取消尚在启动的登录';
  const delayed = Promise.withResolvers();
  let requested = false, stopped = '';
  daemon.product.providerAuth = async input => {
    if (input.action === 'start') { requested = true; return delayed.promise; }
    if (input.action === 'cancel') stopped = input.flowId;
    return { instanceId: 'codex', phase: 'cancelled', flowId: input.flowId };
  };
  await open(login);
  await submit();
  await until(() => requested);
  modal.close();
  delayed.resolve({ instanceId: 'codex', phase: 'starting', flowId: 'delayed' });
  assert.equal(await run('done'), 'cancelled');
  assert.equal(stopped, 'delayed');
  stage = '失败脱敏';
  daemon.product.providerAuth = async () => { throw new Error(secret); };
  await open(login);
  await submit();
  const failure = await run('done');
  assert(!failure.includes(secret) && failure.includes('未完成'));
  stage = '退出确认';
  const accounts = daemon.product.providerAccounts;
  daemon.product.providerAccounts = async () => {
    const result = await accounts({});
    result.instances.find(a => a.instanceId === 'codex').canLogout = true;
    return result;
  };
  let logout = false;
  daemon.product.providerAuth = async input => { logout = input.action === 'logout'; return { phase: 'idle' }; };
  await open({ instanceId: 'codex', action: 'logout' });
  assert(!logout);
  await submit();
  assert.equal(await run('done'), 'completed');
  assert(logout);
  daemon.product.providerAccounts = accounts;
  daemon.product.providerAuth = auth;
  stage = '诊断';
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: join(directory, 'diagnostics.json') });
  await run('pica.desktop.exportDiagnostics()');
  console.log('完成受信窗口验证');
}
void test().catch(error => {
  console.error('阶段', stage, error.name, error.stack?.split('\n').find(line => line.includes('provider-smoke-main.mjs'))?.match(/:\d+:\d+/)?.[0]);
}).finally(() => { server.close(); app.quit(); });
