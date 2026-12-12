import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import electron from 'electron';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const directory = mkdtempSync(join(tmpdir(), 'pica-desktop-'));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|TMPDIR|TEMP|TMP|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/i.test(key)));
Object.assign(env, { HOME: directory, USERPROFILE: directory, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' });
if (process.platform !== 'win32') env.SHELL = '/bin/sh';
const repo = join(directory, 'sample');
const data = join(directory, 'data');
const runtime = join(data, 'server-runtime.json');
try {
  mkdirSync(repo);
  mkdirSync(data);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ enableProviderUpdateChecks: false, providerInstances: {
    codex: { driver: 'codex', enabled: true, config: { binaryPath: join(directory, 'unavailable') } },
    claudeAgent: { driver: 'claudeAgent', enabled: false },
  } }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, stdio: 'pipe' });
  git('init', '-b', 'desk-sample');
  writeFileSync(join(repo, 'sample.txt'), 'sample\n');
  git('add', 'sample.txt');
  git('-c', 'user.name=Example', '-c', 'user.email=example@example.invalid', 'commit', '-m', '验收样例');
  writeFileSync(join(repo, 'sample.txt'), 'changed\n');
  const child = spawn(electron, [join(import.meta.dirname, 'smoke-main.mjs')], { cwd: directory, env, stdio: ['ignore', 'inherit', 'inherit'] });
  const timer = setTimeout(() => child.kill('SIGTERM'), 85000);
  const [code] = await once(child, 'exit');
  clearTimeout(timer);
  assert.equal(code, 0, 'Electron 宿主冒烟未通过');
  assert(!existsSync(runtime), '守护进程没有释放目录');
  for (const pid of JSON.parse(readFileSync(join(directory, 'pids.json'), 'utf8'))) {
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  }
  console.log('Electron 和独立守护进程已退出，PTY 已回收。');
  const headless = join(directory, 'headless');
  mkdirSync(headless);
  writeFileSync(join(headless, 'settings.json'), readFileSync(join(data, 'settings.json')));
  const args = [import.meta.dirname, '--headless', '--data-dir', headless, '--key-stdin'];
  const service = spawn(electron, args, { cwd: directory, env, stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = once(service, 'exit');
  const limit = setTimeout(() => service.kill('SIGTERM'), 35000);
  try {
    service.stdin.end(randomBytes(32));
    const lines = createInterface({ input: service.stdout });
    let online = false;
    for await (const line of lines) {
      if (line.includes('无窗口服务已启动')) { online = true; break; }
    }
    assert(online, '无窗口入口启动失败');
    const state = join(headless,'server-runtime.json');
    const pid = JSON.parse(readFileSync(state, 'utf8')).pid;
    const second = spawn(electron, args, { cwd: directory, env, stdio: ['pipe', 'ignore', 'inherit'] });
    second.stdin.on('error', () => {}).end(randomBytes(32));
    const secondLimit = setTimeout(() => second.kill('SIGTERM'), 10000);
    const [secondCode] = await once(second, 'exit');
    clearTimeout(secondLimit);
    assert.equal(secondCode, 0);
    assert.equal(JSON.parse(readFileSync(state, 'utf8')).pid, pid);
  } finally {
    clearTimeout(limit);
    service.kill('SIGTERM');
    await exited;
  }
  assert(!existsSync(join(headless,'server-runtime.json')));
  console.log('无窗口入口、单实例保护和优雅退出通过。');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
