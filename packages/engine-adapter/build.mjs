import { build } from 'esbuild';
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import pkg from './package.json' with { type: 'json' };

if (process.versions.node.split('.')[0] !== '24') throw new Error('请使用 Node 24 构建 Pica。');
const dist = join(import.meta.dirname, 'dist');
await mkdir(dist, { recursive: true });
const previous = (await readdir(dist)).filter(name => name.endsWith('.mjs'));
const stage = await mkdtemp(join(dist, '.build-'));
try {
  await build({
    absWorkingDir: import.meta.dirname,
    entryPoints: ['src/bin.ts', 'src/client.ts'],
    outdir: stage, outExtension: { '.js': '.mjs' },
    platform: 'node', format: 'esm', target: 'node22.19', bundle: true, splitting: true,
    // 原生扩展与按磁盘位置加载资源的 SDK 交给 Node 解析。
    external: Object.entries(pkg.dependencies).filter(([, v]) => !v.startsWith('workspace:')).map(([name]) => name),
    banner: { js: 'import { createRequire as picaCreateRequire } from "node:module"; const require = picaCreateRequire(import.meta.url);' },
  });
  // 先放置全部分块，再原子替换入口。并行验收和失败的构建都不能留下空发行目录。
  const outputs = await readdir(stage);
  const entries = ['client.mjs', 'bin.mjs'];
  for (const name of [...outputs.filter(name => !entries.includes(name)), ...entries]) {
    await rename(join(stage, name), join(dist, name));
  }
  for (const name of previous) {
    if (!outputs.includes(name)) await rm(join(dist, name), { force: true });
  }
} finally {
  await rm(stage, { recursive: true, force: true });
}
