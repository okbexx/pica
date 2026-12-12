import { isIP } from 'node:net';
import { homedir, userInfo } from 'node:os';

// 只在内存中处理本机信息。私有词按字面匹配，不把用户输入解释成正则。
const local = userInfo();
const normalize = (text) => text.normalize('NFKC').replace(/(?:\\+\/?|%2f|%5c)/gi, '/').toLowerCase();
const homes = [...new Set([local.homedir, homedir()].map(normalize))].filter((s) => s.length > 1);
const username = normalize(local.username);
export const hasLocalName = (path) => normalize(path).includes(username);
const privateTerms = (process.env.PICA_AUDIT_PRIVATE_TERMS ?? '')
  .split(/[,\r\n]/).map((term) => normalize(term.trim())).filter(Boolean);
export const privateCount = privateTerms.length;

const sensitiveName = /^(?:\.env(?:\..+)?|\.envrc|\.netrc|_netrc|\.npmrc\.local|\.git-credentials|\.DS_Store|Thumbs\.db|\.local|\.ssh|\.aws|\.gnupg|\.pica|\.t3|id_(?:rsa|dsa|ecdsa|ed25519)|(?:credentials|service[-_]?account.*)\.json|.+\.(?:p8|p12|pfx|pem|key|jks|keystore|keychain(?:-db)?|sqlite3?|db)(?:-(?:wal|shm|journal))?|.+\.(?:log|bak|dmp|har|pcap|heapsnapshot|mobileprovision|zip|tar|tgz|rar|7z|tar\.gz))$/i;
const sampleEnv = /^\.env(?:\..*)?\.(?:example|sample|template|dist)$/i;
const homePath = /(?:^|[^\w.-]|[a-z]:|file:\/*)\/(?:users|home|documents and settings)\/[\p{L}\d_.-]+(?![\w.-])/iu;
const ipv4 = /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\w|\.\d)/g;
const ipv6 = /(?<![\w:])(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:]|\.\w)/gi;
function subnet(text, match, bits) {
  const tail = text.slice(match.index + match[0].length);
  const prefix = /^(?:\/|["']\s*,\s*)(\d{1,3})\b/.exec(tail);
  return prefix && Number(prefix[1]) < bits && /(?:\.0|::)$/.test(match[0]);
}
function hasAddress(text, binary) {
  for (const match of text.matchAll(ipv4)) {
    const ip = match[0];
    if (isIP(ip) && !subnet(text, match, 32) &&
        !/^(?:127\.|0\.0\.0\.0$|255\.255\.255\.255$|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(ip)) return true;
  }
  if (text.includes(':')) for (const match of text.matchAll(ipv6)) {
    const ip = match[0];
    if (binary && ip.length < 8 && !(text[match.index - 1] === '[' && text[match.index + ip.length] === ']')) continue;
    if (isIP(ip) && !subnet(text, match, 128) && !/^(?:[0:]+1?$|2001:db8:)/i.test(ip)) return true;
  }
  return false;
}

// 识别凭据形状与实际赋值，避免把变量名、类型定义和环境变量引用当成秘密。
const credential = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:gh[pousr]_[\w]{30,}|github_pat_[\w]{40,}|glpat-[\w-]{16,}|sk-(?:[\w-]{20,})|[sr]k_live_\w{16,}|AIza[\w-]{30,}|xox[baprs]-[\w-]{16,}|npm_[a-zA-Z0-9]{30,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})\b/;
const authValue = /(?:\b(?:authorization["']?\s*[:=]\s*["']?\s*(?:basic|bearer)|bearer)\s+[\w.+/=-]{8,}|\b[\w+.-]+:\/\/(?!(?:user|u):(?:password|pass|p|token)@(?:host|h|example\.\w+)\b)[^\s/:@]+:[^\s@/]+@)/i;
const assignment = /(?<![\w$"'`])(["'`]?)([\w-]*?(?:password|passwd|pwd|api[-_]?key|secret(?:[-_]?key)?|access[-_]?key(?:[-_]?id)?|private[-_]?key|token|pairing[-_]?psk|_auth))\b\1\s*(?::\s*(?:string|str)\s*(?==))?([=:])\s*(?:(["'`])([^"'`]+)\4|([^\s,;="'`}&)]+))/gi;
const placeholder = /^(?:\$|%\w+%|<|\{\{|\*+$|\.+$|x{3,}$|\[redacted\]|(?:example|sample|dummy|placeholder|changeme|replace[-_]?me|redacted|your)(?:[-_ ].*)?$)/i;
function hasAssignment(line, code) {
  for (const match of line.matchAll(assignment)) {
    const [, keyQuote, key, operator, quote, quoted, bare] = match;
    if (code && operator === ':' && !/(?:^|[{,;])\s*$/.test(line.slice(0, match.index)) && keyQuote) continue;
    const value = (quoted ?? bare).trim();
    if (!value || placeholder.test(value) || /^(?:undefined|null|true|false|none|process\.env\b|import\.meta\.env\b|os\.getenv\b)/i.test(value)) continue;
    if (!quote && ((code && !/[?&]/.test(line[match.index - 1])) ||
        /^(?:string|number|boolean|unknown|any|object)\b|^[{[|>]/i.test(value) ||
        (/^\d+$/.test(value) && /\b\d+\s+(?:bytes|bits)\b/i.test(line)))) continue;
    if (code && /^(?:\\[ux][0-9a-f]+|\[[\w-]+\]\{\d+\})$/i.test(value)) continue;
    // 形如协议方法名、枚举值与钥匙串索引的字符串能与字段名对应。
    if (code && /^[a-z][a-z._-]+$/i.test(value)) {
      const field = key.replace(/[-_]/g, '').toLowerCase();
      const label = value.replace(/[-_.]/g, '').toLowerCase();
      const member = value.split('.').at(-1).replace(/[-_]/g, '').toLowerCase();
      if (field === label || (member.length > 5 && field.endsWith(member)) ||
          (/[a-z][A-Z]/.test(key) && label.endsWith(field) && value.includes('-'))) continue;
    }
    return true;
  }
  return false;
}

// 根据载体挑选界面规则。所有载体始终检查隐私，包括测试、文档与上游代码。
export function context(name) {
  const code = /\.(?:[cm]?[jt]sx?|swift|kt[s]?|java|go|rs|py|dart|vue|svelte|css|html?|xml|mdx)$/i.test(name);
  const design = /(?:^|\/)docs\/design\/concepts-v3\//.test(name);
  const ui = /\.(?:[jt]sx|vue|svelte|html?|mdx|swift|kt|dart|strings|arb)$/i.test(name) ||
    /(?:^|[/.\-_])(?:ui|web|desktop|mobile|frontend|renderer|components?|views?|screens?|locales?|translations?|messages?|strings?|i18n|l10n|copy|zh[-_]cn|en[-_]us)(?:[/.\-_]|$)/i.test(name) || design;
  return { code, design, ui: ui && !/\.(?:md|markdown|rst)$/i.test(name), markup: /\.(?:[jt]sx|html?|vue|svelte|mdx|xml)$/i.test(name) };
}

// 与概念基线的渲染检查一致。固定分支只允许出现在基线的受控动作示例中。
const blocked = /同步飞书|飞书文档|导出(?:交互)?简报|中继|e2ee|durableobjects|t3内核|内置托管|attach本机|v0\.1\.15|确认合并/i;
const fixedAction = /(?:合并(?:到|至|入)?|推送(?:到|至)|merge(?:into|to)|pushto)(?:origin\/)?(?:main|master)\b|(?:同步|导出|分享到)(?:到|至)?(?:飞书|notion|linear|confluence|githubwiki|lark)|(?:sync|export|share)to(?:feishu|lark|notion|linear|confluence|githubwiki)/i;
const fixedBranch = /\b(?:baseRef|baseBranch|targetBranch|mergeTarget|defaultBranch)["']?\s*[:=]\s*['"`](?:main|master)['"`]/i;
const fixedService = /\b[\w-]*(?:relay|website|update|manifest|download|apk)[-_]?(?:url|origin|endpoint|host|address)["']?\s*[:=]\s*['"`]?https?:\/\/(?!localhost\b|127\.|\[::1\]|(?:[\w-]+\.)?example\.(?:com|org|net)\b|[<$])/i;

export function privacy(text, report, { code = false, identity = false, name = false, binary = false } = {}) {
  const normalized = normalize(text);
  if (name && normalized.split('/').some((part) => sensitiveName.test(part) && !sampleEnv.test(part))) report('敏感产物');
  if (homePath.test(normalized) || homes.some((home) => normalized.includes(home))) report('用户目录');
  if (privateTerms.some((term) => normalized.includes(term))) report('私有词');
  if (hasAddress(normalized, binary)) report('网络地址');
  if (/\b[\w.-]+\.(?:lan|home\.arpa)(?![\w.-])|:\/\/[\w.-]+\.(?:local|internal)\b/i.test(normalized)) report('内部域名');
  if (credential.test(text) || authValue.test(text) || hasAssignment(text, code)) report('疑似凭据');
  if (fixedService.test(text)) report('固定服务地址');
  if (identity && (normalized.includes(`<${username}@`) || normalized.includes(` ${username} <`) ||
      /<[^<>\s@]+@(?!(?:[\w.-]+\.)?(?:example\.(?:org|net|com)|invalid|localhost|users\.noreply\.github\.com)>)[^<>\s]+>/.test(normalized))) report('提交身份');
}

export function interfaceText(text, report, { code, design, ui, markup, ocr }) {
  if (code && /^\s*(?:\/\/|\*|\/\*|<!--)/.test(text)) return;
  if (code && fixedBranch.test(text)) report('固定交付分支');
  if (!ocr && !markup && !ui && !(code && /(?:\b(?:label|title|placeholder|tooltip|text|textContent|innerText|message|description|buttonText|aria-label)\b\s*[:=]|\b(?:toast|alert|confirm|setTitle|showMessageBox)\s*\(|<[a-z][^>]*>)/i.test(text))) return;
  if (!ocr && code && !markup && !/["'`<>]/.test(text)) return;
  const compact = text.normalize('NFKC').replace(/[\s'"`+\u200b]/g, '');
  const visible = compact.replace(/<\/?[a-z][^>]*>/gi, '');
  if (blocked.test(compact) || blocked.test(visible)) report('界面禁词');
  if (!design && (fixedAction.test(compact) || fixedAction.test(visible))) report('固定交付动作');
}
