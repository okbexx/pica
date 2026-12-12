import { app, clipboard, dialog, type BrowserWindow, type Session } from 'electron';
import { lstat, readFile, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { prepareDirectory } from '../../engine-adapter/src/paths.ts';
import type { DesktopDaemon } from './daemon.ts';
import type { CliInfo, DesktopHost, SystemInfo } from './contract.ts';
import { cacheSessions } from './sessions.ts';

async function attributes(path: string) {
  try { return await lstat(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}
function cliPath() { return join(homedir(), '.local', 'bin', 'pica'); }
function launcher() {
  const args = app.isPackaged ? [join(process.resourcesPath, 'bin', 'pica')] : [process.execPath, app.getAppPath()];
  const quoted = args.map(arg => `'${arg.replaceAll("'", "'\\''")}'`).join(' ');
  const clean = app.isPackaged ? '' : 'unset ELECTRON_RUN_AS_NODE NODE_OPTIONS PICA_DAEMON_TOKEN\n';
  return `#!/bin/sh\n# Pica 桌面命令\n${clean}exec ${quoted} "$@"\n`;
}
async function cliInfo(): Promise<CliInfo> {
  const path = cliPath();
  const onPath = (process.env.PATH ?? '').split(delimiter).some(item => resolve(item) === dirname(path));
  const file = await attributes(path);
  const own = file?.isFile() && file.nlink === 1 && file.size === Buffer.byteLength(launcher()) &&
    await readFile(path, 'utf8') === launcher();
  return { path, onPath, state: !file ? 'absent' : own ? 'installed' : 'conflict' };
}
async function cacheSize(sessions: Session[]) {
  const sizes = await Promise.all(sessions.map(item => item.getCacheSize()));
  return sizes.reduce((bytes, size) => bytes + size, 0);
}
async function notices() {
  return JSON.parse(await readFile(join(import.meta.dirname, 'notices.json'), 'utf8')) as {
    engineCommit: string; licenses: { name: string; text: string }[];
  };
}
export function systemServices(window: BrowserWindow, daemon: DesktopDaemon) {
  async function systemInfo(): Promise<SystemInfo> {
    const { directory, port, state: connection } = daemon;
    const databases = await Promise.all(['orchestration.sqlite', 'pica.sqlite'].map(async name => {
      const db = join(directory, name);
      return { name, bytes: (await attributes(db))?.size ?? 0, walBytes: (await attributes(db + '-wal'))?.size ?? 0 };
    }));
    return {
      directory, port, connection, databases, engineCommit: (await notices()).engineCommit,
      version: app.getVersion(), node: process.versions.node, electron: process.versions.electron,
      cacheBytes: await cacheSize(await cacheSessions()), cli: await cliInfo(),
    };
  }
  async function save(name: string, contents: string | Buffer) {
    const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: name });
    if (canceled || !filePath) return null;
    await writeFile(filePath, contents, { flag: 'wx', mode: 0o600 });
    return filePath;
  }
  return {
    systemInfo,
    async exportBookHtml(html) {
      if (typeof html !== 'string') throw new Error('产品书内容无效。');
      return save('Pica.html', html);
    },
    async copyBookMarkdown(markdown) {
      if (typeof markdown !== 'string') throw new Error('产品书内容无效。');
      clipboard.writeText(markdown);
    },
    async clearCache() {
      const sessions = await cacheSessions();
      const beforeBytes = await cacheSize(sessions);
      await Promise.all(sessions.map(item => item.clearCache()));
      return { beforeBytes, afterBytes: await cacheSize(sessions) };
    },
    async exportDiagnostics() {
      const { version, node, electron, connection, databases, cacheBytes, cli, engineCommit, port } = await systemInfo();
      // 只列举固定来源的标量。原始日志、请求、地址和任何用户提供的文本均不进入导出。
      const issues = [];
      if (!port) issues.push('SERVICE_OFFLINE');
      if (databases.some(item => !item.bytes)) issues.push('DATABASE_MISSING');
      if (cli.state === 'conflict') issues.push('CLI_OCCUPIED');
      const report = { createdAt: new Date().toISOString(), version, node, electron, engineCommit,
        platform: process.platform, arch: process.arch, connection, databases, cacheBytes, cli: cli.state, issues };
      return save('pica-diagnostics.json', JSON.stringify(report, null, 2));
    },
    async licenses() { return (await notices()).licenses; },
    async exportChromiumLicenses() {
      const file = 'LICENSES.chromium.html';
      return save(file, await readFile(join(import.meta.dirname, file)));
    },
    async installCli() {
      if (process.platform === 'win32') throw new Error('当前安装命令需要支持 sh 的系统。');
      const path = cliPath();
      prepareDirectory(dirname(path));
      const info = await cliInfo();
      if (info.state === 'absent') await writeFile(path, launcher(), { flag: 'wx', mode: 0o755 });
      return cliInfo();
    },
    async uninstallCli() {
      const info = await cliInfo();
      if (info.state === 'installed') {
        prepareDirectory(dirname(info.path));
        await unlink(info.path);
      }
      return cliInfo();
    },
  } satisfies Pick<DesktopHost, 'systemInfo' | 'clearCache' | 'exportDiagnostics' | 'exportBookHtml' | 'copyBookMarkdown' | 'licenses' | 'exportChromiumLicenses' | 'installCli' | 'uninstallCli'>;
}
