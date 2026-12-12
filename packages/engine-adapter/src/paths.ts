import { lstatSync, mkdirSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse, resolve, sep } from "node:path";

const forbidden = () => new Error("Pica 数据目录不能指向受保护的 T3 目录或共享文件。");

// 先解析现有前缀，再创建缺失部分，避免通过父目录的别名在受保护目录内留下空目录。
function canonicalPath(input: string): string {
  const absolute = resolve(input);
  const root = parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(sep)) {
    if (part.toLowerCase() === ".t3") throw forbidden();
    current = join(current, part);
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info?.isSymbolicLink()) {
      const target = resolve(dirname(current), readlinkSync(current));
      if (target.toLowerCase().split(sep).includes(".t3")) throw forbidden();
      current = realpathSync.native(current);
      if (current.toLowerCase().split(sep).includes(".t3")) throw forbidden();
    }
  }
  return current;
}

export function prepareDirectory(input: string): string {
  const directory = canonicalPath(input);
  const t3 = join(homedir(), ".t3");
  // T3 本身也可能是链接。这里只核对目录身份，不打开其中的数据。
  if (lstatSync(t3, { throwIfNoEntry: false })?.isSymbolicLink()) {
    const reserved = realpathSync.native(t3).toLowerCase();
    if ((directory.toLowerCase() + sep).startsWith(reserved + sep)) throw forbidden();
  }
  const databases = ["server-owner.sqlite", "orchestration.sqlite", "pica.sqlite"];
  const files = databases.flatMap((name) => [name, `${name}-wal`, `${name}-shm`, `${name}-journal`]);
  for (const name of [...files, "server-runtime.json", "settings.json", "keybindings.json", "environment-id", "secrets", "logs", "attachments", "caches", "worktrees", "tools", "themes", "browser-artifacts"]) {
    const entry = lstatSync(join(directory, name), { throwIfNoEntry: false });
    if (entry?.isSymbolicLink() || (entry?.isFile() && entry.nlink > 1)) throw forbidden();
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return realpathSync.native(directory);
}
