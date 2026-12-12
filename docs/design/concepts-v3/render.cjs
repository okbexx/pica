// 本地渲染与版面检查。默认导出全套，参数为总览中的场景标识。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const url = pathToFileURL(path.join(__dirname, 'index.html')).href;
// 拆分旧界面词组，保证离线包也可直接进行全文扫描。
const blocked = [
  ['同步', '飞', '书'],
  ['飞', '书', '文档'],
  ['导出', '简报'],
  ['导出', '交互简报'],
  ['中', '继'],
  ['E2', 'EE'],
  ['Durable', 'Objects'],
  ['T3', '内核'],
  ['内置', '托管'],
  ['Attach', '本机'],
  ['v0.1', '.15'],
  ['确认', '合并'],
  ['/Use', 'rs/'],
].map((parts) => parts.join(''));
const requirements = {
  ade: ['待处理 · 2', '选片页布局与交互', '实时预览', 'feat/pick-grid', '42%', '海风来信'],
  review: [
    'Pica Flow',
    '独立复审',
    'ds-free',
    '4/4 通过',
    '创建 PR',
    '合并到 main',
    '仅保留分支',
    '打回重改',
    'Seen 2/2 规则建议',
    '确认写入',
    '忽略',
    '提交按钮收紧一点',
    'Hold to Rewind',
  ],
  guard: [
    '需确认执行',
    '仅本次允许',
    '拒绝',
    'SelectionSubmit.ts',
    '发送到对话',
    '终端 (PTY)',
    '14 passed · 1.2s',
  ],
  canvas: [
    '创建相册',
    '分享链接',
    '客户选片',
    '摄影师收件箱',
    '把登录拦截直接改成免注册提交',
    '分享 / 导出',
  ],
  xray: ['主路径断点', '高频返工热点', '孤岛页面', '外部改动待复验 · Stale', '拉起修复', '分享 / 导出'],
  backend: [
    'POST /v1/events',
    'apikit replay',
    'feat/idempotency-v2',
    '12/12 PASS',
    'P95 18ms',
    '零重复投递',
    '把重试上限改成可配置项',
  ],
  book: [
    '新增章节',
    'AI 执行上下文',
    'AGENTS.md · 3 份',
    '确认',
    '修订',
    '实时引用自活体画布',
    '复制 Markdown',
    '导出单文件 HTML',
    '已挂载扩展 · MCP',
  ],
  settings: [
    '系统设置',
    '流程预设与规则',
    'Pica Flow（喜鹊流）',
    '新建预设',
    '添加角色',
    '项目规则与错题账本',
    '8 条生效 · 2 条待确认',
  ],
  engine: [
    '本地引擎运行中 · Node 24 单进程',
    '127.0.0.1:4120',
    '~/.pica',
    '6FA2 83C4 B017',
    '48s',
    'pica.sqlite',
    '142 MB',
  ],
  phone: ['在线', '长按画面看改前', '打回', '创建 PR', '海风来信'],
  projects: [
    '电脑休眠',
    '待验收',
    '休眠前运行中 3/5',
    '已完成',
    '1 条指令已提交 · 电脑唤醒后自动送达执行',
    '已送达',
    '已执行',
  ],
};
async function inspect({ key, blocked, required }) {
  await document.fonts.ready;
  await Promise.all(Array.from(document.images, (img) => img.decode()));
  const stage = document.querySelector('#stage');
  const issues = [];
  if (!stage) return ['未载入场景'];
  const normalize = (text) => text.replace(/\s+/g, '');
  const text = normalize(
    [
      stage.innerText,
      ...Array.from(stage.querySelectorAll('input,textarea'), (i) => i.value + ' ' + i.placeholder),
    ].join('\n'),
  );
  for (const term of blocked) if (text.includes(term)) issues.push('旧文案命中');
  for (const term of required) if (!text.includes(normalize(term))) issues.push('缺少 ' + term);
  for (const el of stage.querySelectorAll('.icon'))
    if (!el.firstElementChild) issues.push('缺少图标 ' + el.classList[1]);
  if (stage.querySelector('.timeline')) issues.push('额外时间轴');
  if (
    ['settings', 'engine'].includes(key) &&
    (stage.querySelectorAll('.domains section').length !== 4 ||
      stage.querySelectorAll('.domains button').length !== 10)
  )
    issues.push('设置分组不完整');
  const identify = (el) => el.className || el.tagName;
  const outside = (r, s, d = 1) =>
    r.left < s.left - d || r.top < s.top - d || r.right > s.right + d || r.bottom > s.bottom + d;
  const viewport = stage.getBoundingClientRect();
  const ranges = [];
  const clips = [stage];
  for (const el of stage.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement) || !el.checkVisibility() || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (outside(r, viewport, 0.51)) issues.push([identify(el), '画面越界']);
    const style = getComputedStyle(el);
    if (style.overflow !== 'visible') clips.push(el);
    // 图像以胶片方式裁切。选区、批注的控制点按设计越过自身边线，但仍需位于视口内。
    if (
      !el.matches(
        '.photo,.target-box,.heat,.annotate,.annotate>span,.delivery,.exports,.product-head,.artboard,.frame-label,.editor',
      )
    ) {
      if (el.clientWidth && el.scrollWidth > el.clientWidth + 2)
        issues.push([identify(el), '超宽', el.scrollWidth - el.clientWidth]);
      if (el.clientHeight && el.scrollHeight > el.clientHeight + 2 && style.overflowY !== 'visible')
        issues.push([identify(el), '裁高', el.scrollHeight - el.clientHeight]);
    }
    for (const child of el.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE || !child.data.trim()) continue;
      const range = new Range();
      range.selectNodeContents(child);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        const label = child.data.trim().slice(0, 24);
        let owner = el;
        while (owner && owner !== stage) {
          if (clips.includes(owner) && outside(rect, owner.getBoundingClientRect(), 2))
            issues.push([label, '文本被裁切', identify(owner)]);
          owner = owner.parentElement;
        }
        for (const { r, word } of ranges) {
          if (
            Math.min(rect.right, r.right) - Math.max(rect.left, r.left) > 2 &&
            Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top) > 3
          )
            issues.push([label, word, '文字叠印']);
        }
        ranges.push({ r: rect, word: label, el });
      }
    }
  }
  for (const pop of stage.querySelectorAll('.popup:not([hidden]),.annotate span,.quick,.line-comment')) {
    const box = pop.getBoundingClientRect();
    for (const { r, word, el } of ranges)
      if (
        !pop.contains(el) &&
        Math.min(box.right, r.right) > Math.max(box.left, r.left) + 1 &&
        Math.min(box.bottom, r.bottom) > Math.max(box.top, r.top) + 1
      )
        issues.push([identify(pop), '遮住文本', word]);
  }
  if (ranges.length < 15) issues.push('场景内容过少');
  if (
    document.documentElement.scrollWidth !== innerWidth ||
    document.documentElement.scrollHeight !== innerHeight
  )
    issues.push('视口滚动');
  return issues;
}
// 直接解码截图，检查整图暗像素覆盖与三个纵向区域，防止空白截图被误判通过。
async function measure(base64) {
  const img = new Image();
  img.src = 'data:image/png;base64,' + base64;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = img.width / 2;
  cv.height = img.height / 2;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const counts = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4)
    if (data[i] + data[i + 1] + data[i + 2] < 530)
      counts[Math.floor((3 * ((i / 4) % cv.width)) / cv.width)]++;
  return counts;
}
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const base = await browser.newPage({ offline: true });
    await base.goto(url + '#ade');
    const list = await base.evaluate(() => screens);
    await base.close();
    const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(list);
    for (const key of ids) {
      const viewport = ['phone', 'projects'].includes(key)
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 };
      const page = await browser.newPage({
        offline: true,
        deviceScaleFactor: 2,
        viewport,
        locale: 'zh-CN',
      });
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('requestfailed', (req) => errors.push(req.url().split('/').pop()));
      await page.goto(url + '#' + key);
      const issues = await page.evaluate(inspect, { key, blocked, required: requirements[key] });
      const png = await page.screenshot({ type: 'png', scale: 'device', animations: 'disabled' });
      const w = png.readUInt32BE(16),
        h = png.readUInt32BE(20);
      if (w !== viewport.width * 2 || h !== viewport.height * 2) errors.push('像素尺寸不匹配');
      const counts = await page.evaluate(measure, png.toString('base64'));
      if (Math.min(...counts) < 150) errors.push('画面存在空白分区');
      console.log(key, w, h, counts, issues, errors);
      if (errors.length || issues.length) process.exitCode = 1;
      if (!errors.length && !issues.length)
        fs.writeFileSync(path.join(__dirname, list[key][0] + '.png'), png);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
