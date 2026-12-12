import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { WebContents } from 'electron';
import type { Capture, SandboxReview, SandboxVerdict } from './contract.ts';

const types = new Map([
  ['index.html', 'text/html'], ['album.css', 'text/css'], ['album.js', 'text/javascript'],
  ['action.js', 'text/javascript'], ['coast.webp', 'image/webp'],
]);
const file = 'action.js';
const execute = promisify(execFile);
export async function createAlbum(locale: 'zh-CN' | 'en') {
  const directory = await mkdtemp(join(tmpdir(), 'pica-album-'));
  const id = randomUUID();
  const prefix = `/${id}/`;
  const label = locale === 'en' ? 'Done' : '完成';
  const suggestion = locale === 'en' ? 'Submit selection' : '提交选片';
  const server = createServer(async (req, res) => {
    const name = req.url?.startsWith(prefix) ? req.url.slice(prefix.length) || 'index.html' : '';
    const type = types.get(name);
    if (req.method !== 'GET' || req.headers.host !== authority || !type) return res.writeHead(404).end();
    try {
      const data = await readFile(join(directory, name));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" });
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  let authority = '';
  const git = async (...args: string[]) => (await execute('git', args, {
    cwd: directory, env: { PATH: process.env.PATH, HOME: directory, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' },
  })).stdout;
  const update = (value: string) => writeFile(join(directory, file),
    `export const locale = ${JSON.stringify(locale)};\nexport const label = ${JSON.stringify(value)};\n`);
  async function close() {
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    }
    await rm(directory, { recursive: true, force: true });
  }
  try {
    for (const name of types.keys()) {
      if (name === file) await update(label);
      else await writeFile(join(directory, name), await readFile(join(import.meta.dirname, 'album', name)));
    }
    await git('init', '--quiet');
    await git('add', '--', ...types.keys());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('无法启动相册。');
    authority = `127.0.0.1:${address.port}`;
  } catch {
    await close();
    throw new Error('无法启动临时相册，请检查 Git 和临时目录。');
  }
  const url = `http://${authority}${prefix}`;
  let pending: { revision: string; label: string } | undefined;
  let accepted = false;
  let busy = false;
  async function refreshLabel(wc: WebContents) {
    // 用新片段绕过当前文档的模块缓存，只重读按钮文件，保留已绘制的照片和选片状态。
    await wc.executeJavaScript(`import('./action.js#${randomUUID()}').then(({ label }) => {
      document.querySelector('#submit').textContent = label;
    })`);
  }
  async function apply(wc: WebContents, capture: () => Promise<Capture>, next = suggestion): Promise<SandboxReview> {
    if (busy || pending || accepted) throw new Error('请先完成本次验收。');
    if (typeof next !== 'string' || !next.trim() || next.trim() === label || next.length > 32 || /[\p{Cc}]/u.test(next)) {
      throw new Error('请填写不同的按钮文字，最多 32 个字符。');
    }
    busy = true;
    try {
      const frame = async () => {
        // 遮挡窗口会暂停动画帧。由宿主直接请求合成画面，并核对截图前后的页面条件。
        const { dataUrl, url, theme, width, height, pixelRatio, scrollX, scrollY } = await capture();
        const selection = await wc.executeJavaScript(`['selection','receipt'].map(key => sessionStorage.getItem(key))`);
        return { dataUrl, state: JSON.stringify({ url, theme, width, height, pixelRatio, scrollX, scrollY, selection }) };
      };
      const loaded = await wc.executeJavaScript(`
        document.querySelector('#submit').scrollIntoView({block:'nearest'});
        Array.from(document.images).every(image => image.complete && image.naturalWidth > 0)`);
      if (!loaded) throw new Error('相册图片未加载完成。');
      const before = await frame();
      await update(next.trim());
      const diff = await git('diff', '--no-color', '--', file);
      await refreshLabel(wc);
      const after = await frame();
      pending = { revision: randomUUID(), label: next.trim() };
      return { ...pending, file, diff, rewind: before.state === after.state ? { before: before.dataUrl, after: after.dataUrl } : null };
    } catch (error) {
      await update(label);
      if (!wc.isDestroyed()) await refreshLabel(wc);
      throw error;
    } finally { busy = false; }
  }
  async function decide(wc: WebContents, revision: string, verdict: SandboxVerdict) {
    if (busy || !pending || pending.revision !== revision || !['accept', 'reject'].includes(verdict)) throw new Error('此项改动已更新或已裁决。');
    busy = true;
    try {
      if (verdict === 'reject') {
        await git('restore', '--worktree', '--', file);
        await refreshLabel(wc);
      } else {
        await git('add', '--', file);
        accepted = true;
      }
      const result = { verdict, label: accepted ? pending.label : label, decidedAt: new Date().toISOString() };
      await appendFile(join(directory, 'decisions.jsonl'), JSON.stringify({ revision, ...result }) + '\n');
      pending = undefined;
      return result;
    } finally { busy = false; }
  }
  return { id, label, suggestion, url, apply, decide, close };
}
