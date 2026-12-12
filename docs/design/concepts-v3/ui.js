// 本地原型共享的图形、控件与项目栏。
Object.assign(paths, {
  Pointer: '<path d="M4 3 21 12 13.5 13.5 11 21 4 3Z"/>',
  Crosshair: '<circle cx="12" cy="12" r="7.4"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>',
  CloseFrame: '<path d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5"/><path d="M8 12h8M12 8v8"/>',
  Canvas:
    '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  Flow: '<rect x="2" y="3" width="8" height="7" rx="1.5"/><rect x="14" y="14" width="8" height="7" rx="1.5"/><path d="M6 10v5a2.5 2.5 0 0 0 2.5 2.5H14M18 14V9a2.5 2.5 0 0 0-2.5-2.5H10"/>',
  Document: '<path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3"/>',
  BoxSelect:
    '<path d="M8 3H4a1 1 0 0 0-1 1v4m0 8v4a1 1 0 0 0 1 1h4m8-18h4a1 1 0 0 1 1 1v4m-18 3v2m8-10h2m8 8v2m-10 8h2"/><path d="m12 12 10 4-4 2-2 4z"/>',
  Inbox: '<path d="m3 14 3-10h12l3 10v6H3zM3 14h5l2 3h4l2-3h5"/>',
  Sliders:
    '<path d="M4 7h4m4 0h8M4 17h8m4 0h4"/><circle cx="10" cy="7" r="2.4"/><circle cx="14" cy="17" r="2.4"/>',
  MonitorPlay: '<rect x="2.5" y="4" width="19" height="14" rx="2"/><path d="M9 21h6M10 8l5 3-5 3z"/>',
  CursorText: '<path d="M8 3h2q2 0 2 2v14q0 2-2 2H8m8-18h-2q-2 0-2 2m0 14q0 2 2 2h2M9 12h6"/>',
  Split: '<path d="M5 3v18M19 3v18M2 12h6m8 0h6M12 3v3m0 4v4m0 4v3"/>',
  Send: '<path d="m3 10 18-7-7 18-3-8zM11 13 21 3"/>',
  Gauge: '<circle cx="12" cy="12" r="9"/><path d="M12 3v3m9 6h-3M3 12h3m6 1 4-5"/>',
  FileCode: '<path d="M14 2H5v20h14V7zM14 2v5h5m-9 4-3 3 3 3m4 0 3-3-3-3"/>',
});
const screens = {
  ade: ['01-ade-workspace', '日常工作台'],
  review: ['02-ade-inline-flow', '对话内验收'],
  guard: ['03-ade-diff-terminal-guard', '代码审阅与执行审批'],
  canvas: ['04-product-live-canvas', '活体画布 · 实景'],
  xray: ['05-product-canvas-xray', '活体画布 · 透视'],
  backend: ['06-product-canvas-backend', '活体画布 · 接口与命令行'],
  book: ['07-product-living-dossier', '活体产品书'],
  settings: ['08-settings-providers-workflow', '流程预设与规则'],
  engine: ['09-settings-engine-remote', '引擎、远程与存储'],
  phone: ['10a-mobile-review', '掌上验收'],
  projects: ['10b-mobile-projects', '项目与离线派活'],
};
Object.assign(paths, {
  At: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  Keyboard:
    '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.5M10 9h.5M14 9h.5M18 9h.5M6 12h.5M10 12h.5M14 12h.5M18 12h.5M8 15h8"/>',
  Grip: '<path d="M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1" stroke-width="3.2"/>',
  Node: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M6.5 10v7H14"/>',
});
const icon = (name, size = 16, weight = 1.65) =>
  `<svg class="icon ${name}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${weight}" stroke-linejoin="round" stroke-linecap="round">${paths[name]}</svg>`;
const brand = (size = 26) => `<img src="assets/pica.svg" alt="" width="${size}" height="${size}">`;
const wordmark = () => `<a class="wordmark" href="#" title="设计总览">${brand(29)}Pica</a>`;
const control = (name, title, action, size = 17) =>
  `<button class="tool" title="${title}" aria-label="${title}" data-act="${action}">${icon(name, size)}</button>`;
const more = (size = 13) => icon('ChevronDown', size, 1.9);
const handles = () => '<i></i><i></i><i></i><i></i>';
const pageNames = ['创建相册', '分享链接', '客户选片', '摄影师收件箱'];
const serviceNames = ['CLI 入口', '签名与幂等中间件', 'Webhook 投递器', '存储与重试'];
const pending = [
  ['review', '访客免注册提交'],
  ['lumen', 'lumen-web · 发布预览'],
];
function statusDot(state) {
  const title = { review: '待验收', run: '运行中', ask: '等你审批', done: '已完成' }[state];
  return `<i class="signal ${state}" title="${title}" aria-label="${title}"></i>`;
}
function rail(view) {
  const backend = view.startsWith('backend');
  const product = backend || ['canvas', 'xray', 'timeline', 'book'].includes(view);
  const active = backend ? 'api-kit' : 'proof-app';
  const approval = view === 'guard';
  const threads = [
    ['访客免注册提交', approval ? 'ask' : 'review', 'review'],
    ['选片页布局与交互', 'run', 'ade'],
    ['[附发现] Safari 换行', '', 'safari'],
    ['相册链接有效期', '昨天', 'expiry'],
    ['收件箱列表样式', '周三', 'inbox'],
  ];
  const pages = (backend ? serviceNames : pageNames)
    .map(
      (name, n) =>
        `<button data-act="focus-${n}" class="sideitem page-button">${icon((backend ? ['SquareTerminal', 'ShieldCheck', 'Send', 'Database'] : ['ImagePlus', 'Link2', 'Grid2x2', 'Inbox'])[n], 15)}${name}</button>`,
    )
    .join('');
  const conversations = threads
    .map(
      ([title, state, key], n) =>
        `<button class="sideitem ${key === (approval ? 'review' : view) ? 'active' : ''} ${key === 'safari' ? 'aside-note' : ''}" data-act="thread-${key}">${icon(key === 'safari' ? 'CornerDownLeft' : 'MessageSquare', 14)}${title}<small>${n < 2 ? statusDot(state) : state}</small></button>`,
    )
    .join('');
  const group = `<div class="rail-group">
    <div class="switcher"><a class="${!product ? 'current' : ''}" href="#ade">线程</a><a href="${backend ? '#backend' : '#canvas'}" class="${product ? 'current' : ''}">产品</a><span class="grow"></span>${product ? '' : control('SquarePen', '新建线程', 'new-thread', 15)}</div>
    <div class="side-list">${product ? pages : conversations}</div></div>`;
  const projects = ['proof-app', 'lumen-web', 'api-kit']
    .map((name) => {
      const open = active === name;
      const key = { 'proof-app': 'canvas', 'api-kit': 'backend', 'lumen-web': 'lumen' }[name];
      return `<button class="project ${open ? 'open' : ''}" data-act="${open ? 'project' : key}">${icon('Folder', 17)}${name}<span class="grow"></span>${open ? more(14) : statusDot(name === 'lumen-web' ? 'ask' : name === 'api-kit' ? 'done' : 'review') + icon('ChevronRight', 14)}</button>${open ? group : ''}`;
    })
    .join('');
  return `<nav class="rail">
    <div class="brandline">${wordmark()}${control('PanelLeft', '收起侧栏', 'collapse', 17)}</div>
    ${pending.length && !product ? `<details class="pending"><summary>${icon('Inbox', 16)}待处理 · ${pending.length}<span class="grow"></span>${icon('ChevronRight', 14)}</summary>${pending.map(([key, title]) => `<button class="sideitem" data-act="${key}">${title}</button>`).join('')}</details>` : ''}
    <div class="project-head">项目${control('Plus', '打开项目', 'open-project', 16)}</div>
    ${projects}<div class="grow"></div>
    <button class="rail-end" data-act="search">${icon('Search', 16)}搜索<kbd>⌘ K</kbd></button>
    <a class="rail-end" href="#settings">${icon('Sliders', 17)}设置<kbd>⌘ ,</kbd></a>
  </nav>`;
}
function productHead(view) {
  const backend = view.startsWith('backend');
  const book = view.endsWith('book');
  const prefix = backend ? 'backend-' : '';
  const lenses = [
    [backend ? 'backend' : 'canvas', 'Eye', '实景'],
    [prefix + 'xray', 'Scan', '透视'],
    [prefix + 'timeline', 'History', '演进'],
  ];
  return `<header class="product-head">
    <div class="tabs"><a href="#${backend ? 'backend' : 'canvas'}" class="${book ? '' : 'current'}">${icon('Canvas', 17)}画布</a><a href="#${prefix}book" class="${book ? 'current' : ''}">${icon('BookOpen', 16)}文档</a></div>
    ${book ? '' : `<div class="lenses row">${lenses.map(([key, i, name]) => `<a class="${view === key ? 'chosen' : ''}" href="#${key}">${icon(i, 15, 1.8)}${name}</a>`).join('')}</div>`}
    <div class="row exports">${book ? '' : `<button class="zoom" data-act="zoom">85% ${more()}</button>`}
      <button class="stroke" data-act="export" aria-expanded="${book}">${icon('FileDown', 15)}分享 / 导出 ${more(12)}</button>
      <aside class="popup share-menu" ${book ? '' : 'hidden'}><small>内置导出</small>
      <button data-act="markdown">${icon('Copy', 15)}复制 Markdown</button><button data-act="html">${icon('FileCode', 15)}导出单文件 HTML</button>
      <hr><small>已挂载扩展 · MCP</small><a href="#settings" data-act="mcp">在设置中挂载 MCP 后自动出现</a></aside>
    </div>
  </header>`;
}
