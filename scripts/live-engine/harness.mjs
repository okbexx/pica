import { execFileSync, fork } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '../..');
export const bin = join(root, 'packages/engine-adapter/dist/bin.mjs');
const client = join(dirname(bin), 'client.mjs');
export const digest = data => createHash('sha256').update(data).digest('hex');
export const nonce = () => randomBytes(12).toString('hex');
export const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
export const write = (dir, file, text) => writeFileSync(join(dir, file), text);

// 只有本脚本构造的诊断可以展示。RPC 异常、子进程日志和模型回复都可能带私有信息。
export class Failure extends Error {}
export function check(ok, reason) {
  if (!ok) throw new Failure(reason);
}
export function buildInfo() {
  check(process.versions.node.split('.')[0] === '24', '请使用 Node 24');
  check(existsSync(bin) && existsSync(client), '缺少发行入口或客户端，请先完成 pnpm build');
  const upstream = read(root, 'NOTICE.md').match(/\b[0-9a-f]{40}\b/)?.[0];
  check(upstream, '未找到上游提交号');
  const build = digest(Buffer.concat([readFileSync(bin), readFileSync(client)]));
  console.log(`Node ${process.version}，上游 ${upstream}，入口和客户端 SHA-256 ${build}`);
}

// 保留本机 CLI 所需的登录环境，杜绝继承外层会话、调试注入、Git 定位及服务地址。
export const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|HOME|USERPROFILE|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|SHELL|LANG|LC_ALL|TMPDIR|TEMP|TMP|XDG_(CONFIG|DATA|STATE|CACHE)_HOME|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|CODEX_HOME|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|OPENAI_(API_KEY|BASE_URL)|ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|GEMINI_API_KEY|GOOGLE_API_KEY)$/i.test(key)));
Object.assign(environment, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_TERMINAL_PROMPT: '0' });
export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: environment, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 }).trimEnd();
}

function project(dir, name) {
  const repo = join(dir, 'project');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', `sample-${nonce()}`);
  const branch = git(repo, 'branch', '--show-current');
  const original = `sample-${nonce()}\n`;
  const phrase = `paper-${nonce()}`;
  write(repo, 'note.txt', original);
  write(repo, 'shared.txt', 'committed\n');
  write(repo, '.gitignore', '.release\n.started\n');
  if (name === 'delegate') write(repo, 'read.mjs', `import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
while (!existsSync('.release')) await wait(150);
process.stdout.write(readFileSync('shared.txt'));
`);
  if (name === 'interrupt') write(repo, 'pause.mjs', `import { writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
writeFileSync('.started', 'running');
await wait(60000);
`);
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Pica', '-c', 'user.email=pica@example.invalid', 'commit', '-qm', '验收样例');
  const head = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'shared.txt', `${phrase}\n`);
  const verifyShared = () => {
    check(git(repo, 'branch', '--show-current') === branch && git(repo, 'rev-parse', 'HEAD') === head, '原工作区分支或提交发生改变');
    check(read(repo, 'shared.txt') === `${phrase}\n` && read(repo, 'note.txt') === original &&
      git(repo, 'status', '--porcelain') === ' M shared.txt', '原工作区未提交内容或文件清单发生改变');
  };
  verifyShared();
  return { repo, branch, head, original, phrase, verifyShared, projectId: randomUUID() };
}

export async function temporary(name, test) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pica-live-')));
  try {
    const sample = project(dir, name);
    const home = join(dir, 'sandbox');
    mkdirSync(home);
    // 临时实例的目录密钥只驻留在宿主内存，跨重启复用，不在系统钥匙串留下条目。
    const key = randomBytes(32);
    await test({ ...sample, dir, data: join(dir, 'data'), home, supplyKey: stdin => stdin.end(key) });
    sample.verifyShared();
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function bounded(promise, ms, reason) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Failure(reason)), ms);
    })]);
  } finally { clearTimeout(timer); }
}

function launchProcess(ctx, data) {
  const env = { ...environment, HOME: ctx.home, USERPROFILE: ctx.home };
  const child = fork(bin, ['--data-dir', data, '--port', '0', '--key-stdin'], {
    cwd: ctx.dir, env, execArgv: [], stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });
  ctx.supplyKey(child.stdin);
  child.stdout.resume();
  child.stderr.resume();
  const exited = new Promise(resolveExit => {
    child.once('exit', code => resolveExit(code));
    child.once('error', () => resolveExit(null));
  });
  const ready = new Promise(resolveReady => child.on('message', message => {
    if (message?.type === 'ready') resolveReady(message);
  }));
  return {
    started: Promise.race([ready, exited]),
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
      child.kill('SIGTERM');
      try { check(await bounded(exited, 15000, '引擎未按时退出') === 0, '引擎未正常退出'); }
      catch (error) { child.kill('SIGKILL'); await exited; throw error; }
    },
  };
}

export async function rejectedStart(ctx, data) {
  const daemon = launchProcess(ctx, data);
  try {
    const result = await bounded(daemon.started, 30000, '拒绝启动检查超时');
    check(Number.isInteger(result) && result > 0, '预期拒绝的进程未以失败状态退出');
  } finally { await daemon.stop(); }
}

// 只有 Provider 的 CLI 使用登录用户主目录。守护进程从启动到退出均使用临时主目录。
export const providerHome = [{ name: 'HOME', value: homedir(), sensitive: false }];
export async function engine(ctx, test) {
  const { connect } = await import(pathToFileURL(client));
  const daemon = launchProcess(ctx, ctx.data);
  let c;
  const subscriptions = [];
  const abort = new AbortController();
  const stop = () => abort.abort(new Failure('用户中止'));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const ready = await bounded(daemon.started, 45000, '引擎启动超时');
    check(ready?.type === 'ready' && Number.isInteger(ready.port) && ready.port > 0 && ready.port <= 65535 &&
      typeof ready.token === 'string' && ready.token.length > 0, '引擎未返回有效就绪信息');
    c = await bounded(connect(ready), 20000, '连接本次引擎超时');
    const session = { ...ctx, c, port: ready.port, subscriptions, signal: abort.signal };
    const interrupted = new Promise((_, reject) => {
      abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true });
    });
    abort.signal.throwIfAborted();
    await bounded(Promise.race([test(session), interrupted]), ctx.timeout, '本项操作超时');
  } finally {
    abort.abort();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    try {
      await bounded(Promise.all(subscriptions.map(unsubscribe => unsubscribe())), 5000, '取消订阅超时');
      if (c) await bounded(c.close(), 5000, '关闭客户端超时');
    } finally { await daemon.stop(); }
  }
}

export async function createProject(ctx) {
  const result = await ctx.c.mutateProject({ type: 'project.create', commandId: randomUUID(),
    projectId: ctx.projectId, workspaceRoot: ctx.repo, title: '纸面验收' });
  check(result.id === ctx.projectId, '项目回执不匹配');
}

export async function selection(ctx, instanceId, driver, custom) {
  // 实例注册异步追随设置变化。指定实例刷新机器状态，避免只刷新工作区时读到旧安装状态。
  let provider;
  const ready = () => provider?.enabled && provider.installed && provider.availability !== 'unavailable';
  for (let attempt = 0; attempt < 6; attempt++) {
    ctx.signal.throwIfAborted();
    if (attempt) await delay(500 * attempt, undefined, { signal: ctx.signal });
    const { providers } = await ctx.c.refreshProviders({
      instanceId, refreshModels: attempt === 0 || Boolean(ready() && !provider.models.length),
    });
    provider = providers.find(row => row.instanceId === instanceId && row.driver === driver);
    if (ready() && provider.auth?.status !== 'unauthenticated' && (custom || provider.models.length)) break;
  }
  check(ready(), `${driver} 未启用或未安装`);
  check(provider.auth?.status !== 'unauthenticated', `${driver} 尚未登录`);
  const model = custom || (provider.models.find(row => row.isDefault) ?? provider.models[0])?.slug;
  check(model && /^[\w./:+-]{1,128}$/.test(model), `${driver} 缺少有效的模型标识`);
  return { instanceId, model };
}

export async function openThread(ctx, modelSelection, workspaceStrategy, threadId = randomUUID()) {
  const response = await ctx.c.launchThread({ commandId: randomUUID(), projectId: ctx.projectId,
    threadId, title: '样例验收', generateTitle: false, runtimeMode: 'full-access', interactionMode: 'default',
    modelSelection, workspaceStrategy: workspaceStrategy ?? { type: 'root', branch: ctx.branch } });
  check(response.threadId === threadId && !response.resumed, '新建线程回执错误');
  return watch(ctx, threadId);
}

export async function watch(ctx, threadId) {
  const events = [];
  let failed = false;
  let synced = false;
  const unsubscribe = ctx.c.subscribeThread({ threadId, afterSequence: 0, requestCompletionMarker: true }, item => {
    if (item.kind === 'event') events.push(item);
    if (item.kind === 'snapshot' || item.kind === 'synchronized' || item.kind === 'event') synced = true;
  }, () => { failed = true; });
  ctx.subscriptions.push(unsubscribe);
  const sequence = (type, matches) => events.find(row => row.event.type === type && matches(row.event.payload))?.sequence;
  const until = async (description, matches) => {
    console.log(`  ${description}`);
    for (;;) {
      ctx.signal.throwIfAborted();
      check(!failed, '线程事件订阅断开');
      const p = await ctx.c.getThreadProjection({ threadId });
      check(p.thread.id === threadId && p.thread.projectId === ctx.projectId, '投影来自其他线程或项目');
      check(!p.thread.rollbackFailure, '引擎报告回滚失败');
      const run = p.runs.find(row => row.status === 'failed');
      if (run) {
        const kind = p.turnItems.findLast(row => row.runId === run.id && row.type === 'error')?.failure.class;
        const category = { usage_limit: '额度限制', permission_error: '权限不足', transport_error: '传输异常', validation_error: '校验失败' }[kind];
        throw new Failure(`运行失败（${category ?? 'Provider 或引擎异常'}）`);
      }
      check(!p.runtimeRequests.some(row => row.status === 'pending'), '出现待人工审批或提问，验收未自动通过');
      if (matches(p)) return p;
      await delay(350);
    }
  };
  await until('订阅线程事件', () => synced);
  const dispatch = async command => {
    const receipt = await ctx.c.dispatchCommand({ commandId: randomUUID(), threadId, ...command });
    check(Number.isSafeInteger(receipt.sequence) && receipt.sequence > 0, '缺少有效命令回执');
    console.log(`  ${command.type} 回执 #${receipt.sequence}`);
    return receipt.sequence;
  };
  const send = async text => {
    const command = { type: 'message.dispatch', commandId: randomUUID(), messageId: randomUUID(), text,
      attachments: [], createdBy: 'user', creationSource: 'web', dispatchMode: { type: 'start_immediately' } };
    return { command, receipt: await dispatch(command) };
  };
  return { threadId, until, dispatch, send, sequence, events };
}
