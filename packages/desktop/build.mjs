import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { relayAddress } from '../companion-protocol/src/relay.ts';

if (process.versions.node.split('.')[0] !== '24') throw new Error('请使用 Node 24 构建 Pica。');
const relay = process.env.PICA_RELAY_URL;
const define = { PICA_BUILD_RELAY_URL: JSON.stringify(relay ? relayAddress(relay) : '') };
const dist = join(import.meta.dirname, 'dist');
await mkdir(dist, { recursive: true });
const root = join(import.meta.dirname, '../..');
const assetRoot = join(root, 'docs/design/concepts-v3/assets');
await import('electron'); // 首次加载会安装含 Chromium 许可文件的运行时。
const electronRoot = process.env.ELECTRON_OVERRIDE_DIST_PATH || join(dirname(fileURLToPath(import.meta.resolve('electron'))), 'dist');
const terminalRoot = dirname(fileURLToPath(import.meta.resolve('@xterm/xterm/package.json')));
const manifest = JSON.parse(await readFile(join(root, 'vendor/t3-engine/manifest.json'), 'utf8'));
const licenses = await Promise.all([
  ['Pica', join(root, 'LICENSE')],
  ['T3 Code', join(root, 'vendor/t3-engine/LICENSE')],
  ['Electron', join(electronRoot, 'LICENSE')],
  ['xterm.js', join(terminalRoot, 'LICENSE')],
  ['Lucide / Feather', join(assetRoot, 'lucide-LICENSE.txt')],
  ['许可与来源', join(root, 'NOTICE.md')],
].map(async ([name, path]) => ({ name, text: await readFile(path, 'utf8') })));
await writeFile(join(dist, 'notices.json'), JSON.stringify({ engineCommit: manifest.commit, licenses }));
await copyFile(join(electronRoot, 'LICENSES.chromium.html'), join(dist, 'LICENSES.chromium.html'));
await cp(join(import.meta.dirname, 'album'), join(dist, 'album'), { recursive: true });
await copyFile(join(assetRoot, 'coast.webp'), join(dist, 'album/coast.webp'));
if (process.platform === 'darwin') {
  const swift = join(import.meta.dirname, 'native');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  execFileSync('xcrun', ['swiftc', '-target', `${arch}-apple-macos13`, '-O', join(swift, 'Voice.swift'), '-o', join(dist, 'pica-voice'),
    '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', join(swift, 'Info.plist')], { stdio: 'inherit' });
}
const oldChunks = (await readdir(dist)).filter(file => /^chunk-[A-Z0-9]+\.mjs$/.test(file));
const base = { bundle: true, absWorkingDir: import.meta.dirname, logLevel: 'warning' };
const browser = { ...base, format: 'cjs', platform: 'browser', target: 'chrome140', external: ['electron'] };
// 仅在提交选取时进入页面 JS 世界，原语和预载不共享上下文。
const primitives = await build({ ...base, platform: 'browser', target: 'chrome140', globalName: 'grab',
  stdin: { contents: 'export {getElementContext} from "react-grab/primitives"',
    resolveDir: dirname(fileURLToPath(import.meta.resolve('@t3tools/desktop/preview/PickPreload'))) },
  write: false, minify: true,
});
const [, , main] = await Promise.all([
  build({ ...browser, entryPoints: ['src/pick.ts'], outfile: 'dist/pick.cjs',
    define: { PICA_GRAB_SOURCE: JSON.stringify(primitives.outputFiles[0].text) } }),
  build({ ...browser, entryPoints: ['src/preload.ts'], outfile: 'dist/preload.cjs' }),
  build({ ...base, entryPoints: ['src/main.ts', 'src/runtime.ts'], splitting: true, metafile: true, outdir: 'dist', outExtension: { '.js': '.mjs' }, platform: 'node', format: 'esm',
    define,
    target: 'node24', external: ['@pica/engine-adapter/client', '@pica/engine-adapter/bin', 'electron', 'effect'],
    banner: { js: 'import { createRequire as makeRequire } from "node:module"; const require = makeRequire(import.meta.url);' },
  }),
]);
await build({ ...base, entryPoints: ['src/headless.ts'], outfile: 'dist/headless.mjs',
  platform: 'node', format: 'esm', target: 'node24', external: ['@pica/engine-adapter/bin'], define });
await build({ ...browser, entryPoints: ['src/encoder.ts'], outfile: 'dist/encoder.cjs' });
await build({ ...browser, entryPoints: ['src/provider-preload.ts'], outfile: 'dist/provider-preload.cjs' });
await copyFile(join(import.meta.dirname, 'src/provider.html'), join(dist, 'provider.html'));
await copyFile(join(terminalRoot, 'css/xterm.css'), join(dist, 'xterm.css'));
await writeFile(join(dist, 'encoder.html'), `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src blob:">`);
for (const file of oldChunks) {
  if (!main.metafile.outputs[`dist/${file}`]) await rm(join(dist, file), { force: true });
}
