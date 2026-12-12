import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import electron from 'electron';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'pica-native-')));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/i.test(key)));
Object.assign(env, { HOME: root, USERPROFILE: root, TMPDIR: root, TMP: root, TEMP: root, SHELL: '/bin/sh', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' });
try {
  for (const name of ['data', 'cli']) {
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, 'settings.json'), JSON.stringify({ enableProviderUpdateChecks: false, providerInstances: {
      codex: { driver: 'codex', enabled: true, config: { binaryPath: join(root, 'unavailable') } },
      claudeAgent: { driver: 'claudeAgent', enabled: false },
    } }));
  }
  mkdirSync(join(root, 'sample'));
  const child = spawn(electron, [join(import.meta.dirname, 'native-smoke-main.mjs')], { env, cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  const timer = setTimeout(() => child.kill('SIGTERM'), 75000);
  const [code] = await once(child, 'exit');
  clearTimeout(timer);
  assert.equal(code, 0);
  assert(existsSync(join(root,'verified')));
  assert(!existsSync(join(root, 'data/server-runtime.json')));
  assert(!readdirSync(root).some(name => /^pica-(album|video)-/.test(name)));
  const cli = join(root, '.local/bin/pica');
  const server = spawn(cli, ['--headless', '--key-stdin', '--data-dir', join(root, 'cli')], { env, cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = once(server, 'exit');
  const timeout = setTimeout(() => server.kill('SIGTERM'), 30000);
  const file = join(root, 'cli/server-runtime.json');
  try {
    server.stdin.end(randomBytes(32));
    for await (const line of createInterface({ input: server.stdout })) if (line.includes('无窗口服务已启动')) break;
    const { host, port } = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(host, '127.0.0.1');
    assert(port > 0);
    assert.equal((await fetch(`http://${host}:${port}/product`, { method: 'POST' })).status, 401);
  } finally {
    clearTimeout(timeout);
    server.kill('SIGTERM');
    await exit;
  }
  assert(!existsSync(file));
  console.log('临时命令无头启动、回环认证、退出及资源清理通过。');
} finally { rmSync(root, { recursive: true, force: true }); }
