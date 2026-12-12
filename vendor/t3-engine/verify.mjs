import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const base = import.meta.dirname;
const upstream = join(base, 'upstream');
const manifestPath = join(base, 'manifest.json');
const [mode, repository, revision] = process.argv.slice(2);
const record = mode === '--record';
const previous = record ? undefined : JSON.parse(readFileSync(manifestPath, 'utf8'));
const commit = record ? revision : previous.commit;
assert(/^[a-f0-9]{40}$/.test(commit), '必须使用完整的上游提交号');

// 同步时只读指定提交的 Git 对象。日常校验使用清单记下的差异，不依赖上游仓库。
function sourceTree() {
  const output = execFileSync('git', ['-C', repository, 'ls-tree', '-rz', commit, '--',
    'apps/server', 'apps/desktop/src/preview', 'apps/desktop/package.json', 'packages', 'patches', 'LICENSE'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return new Map(output.split('\0').filter(Boolean).map(row => {
    const [header, path] = row.split('\t');
    return [path, header.split(' ')[2]];
  }));
}
const originals = record ? sourceTree() : undefined;
const blob = data => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
const digest = data => createHash('sha256').update(data).digest('hex');
function files(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    if (entry.name === 'node_modules') return [];
    const path = prefix + entry.name;
    if (entry.isDirectory()) return files(join(directory, entry.name), `${path}/`);
    assert(entry.isFile(), `引擎目录含链接或特殊文件 ${path}`);
    return path;
  }).sort();
}

// 从发行入口解析静态、动态和纯类型依赖，不把整棵 vendor 目录预先加入编译输入。
const entries = ['engine-adapter', 'desktop'];
const tsc = join(base, '../../node_modules/typescript/bin/tsc');
const inputs = new Set(entries.flatMap(name => {
  const project = join(base, '../../packages', name, 'tsconfig.json');
  const list = execFileSync(process.execPath, [tsc, '-p', project, '--listFilesOnly'], {
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  return list.trim().split(/\r?\n/).map(path => relative(upstream, path).split(sep).join('/'));
}));
const selected = files(upstream);
const sources = paths => paths.filter(path => !path.startsWith('../') && !path.includes('node_modules/') && !path.endsWith('/package.json')).sort();
assert.deepEqual(sources([...inputs]), sources(selected), '引擎文件集合与入口的依赖闭包不一致');
const packages = {};
const adapted = {};
const source = createHash('sha256');
for (const path of selected) {
  const data = readFileSync(join(upstream, path));
  const local = blob(data);
  const original = record ? originals.get(path) : previous.adapted[path] ?? local;
  assert(original, `上游提交缺少 ${path}`);
  if (original !== local) adapted[path] = original;
  source.update(`${path}\0${original}\n`);
  const name = path.split('/').slice(0, 2).join('/');
  const group = packages[name] ??= { files: 0, hash: createHash('sha256') };
  group.files++;
  group.hash.update(`${path}\0${digest(data)}\n`);
}
const preserved = {};
for (const path of ['LICENSE', ...files(join(base, 'patches'), 'patches/')]) {
  const data = readFileSync(join(base, path));
  if (record) assert.equal(blob(data), originals.get(path), `须原样保留 ${path}`);
  preserved[path] = digest(data);
}
const manifest = {
  upstream: 't3code', commit, license: 'MIT', preserved,
  files: selected.length, sourceTreeSha256: source.digest('hex'),
  packages: Object.fromEntries(Object.entries(packages).map(([name, { files, hash }]) =>
    [name, { files, sha256: hash.digest('hex') }])),
  adapted,
};
if (record) writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
else assert.deepEqual(manifest, previous, '引擎源码、许可证或补丁与同步清单不一致');
console.log(`引擎闭包 ${manifest.files} 个文件，${Object.keys(packages).length} 个工作区包，${Object.keys(adapted).length} 个本地差异。`);
