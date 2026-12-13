import { listLoginShellCandidates, mergePathValues } from '@t3tools/shared/shell';
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

// 登录脚本可能打印欢迎信息、阻塞读输入，甚至留下持有管道的后台任务。所有候选共享一个时限。
function probe(command: string, args: string[], timeout: number) {
  return new Promise<string>((resolve) => {
    const child = spawn(command, args, { cwd: homedir(), stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    const finish = (result: string) => {
      clearTimeout(timer);
      child.stdout.destroy();
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      resolve(result);
    };
    const timer = setTimeout(() => finish(''), timeout);
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
      if (output.length > 512 * 1024) finish('');
    });
    child.once('error', () => finish(''));
    child.once('close', (code) => finish(code === 0 ? output : ''));
  });
}

const allowed =
  /^(?:PATH|LANG|LC_[A-Z_]+|SSH_AUTH_SOCK|(?:HTTPS?|ALL|NO)_PROXY|(?:https?|all|no)_proxy|SSL_CERT_(?:FILE|DIR)|NODE_EXTRA_CA_CERTS|HOMEBREW_(?:PREFIX|CELLAR|REPOSITORY)|XDG_(?:CONFIG_HOME|DATA_HOME|RUNTIME_DIR|CURRENT_DESKTOP|SESSION_DESKTOP|SESSION_TYPE)|DBUS_SESSION_BUS_ADDRESS|DISPLAY|WAYLAND_DISPLAY|__MISE_DIFF|PNPM_HOME|NVM_(?:DIR|BIN)|FNM_(?:DIR|MULTISHELL_PATH)|VOLTA_HOME)$/;
async function loginEnvironment() {
  const until = Date.now() + 5000;
  const env: Record<string, string> = {};
  for (const shell of listLoginShellCandidates(process.platform, process.env.SHELL)) {
    if (!isAbsolute(shell) || Date.now() >= until) continue;
    const output = await probe(
      shell,
      ['-ilc', `printf '\\0PICA_ENV\\0'; /usr/bin/env -0`],
      until - Date.now(),
    );
    const body = output.split('\0PICA_ENV\0')[1];
    if (!body) continue;
    for (const entry of body.split('\0')) {
      const eq = entry.indexOf('=');
      const key = entry.slice(0, eq);
      if (eq > 0 && allowed.test(key) && entry.length > eq + 1) env[key] = entry.slice(eq + 1);
    }
    if (env.PATH) {
      process.env.SHELL = shell;
      break;
    }
  }
  return env;
}

export async function installShellEnvironment() {
  if (process.platform === 'win32') return;
  const mac = process.platform === 'darwin';
  const [shell, launch, agent] = await Promise.all([
    loginEnvironment(),
    mac ? probe('/bin/launchctl', ['getenv', 'PATH'], 1500) : '',
    mac && !process.env.SSH_AUTH_SOCK ? probe('/bin/launchctl', ['getenv', 'SSH_AUTH_SOCK'], 1500) : '',
  ]);
  const env = process.env;
  for (const [key, value] of Object.entries(shell)) {
    if (key !== 'PATH' && (!env[key] || key === '__MISE_DIFF')) env[key] = value;
  }
  if (!env.SSH_AUTH_SOCK && agent.trim()) env.SSH_AUTH_SOCK = agent.trim();
  if (mac && !env.LANG && !env.LC_ALL && !env.LC_CTYPE) env.LC_CTYPE = 'en_US.UTF-8';
  const home = homedir();
  const nvm = join(env.NVM_DIR || join(home, '.nvm'), 'versions/node');
  const versions = await readdir(nvm).catch(() => [] as string[]);
  const fallback = [
    join(home, '.local/bin'),
    env.PNPM_HOME,
    join(home, 'Library/pnpm'),
    join(home, '.local/share/pnpm'),
    join(home, '.volta/bin'),
    join(home, '.bun/bin'),
    ...versions
      .filter((v) => /^v\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((v) => join(nvm, v, 'bin')),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ];
  const paths = [shell.PATH, launch.trim(), env.PATH, ...fallback].join(':').split(':').filter(isAbsolute);
  env.PATH = mergePathValues(paths.join(':'), undefined, process.platform)!;
}
