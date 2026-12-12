import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

// 不应用替换对象，不联网补取缺失对象，也不转发可能含路径或凭据的 Git 输出。
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function git(args, input, maxBuffer = 128 * 1024 * 1024) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
    input, maxBuffer, stdio: ['pipe', 'pipe', 'pipe'],
  });
}
const lines = (args) => decode.decode(git(args)).split('\n').filter(Boolean);
const names = (args) => decode.decode(git([...args, '-z'])).split('\0').filter(Boolean);

// 先取得长度，再按批次读取精确字节。大文件独立成批，不按行截断二进制内容。
function objects(ids) {
  if (!ids.length) return [];
  const stats = git(['cat-file', '--batch-check'], ids.join('\n') + '\n').toString('ascii').trimEnd().split('\n');
  if (stats.length !== ids.length) throw new Error();
  return stats.map((header, index) => {
    const [id, type, length] = header.split(' ');
    const size = Number(length);
    if (id !== ids[index] || !Number.isSafeInteger(size)) throw new Error();
    return { id, type, size, header };
  });
}

function* batches(entries) {
  for (let i = 0; i < entries.length;) {
    const batch = [];
    let bytes = 0;
    do {
      const obj = entries[i++];
      batch.push(obj);
      bytes += obj.header.length + 2 + obj.size;
    } while (i < entries.length && bytes + entries[i].size < 16 * 1024 * 1024);
    const data = git(['cat-file', '--batch'], batch.map((obj) => obj.id).join('\n') + '\n', bytes);
    let start = 0;
    for (const obj of batch) {
      const end = data.indexOf(10, start);
      if (end < 0 || data.toString('ascii', start, end) !== obj.header) throw new Error();
      start = end + 1;
      yield { ...obj, data: data.subarray(start, start + obj.size) };
      start += obj.size;
      if (data[start++] !== 10) throw new Error();
    }
    if (data.length !== start) throw new Error();
  }
}

export function worktree(audit) {
  const root = decode.decode(git(['rev-parse', '--show-toplevel'])).replace(/\n$/, '');
  process.chdir(root);
  const staged = new Set(names(['diff', '--cached', '--no-renames', '--name-only', '--diff-filter=ACMRTU']));
  const index = new Map();
  const counts = { 跟踪: 0, 未跟踪: 0, 已删除: 0, 暂存差异: 0 };
  function inspect(path, mode, id) {
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (stat && (stat.isFile() || stat.isSymbolicLink())) {
      const data = stat.isSymbolicLink() ? readlinkSync(path, { encoding: 'buffer' }) : readFileSync(path);
      counts[id ? '跟踪' : '未跟踪']++;
      audit.file(path, data, '工作树');
      if (!staged.has(path)) return;
      const hash = createHash(id.length === 40 ? 'sha1' : 'sha256').update(`blob ${data.length}\0`).update(data).digest('hex');
      if (hash === id) return;
    } else if (!stat && id && mode !== '160000') {
      counts.已删除++;
      if (!staged.has(path)) return;
    } else {
      audit.problem(path, '工作树', '未覆盖的目录或特殊文件');
      return;
    }
    counts.暂存差异++;
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(path);
  }
  for (const record of names(['ls-files', '--stage', '--cached'])) {
    const [, mode, id, stage, path] = /^(\d+) (\w+) (\d)\t(.+)$/s.exec(record);
    if (stage !== '0') audit.problem(path, '暂存区', '未解决冲突');
    else inspect(path, mode, id);
  }
  for (const path of names(['ls-files', '--others', '--exclude-standard'])) inspect(path);
  for (const { id, data, type } of batches(objects([...index.keys()]))) {
    if (type !== 'blob') throw new Error();
    for (const path of index.get(id)) audit.file(path, data, '暂存区');
  }
  return counts;
}

// 一个对象可能先出现在说明文档，随后改名成为界面代码。必须保留每个不同的完整路径。
function parseTree(data, hashBytes) {
  const entries = [];
  let start = 0;
  while (start < data.length) {
    const space = data.indexOf(32, start);
    const nul = data.indexOf(0, space + 1);
    if (space < 0 || nul < 0 || nul + 1 + hashBytes > data.length) throw new Error();
    const mode = data.toString('ascii', start, space);
    const name = decode.decode(data.subarray(space + 1, nul));
    start = nul + 1 + hashBytes;
    entries.push({ mode, name, id: data.toString('hex', nul + 1, start) });
  }
  return entries;
}

export function history(audit, ref) {
  if (lines(['rev-parse', '--is-shallow-repository'])[0] !== 'false') throw new Error();
  const targets = ref ? lines(['rev-parse', '--verify', '--end-of-options', `${ref}^{object}`]) : ['--all'];
  const refs = ref ? [ref] : lines(['for-each-ref', '--format=%(refname)']);
  for (const name of refs) audit.metadata(name, '引用');
  const ids = lines(['rev-list', '--objects', '--no-object-names', ...targets]);
  if (!ids.length) throw new Error();
  const roots = new Set(), trees = new Map(), blobs = new Map();
  const counts = { 引用: refs.length, 提交: 0, 附注标签: 0, 目录树: 0, 内容对象: 0, 路径版本: 0 };
  // 原样读取提交和标签，包含作者、提交者、标签签署者、签名头、消息及正文尾注。
  const meta = [], contents = [];
  for (const entry of objects(ids)) {
    if (entry.type === 'blob') {
      contents.push(entry);
      blobs.set(entry.id, new Set());
    } else meta.push(entry);
  }
  for (const { id, data, type } of batches(meta)) {
    if (type === 'tree') {
      trees.set(id, parseTree(data, id.length / 2));
    } else if (type === 'commit' || type === 'tag') {
      const text = decode.decode(data);
      if (type === 'commit') {
        counts.提交++;
        roots.add(/^tree ([0-9a-f]+)\n/.exec(text)[1]);
      } else counts.附注标签++;
      audit.metadata(text, `${type === 'tag' ? '标签' : '提交'}@${id.slice(0, 12)}`);
    } else throw new Error();
  }
  // 标签也能直接指向独立的树或文件。不要依赖 rev-list 为去重对象给出的单一路径。
  const children = new Set();
  for (const entries of trees.values()) for (const entry of entries) {
    if (entry.mode === '40000') children.add(entry.id);
  }
  for (const id of trees.keys()) if (!children.has(id)) roots.add(id);
  const visited = new Set();
  function visit(id, prefix) {
    const key = `${id}:${prefix}`;
    if (visited.has(key)) return;
    visited.add(key);
    for (const entry of trees.get(id)) {
      const path = prefix + entry.name;
      if (entry.mode === '40000') visit(entry.id, path + '/');
      else if (entry.mode === '160000') audit.problem(path, '历史', '未覆盖的子模块');
      else blobs.get(entry.id).add(path);
    }
  }
  for (const id of roots) visit(id, '');
  for (const { id, data } of batches(contents)) {
    const paths = blobs.get(id);
    if (!paths.size) paths.add('');
    for (const path of paths) {
      counts.路径版本++;
      audit.file(path, data, `历史@${id.slice(0, 12)}`);
    }
  }
  counts.目录树 = trees.size;
  counts.内容对象 = blobs.size;
  return counts;
}
