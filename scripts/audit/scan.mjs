import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isUtf8 } from 'node:buffer';
import { history, worktree } from './git.mjs';
import { context, hasLocalName, interfaceText, privacy, privateCount } from './rules.mjs';

const counts = { 文本: 0, 二进制: 0, 媒体待人工终审: 0, 私有词数: privateCount, 命中: 0 };
const totals = new Map();
const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const media = /\.(?:png|jpe?g|bmp|gif|webp|svg|tiff?|avif|heic|mp4|mov|m4v|webm|mkv|avi|pdf)$/i;
function report(location, kind) {
  counts.命中++;
  totals.set(kind, (totals.get(kind) ?? 0) + 1);
  console.log(`${location}  ${kind}`);
}

function inspect(text, location, options) {
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    const hit = (kind) => report(`${location}:${i + 1}`, kind);
    privacy(line, hit, options);
    if (!options.identity && !options.binary) interfaceText(line, hit, options);
  }
}

// 仅显示相对位置。文件名本身命中时只给摘要，避免通过日志再次公开敏感内容。
function position(path, scope) {
  const issues = [];
  privacy(path, (kind) => issues.push(kind), { name: true });
  const safe = path && !issues.length && !hasLocalName(path) && !/[\p{C}\\]/u.test(path);
  const location = `${scope}/${safe ? path : `#${digest(path)}`}`;
  for (const kind of issues) report(location, `路径·${kind}`);
  return location;
}

function readText(data) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(data);
  if (!data.includes(0) && isUtf8(data)) return data.toString('utf8');
}

const audit = {
  problem(path, scope, kind) { report(position(path, scope), kind); },
  metadata(text, scope) { inspect(text, `${scope}${scope === '引用' ? `#${digest(text)}` : ''}`, { identity: true }); },
  file(path, data, scope) {
    const location = position(path, scope);
    if (media.test(path)) counts.媒体待人工终审++;
    const text = readText(data);
    if (text === undefined) {
      counts.二进制++;
      // 扫到元数据中的明文。压缩像素、音视频帧等内容仍需人工复核。
      inspect(data.toString('utf8').replace(/[\x00-\x09\x0b-\x1f\ufffd]+/g, ' '), location, { binary: true });
    } else {
      counts.文本++;
      if (text.startsWith('version https://git-lfs.github.com/spec/')) report(location, '未覆盖的外部大文件');
      inspect(text, location, context(path));
    }
  },
};

function ocr(files) {
  if (!files.length) throw new Error();
  for (const [i, file] of files.entries()) {
    const location = `识别文字#${i + 1}`;
    const text = readText(readFileSync(file === '-' ? 0 : file));
    if (!text?.trim()) throw new Error();
    counts.文本++;
    inspect(text, location, { ocr: true });
  }
  return { 识别文字: files.length };
}

const [mode, ...args] = process.argv.slice(2);
const scope = !mode ? '工作树与待提交内容' : mode === '--ocr' ? '截图识别文字' :
  mode === '--history' ? (args.length ? '指定引用的完整历史' : '所有引用的完整历史') : '参数错误';
console.log(`范围=${scope}`);
try {
  let result;
  if (!mode) result = worktree(audit);
  else if (mode === '--history' && (args.length === 0 || (args.length === 1 && args[0]))) result = history(audit, args[0]);
  else if (mode === '--ocr') result = ocr(args);
  else throw new Error();
  console.log(Object.entries({ ...result, ...counts }).map(([key, n]) => `${key}=${n}`).join(' '));
  if (counts.命中) {
    console.log([...totals].map(([key, n]) => `${key}=${n}`).join(' '));
    process.exitCode = 1;
  }
} catch {
  // 子进程错误可能包含私有目录、引用、参数或文件内容，禁止输出原始异常。
  console.error('检查未完成=1（参数、输入或 Git 对象不可用）');
  process.exitCode = 2;
}
