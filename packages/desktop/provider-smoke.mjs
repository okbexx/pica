import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import electron from 'electron';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'pica-auth-')));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/i.test(key)));
Object.assign(env, { HOME: root, USERPROFILE: root, TMPDIR: root, TMP: root, TEMP: root, SHELL: '/bin/sh', PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' });
const secret = randomBytes(32).toString('base64url');
try {
  const binaryPath = join(root, 'offline.mjs');
  writeFileSync(binaryPath, `#!${process.execPath}\n${readFileSync(join(import.meta.dirname, '../engine-adapter/product-offline-driver.mjs'), 'utf8')}`, { mode: 0o700 });
  mkdirSync(join(root, 'data'));
  writeFileSync(join(root, 'data/settings.json'), JSON.stringify({ enableProviderUpdateChecks: false, providerInstances: {
    codex: { driver: 'codex', enabled: true, config: { binaryPath, customModels: ['offline'] } },
    claudeAgent: { driver: 'claudeAgent', enabled: false },
  } }));
  const child = spawn(electron, [join(import.meta.dirname, 'provider-smoke-main.mjs')], { env, cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  const timer = setTimeout(() => child.kill('SIGTERM'), 55000);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
  child.stdin.end(secret);
  const [code] = await once(child, 'close');
  clearTimeout(timer);
  assert(!output.includes(secret), '测试口令出现在输出中');
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!item.isFile()) continue;
    const content = readFileSync(join(item.parentPath, item.name));
    assert(!content.includes(secret) && !content.includes(Buffer.from(secret, 'utf16le')), '测试口令出现在临时文件中');
  }
  if (code || !output.includes('完成受信窗口验证')) throw new Error(output.split('\n').filter(line => line.startsWith('阶段')).join(' '));
  console.log('受信窗口 CLI 登录与取消、设备码、浏览器同意和回调、凭据、网关换址、密钥清理与隐私检查通过。');
} finally { rmSync(root, { recursive: true, force: true }); }
