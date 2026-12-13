import { chmodSync, copyFileSync, existsSync, globSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import desktop from '../package.json' with { type: 'json' };

const packages = resolve(import.meta.dirname, '../..');
const engine = join(packages, 'engine-adapter');
const manifest = dir => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));

// 按声明方解析 pnpm 的实际版本，分发目录中不保留工作区链接。
function dependency(dir, name) {
  const require = createRequire(join(dir, 'package.json'));
  const path = require.resolve.paths(name).map(base => join(base, name)).find(file => existsSync(join(file, 'package.json')));
  if (!path) throw new Error(`未安装 ${name}。请先安装锁定的工作区依赖。`);
  return realpathSync(path);
}

function copy(src, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
}

function include(src, dest, patterns) {
  for (const pattern of patterns) {
    const files = globSync(pattern, { cwd: src });
    if (!files.length) throw new Error(`缺少分发文件 ${pattern}`);
    for (const file of files) copy(join(src, file), join(dest, file));
  }
}

function packageInfo(dir, destination) {
  const { name, version, type, main, exports, imports, license } = manifest(dir);
  writeFileSync(join(destination, 'package.json'), JSON.stringify({ name, version, type, main, exports, imports, license }));
}

// 只取构建图中的静态依赖，原样保留分块、动态入口及 import.meta.url 的磁盘语义。
function stageScripts(app, adapter) {
  const { metafile } = buildSync({
    absWorkingDir: packages, entryPoints: ['desktop/dist/main.mjs', 'engine-adapter/dist/bin.mjs'],
    bundle: true, platform: 'node', format: 'esm', outdir: 'dist', write: false, metafile: true,
    ignoreAnnotations: true, external: ['electron', '@anthropic-ai/claude-agent-sdk', '@napi-rs/keyring'],
  });
  const roots = new Map();
  for (const file of Object.keys(metafile.inputs)) {
    const src = resolve(packages, file);
    if (file.startsWith('desktop/dist/')) copy(src, join(app, 'packages', file));
    else if (file.startsWith('engine-adapter/dist/')) copy(src, join(adapter, file.slice('engine-adapter/'.length)));
    else {
      const match = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\/(.+)$/.exec(src);
      if (!match) throw new Error(`构建图中出现未归属的文件 ${file}`);
      const [, dir, name, relative] = match;
      if (roots.has(name) && roots.get(name) !== dir) throw new Error(`运行依赖 ${name} 包含多个版本。`);
      roots.set(name, dir);
      copy(src, join(app, 'node_modules', name, relative));
    }
  }
  for (const [name, dir] of roots) packageInfo(dir, join(app, 'node_modules', name));
}

// 覆盖已打入脚本的依赖和按需加载的原生扩展。仅汇总许可、版本和上游来源。
function notices(dirs) {
  const seen = new Set();
  const licenses = new Map();
  function collect(dir) {
    if (seen.has(dir)) return;
    seen.add(dir);
    const pkg = manifest(dir);
    if (dir.includes('/node_modules/')) {
      const id = `${pkg.name}@${pkg.version}`;
      const files = readdirSync(dir).filter(file => /^(licen[cs]e|copying|notice)([._-].*)?$/i.test(file)).sort();
      const source = pkg.homepage || pkg.repository?.url || `https://www.npmjs.com/package/${pkg.name}`;
      licenses.set(id, [id, source, pkg.license, ...files.map(file => readFileSync(join(dir, file), 'utf8'))].join('\n'));
    }
    for (const name of Object.keys(pkg.dependencies ?? {})) {
      if (!name.startsWith('@types/') && !['electron', 'node-addon-api'].includes(name)) collect(dependency(dir, name));
    }
  }
  for (const dir of dirs) collect(dir);
  return [...licenses.keys()].sort().map(id => licenses.get(id)).join('\n\n');
}

export function stageResources(resources) {
  const app = join(resources, 'app');
  const modules = join(app, 'node_modules');
  const source = join(packages, 'desktop/dist');
  const dist = join(app, 'packages/desktop/dist');
  include(source, dist, [
    'headless.mjs', 'preload.cjs', 'pick.cjs',
    'provider.html', 'provider-preload.cjs', 'xterm.css', 'encoder.html', 'encoder.cjs',
    'album/index.html', 'album/album.css', 'album/album.js', 'album/coast.webp', 'notices.json', 'LICENSES.chromium.html',
  ]);
  include(join(packages, 'workbench/dist'), join(app, 'packages/workbench/dist'), ['index.html', 'assets/*.{js,css,svg,woff2,webp,png}']);
  const adapter = join(modules, '@pica/engine-adapter');
  stageScripts(app, adapter);
  writeFileSync(join(adapter, 'package.json'), JSON.stringify({
    name: '@pica/engine-adapter', type: 'module', exports: { './bin': './dist/bin.mjs', './client': './dist/client.mjs' },
  }));
  writeFileSync(join(app, 'package.json'), JSON.stringify({
    name: 'pica', productName: desktop.productName, version: desktop.version, type: 'module', main: `packages/desktop/${desktop.main}`,
  }));
  copy(join(source, 'pica-voice'), join(resources, 'pica-voice'));
  chmodSync(join(resources, 'pica-voice'), 0o755);
  copy(join(import.meta.dirname, 'pica'), join(resources, 'bin/pica'));
  chmodSync(join(resources, 'bin/pica'), 0o755);

  const dirs = [join(packages, 'desktop'), join(packages, 'workbench')];
  function runtime(from, name, patterns, parent = modules) {
    const dir = dependency(from, name);
    const destination = join(parent, name);
    dirs.push(dir);
    include(dir, destination, patterns);
    packageInfo(dir, destination);
    return dir;
  }

  // 原生模块通过 createRequire 在运行时加载，只取当前架构。
  runtime(engine, 'node-pty', [
    'lib/{index,terminal,unixTerminal,utils,eventEmitter2}.js', 'prebuilds/darwin-arm64/pty.node', 'prebuilds/darwin-arm64/spawn-helper',
  ]);
  chmodSync(join(modules, 'node-pty/prebuilds/darwin-arm64/spawn-helper'), 0o755);
  const keyring = runtime(engine, '@napi-rs/keyring', ['index.js']);
  runtime(keyring, '@napi-rs/keyring-darwin-arm64', ['keyring.darwin-arm64.node']);
  const fff = runtime(engine, '@ff-labs/fff-node', ['dist/index.js']);
  runtime(fff, '@ff-labs/fff-bin-darwin-arm64', ['libfff_c.dylib']);
  const ffi = runtime(fff, 'ffi-rs', ['index.js']);
  runtime(ffi, '@yuuang/ffi-rs-darwin-arm64', ['ffi-rs.darwin-arm64.node']);

  // 只带驱动直接引用的 SDK，不复制用户的模型客户端和供应商可选命令。
  runtime(engine, '@anthropic-ai/claude-agent-sdk', ['sdk.mjs', 'LICENSE.md']);
  const cjs = ['dist/cjs/package.json', 'dist/cjs/**/*.js'];
  const cursor = runtime(engine, '@cursor/sdk', [...cjs, 'dist/cjs/*.LICENSE.txt', 'LICENSE.md']);
  // Cursor 在本地执行时才解析平台包，静态构建图和只加载 SDK 入口都发现不了缺件。
  const platform = '@cursor/sdk-darwin-arm64';
  runtime(cursor, platform, ['bin/rg', 'bin/cursorsandbox', 'vendor/tree-sitter*/{index.js,package.json,binding.node}',
    'vendor/tree-sitter-bash/node-types.json']);
  for (const name of ['rg', 'cursorsandbox']) chmodSync(join(modules, platform, 'bin', name), 0o755);
  for (const name of ['@bufbuild/protobuf', '@connectrpc/connect', '@connectrpc/connect-web']) runtime(cursor, name, cjs);
  const stats = runtime(cursor, '@statsig/js-client', ['src/**/*.js']);
  runtime(stats, '@statsig/client-core', ['src/**/*.js']);
  runtime(cursor, 'zod', ['index.cjs', 'v3/**/*.cjs'], join(modules, '@cursor/sdk/node_modules'));
  writeFileSync(join(resources, 'THIRD-PARTY.txt'), notices(dirs));
}
