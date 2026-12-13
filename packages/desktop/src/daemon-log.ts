import {
  constants,
  closeSync,
  fchmodSync,
  fstatSync,
  mkdirSync,
  openSync,
  renameSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

// SDK 会把用户正文、环境和多行凭据写在任意位置。只记录可识别的诊断类别和固定错误码。
const diagnostics = [
  /\b(?:ENOENT|EACCES|EPERM|ENOSPC|EMFILE|EADDRINUSE|ENOTDIR|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ERR_DLOPEN_FAILED|SQLITE_BUSY|SQLITE_CANTOPEN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EPIPE|SIGKILL|SIGTERM)\b/,
  /\b(?:provider turn start failed|provider event ingestion failed|authentication failed|unauthorized|forbidden|not found on PATH|timed out|rate limit|invalid API key|unable to verify|certificate has expired|keychain|sqlite|migration|failed to spawn)\b/i,
  /\b(?:ClaudeAgent|Claude|Codex|Antigravity|OpenCode|Cursor|node-pty|keyring|fff-node|spawn-helper|ACP|MCP)\b/i,
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|ExperimentalWarning|DeprecationWarning|ERROR|WARN|FATAL)\b/i,
];
export function daemonLog(directory: string) {
  const logs = join(directory, 'logs');
  const path = join(logs, 'daemon.log');
  const limit = 2 * 1024 * 1024;
  function write(event: string) {
    let fd: number | undefined;
    try {
      mkdirSync(logs, { recursive: true, mode: 0o700 });
      const flags =
        constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_CREAT |
        constants.O_NOFOLLOW |
        constants.O_NONBLOCK;
      fd = openSync(path, flags, 0o600);
      const info = fstatSync(fd);
      if (!info.isFile() || info.nlink !== 1) return;
      const line = `${new Date().toISOString()} ${event}\n`;
      if (info.size + Buffer.byteLength(line) > limit) {
        renameSync(path, `${path}.1`);
        closeSync(fd);
        fd = undefined;
        fd = openSync(path, flags | constants.O_EXCL, 0o600);
      } else if ((info.mode & 0o777) !== 0o600) fchmodSync(fd, 0o600);
      writeSync(fd, line);
    } catch {
      /* 诊断目录不可写时仍要允许用户使用工作台。 */
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  function capture(stream: Readable, source: 'stdout' | 'stderr') {
    let tail = '';
    function record(text: string) {
      if (!text.trim()) return;
      const tags = diagnostics.flatMap((pattern) => text.match(pattern)?.[0] ?? []);
      write(`${source} ${tags.join(' ') || '[已省略非结构化输出]'}`);
    }
    stream
      .setEncoding('utf8')
      .on('data', (chunk) => {
        const lines = (tail + chunk).split(/\r?\n/);
        tail = lines.pop()!.slice(-8192);
        if (lines.length) record(lines.join(' '));
      })
      .once('end', () => record(tail));
  }
  return { write, capture };
}
