import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import pkg from './package.json' with { type: 'json' };
import { verifyCredentials, verifyInitialization } from './secure-smoke.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'pica-offline-')));
const home = join(root, 'home');
const cwd = join(root, 'checkout');
const data = join(home, '.pica');
const secrets = join(data, 'secrets');
const marker = join(secrets, '.pica-key-id');
const release = join(root, 'release');
const bin = join(release, 'bin.mjs');
const key = randomBytes(32);
const value = randomBytes(32).toString('base64url');
const projectId = randomUUID();
const threadId = randomUUID();
const modelSelection = { instanceId: 'codex', model: 'offline' };
const command = { type: 'message.dispatch', commandId: randomUUID(), threadId, messageId: randomUUID(),
  text: '离线验证', attachments: [], createdBy: 'user', creationSource: 'web', dispatchMode: { type: 'start_immediately' } };
const env = {
  HOME: home, USERPROFILE: home, TMPDIR: root, TMP: root, TEMP: root, LANG: 'C.UTF-8',
  ...(process.platform === 'win32'
    ? { SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32') }
    : { SHELL: '/bin/sh', PATH: '/usr/bin:/bin' }),
};
const state = join(data, 'server-runtime.json');
const dbPath = join(data, 'orchestration.sqlite');
const productPath = join(data, 'pica.sqlite');
const dbRead = (file, query, ...params) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare(query).all(...params); } finally { db.close(); }
};
const projection = () => dbRead(productPath, 'SELECT title, last_event_seq FROM projects CROSS JOIN event_cursor WHERE projects.id = ?', projectId);
const worker = () => dbRead(dbPath, `SELECT effect_id, status, attempt_count FROM orchestration_v2_effect_outbox
  WHERE thread_id = ? AND effect_type = 'provider-turn.start'`, threadId);
const storedAttempts = () => dbRead(dbPath, 'SELECT attempt_id, status FROM orchestration_v2_projection_run_attempts WHERE thread_id = ? ORDER BY attempt_ordinal', threadId);
const highWater = () => dbRead(dbPath, 'SELECT MAX(sequence) AS seq FROM orchestration_events WHERE application_event_version = 2')[0].seq;

async function until(check, message) {
  const deadline = Date.now() + 15000;
  do {
    if (await check()) return;
    await delay(80);
  } while (Date.now() < deadline);
  assert.fail(message);
}

// 只让发行目录看到声明为外部依赖的包，不能从源目录加载工作区代码。
async function stageRelease() {
  mkdirSync(home);
  mkdirSync(cwd);
  cpSync(join(import.meta.dirname, 'dist'), release, { recursive: true });
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    if (version.startsWith('workspace:')) continue;
    const target = join(release, 'node_modules', name);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(realpathSync(join(import.meta.dirname, 'node_modules', name)), target, 'junction');
  }
  return import(pathToFileURL(join(release, 'client.mjs')));
}

function launch(path, input = key) {
  const args = ['--data-dir', path, '--port', '0', '--key-stdin'];
  const child = fork(bin, args, { env, cwd, execArgv: [], stdio: ['pipe', 'pipe', 'pipe', 'ipc'] });
  child.stdin.end(input);
  const log = [];
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => log.push(chunk));
  const closed = once(child, 'close').then(([code]) => code);
  const timer = setTimeout(() => child.kill('SIGKILL'), 45000);
  const started = Promise.race([once(child, 'message').then(([message]) => message), closed]);
  return {
    started,
    async finish() {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
      const code = await closed;
      clearTimeout(timer);
      const output = Buffer.concat(log);
      assert(!output.includes(value) && !output.includes(input), '进程输出包含凭据');
      return { code, output };
    },
  };
}

async function rejectStart(path, expected, input) {
  const daemon = launch(path, input);
  try {
    const result = await daemon.started;
    assert(Number.isInteger(result) && result > 0, '不应成功启动');
  } finally {
    const { output } = await daemon.finish();
    assert(output.includes(expected), `拒绝原因错误，预期 ${expected}`);
  }
}

async function protectedPaths() {
  const reserved = join(home, '.t3');
  const alias = join(home, 'alias');
  const sample = join(reserved, 'sample');
  mkdirSync(reserved);
  writeFileSync(sample, randomUUID());
  symlinkSync(reserved, alias, 'junction');
  const linked = join(root, 'linked');
  mkdirSync(linked);
  linkSync(sample, join(linked, 'orchestration.sqlite'));
  const snapshot = () => [statSync(reserved).mtimeMs, readdirSync(reserved), statSync(sample).mtimeMs, readFileSync(sample, 'utf8')];
  const before = snapshot();
  for (const path of [reserved, alias, join(alias, 'nested'), linked]) {
    await rejectStart(path, '受保护的 T3 目录');
    assert.deepEqual(snapshot(), before);
  }
  console.log('受保护的临时目录、父级符号链接和共享文件均被拒绝，原内容与修改时间一致。');
}

async function withDaemon(connect, use) {
  const daemon = launch(data);
  let client;
  try {
    const ready = await daemon.started;
    assert(ready?.type === 'ready' && ready.port > 0 && ready.token?.length >= 43, '发行入口未就绪');
    const info = JSON.parse(readFileSync(state, 'utf8'));
    assert(info.port === ready.port && info.host === '127.0.0.1' && !JSON.stringify(info).includes(ready.token));
    assert.equal((await fetch(`http://127.0.0.1:${ready.port}/ws`)).status, 401);
    client = await connect(ready);
    await use(client);
  } finally {
    try { await client?.close(); } finally {
      const { code } = await daemon.finish();
      if (client) assert(code === 0 && !existsSync(state), '守护进程未正常释放目录锁和发现文件');
    }
  }
}

function redacted(settings) {
  const item = settings.providerInstances.claudeAgent.environment[0];
  assert(item.valueRedacted && item.value === '' && !JSON.stringify(settings).includes(value), '敏感设置未脱敏');
}

async function testEngine(connect) {
  // 明确指向临时目录中不存在的驱动。可观察真实 Worker 的失败终态，永远不启动模型。
  mkdirSync(data);
  const instances = {
    codex: { driver: 'codex', enabled: true, config: { binaryPath: join(root, 'unavailable') } },
    claudeAgent: { driver: 'claudeAgent', enabled: false },
  };
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ providerInstances: instances, enableProviderUpdateChecks: false }));
  let receipt, runId, attempts, effects, cursor;
  await withDaemon(connect, async c => {
    await rejectStart(data, '已有 Pica 服务');
    const settings = await c.getSettings();
    assert(!settings.enableProviderUpdateChecks && settings.providerInstances.codex.config.binaryPath === instances.codex.config.binaryPath);
    instances.claudeAgent.environment = [{ name: 'PICA_SAMPLE', value, sensitive: true }];
    redacted(await c.updateSettings({ patch: { providerInstances: instances } }));
    const project = await c.mutateProject({ type: 'project.create', commandId: randomUUID(), projectId,
      title: '初始项目', workspaceRoot: cwd, defaultModelSelection: modelSelection });
    assert.equal(project.id, projectId);
    await until(() => projection()[0]?.title === '初始项目', '项目创建未投影');
    cursor = projection()[0].last_event_seq;
    const thread = await c.launchThread({ commandId: randomUUID(), threadId, projectId, title: '离线线程', generateTitle: false,
      modelSelection, runtimeMode: 'approval-required', interactionMode: 'default', workspaceStrategy: { type: 'root' } });
    assert.equal(thread.threadId, threadId);
    receipt = await c.dispatchCommand(command);
    assert(receipt.sequence > cursor);
    await until(async () => {
      const p = await c.getThreadProjection({ threadId });
      const run = p.runs.find(row => row.userMessageId === command.messageId);
      effects = worker();
      if (run?.status !== 'failed' || effects[0]?.status !== 'succeeded') return false;
      runId = run.id;
      attempts = storedAttempts();
      return p.turnItems.some(row => row.type === 'error' && row.runId === runId && row.failure.class === 'provider_error');
    }, '真实 Worker 未收敛到缺少驱动的预期终态');
    // 上游对本机驱动缺失最多重试到第 5 次，始终对应同一条效果和同一次运行尝试。
    assert(effects.length === 1 && effects[0].attempt_count === 5 && attempts.length === 1);
    await c.mutateProject({ type: 'project.update', commandId: randomUUID(), projectId, title: '更新项目' });
    await until(() => projection()[0]?.title === '更新项目' && projection()[0].last_event_seq === highWater(), '产品库没有追平事件');
    assert.equal(dbRead(dbPath, 'SELECT COUNT(*) AS n FROM effect_sql_migrations')[0].n, 62);
    assert.equal(dbRead(dbPath, "SELECT name FROM sqlite_schema WHERE name = 'event_cursor'").length, 0);
    assert.equal(dbRead(productPath, "SELECT name FROM sqlite_schema WHERE name = 'orchestration_events'").length, 0);
  });
  console.log('独立发行目录、目录锁、双库迁移、项目实时投影与 EffectWorker 实际消费通过。');

  // 仅在测试实例正常退出后把产品快照退回创建时刻，保留引擎库的真实提交。
  const db = new DatabaseSync(productPath);
  try {
    db.exec('BEGIN');
    db.prepare("UPDATE projects SET title = '初始项目' WHERE id = ?").run(projectId);
    db.prepare('UPDATE event_cursor SET last_event_seq = ? WHERE id = 1').run(cursor);
    db.exec('COMMIT');
  } finally { db.close(); }
  await rejectStart(data, 'SecretStoreSecureError', randomBytes(32));
  await withDaemon(connect, async c => {
    redacted(await c.getSettings());
    const rows = projection();
    assert(rows.length === 1 && rows[0].title === '更新项目' && rows[0].last_event_seq === highWater());
    assert.equal((await c.dispatchCommand(command)).sequence, receipt.sequence);
    const p = await c.getThreadProjection({ threadId });
    assert(p.runs.length === 1 && p.runs[0].id === runId && p.runs[0].status === 'failed');
    assert.deepEqual(storedAttempts(), attempts);
    assert.deepEqual(worker(), effects);
  });
  await verifyCredentials(secrets, key, Buffer.from(value));
  console.log('重启补齐游标与命令去重通过，设置已脱敏，密文认证和并发独占创建通过。');
}

function testBridge() {
  const negative = spawnSync(process.execPath, [bin, 'acp-mcp-bridge'], { env, cwd, input: '', timeout: 10000 });
  assert(negative.status === 2 && negative.stdout.length === 0 && negative.stderr.includes('T3_ACP_MCP_AUTHORIZATION'));
  const args = [join(import.meta.dirname, 'bridge-smoke.mjs'), bin, data, threadId];
  const result = spawnSync(process.execPath, args, { env, cwd, input: key, timeout: 40000 });
  assert.equal(result.status, 0, '生产注册表与发行入口的 ACP 桥接失败');
  console.log('ACP 缺凭据拒绝、会话签发、初始化、工具发现、当前实例与线程归属通过。');
}

try {
  const { connect } = await stageRelease();
  await protectedPaths();
  await rejectStart(data, '目录密钥长度错误', randomBytes(31));
  await rejectStart(data, '目录密钥长度错误', randomBytes(33));
  await verifyInitialization(join(root, 'concurrency'));
  await testEngine(connect);
  testBridge();
  for (const file of readdirSync(data, { recursive: true })) {
    const path = join(data, file);
    if (!statSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    assert(!bytes.includes(value) && !bytes.includes(key), '测试数据目录落盘了明文凭据');
  }
  unlinkSync(marker);
  await rejectStart(data, 'SecretStoreSecureError');
  assert(!existsSync(marker));
  console.log('宿主管道注入通过，丢失密钥标识时拒绝启动。');
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
