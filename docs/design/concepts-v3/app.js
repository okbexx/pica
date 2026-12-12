const root = document.querySelector('#root');
const $ = (q, scope = root) => scope.querySelector(q);
const $$ = (q, scope = root) => [...scope.querySelectorAll(q)];
let view = '';
let mapPosition = { x: 0, y: 0, k: 1 };
let pendingEdit = '',
  focusNext = null,
  timer,
  motion,
  hold,
  suppressTap = false,
  queueCount = 1,
  pressed = false;
function overview() {
  const card = ([key, [id, title]]) =>
    `<article><a href="#${key}"><img src="${id}.png" alt="${title}"></a><div><a href="#${key}"><span>${id.split('-')[0]}</span>${title}</a><a href="${id}.png">2× PNG ${icon('ArrowUpRight', 14)}</a></div></article>`;
  const list = Object.entries(screens);
  root.innerHTML = `<main class="overview"><header>${wordmark()}<span>设计图集　 /　 03</span></header><div class="overview-title"><h1>开发工作台与移动伴侣</h1><p>点开画面体验原型　 ← → 切换　 Esc 返回</p></div><section class="desktop-cards">${list.slice(0, -2).map(card).join('')}</section><section class="mobile-cards">${list.slice(-2).map(card).join('')}</section></main>`;
}
function fit() {
  const stage = $('#stage');
  if (!stage) return;
  stage.style.setProperty(
    '--fit',
    Math.min(innerWidth / stage.offsetWidth, innerHeight / stage.offsetHeight),
  );
}
function loadView() {
  const previous = view;
  view = location.hash.slice(1);
  const secondary = {
    timeline: '活体画布 · 演进',
    'backend-xray': '服务透视',
    'backend-timeline': '服务演进',
    'backend-book': '接口产品书',
  };
  if (!Object.hasOwn(screens, view) && !Object.hasOwn(secondary, view)) {
    view = '';
    document.title = 'Pica · 设计总览';
    return overview();
  }
  if (!['canvas', 'xray', 'timeline'].includes(previous) || view.startsWith('backend'))
    mapPosition = { x: 0, y: 0, k: 1 };
  motion = null;
  pressed = false;
  clearTimeout(hold);
  document.title = `Pica · ${screens[view]?.[1] || secondary[view]}`;
  const phone = ['phone', 'projects'].includes(view),
    config = ['settings', 'engine'].includes(view);
  const screen = phone
    ? mobile(view)
    : config
      ? settings(view)
      : view === 'book'
        ? dossier()
        : view === 'backend-book'
          ? serviceBook()
          : view.startsWith('backend')
            ? services(view)
            : ['ade', 'review', 'guard'].includes(view)
              ? workbench(view)
              : canvas(view);
  root.innerHTML = `<div id="stage" class="${phone ? 'handset' : ''}">${phone || config ? '' : rail(view)}${screen}</div>`;
  fit();
  $('.drawing-tools .tool')?.classList.add('selected');
  if (view === 'timeline') timeTravel(5);
  if ($('.plane')) {
    $('.plane').dataset.tool = 0;
    if (focusNext !== null) {
      focusFrame(focusNext);
      focusNext = null;
    } else applyMap();
  }
  if (pendingEdit && $('.compose textarea')) {
    editRequest(pendingEdit);
    pendingEdit = '';
  }
  if (view === 'projects') queueLabel();
}
addEventListener('resize', fit);
addEventListener('hashchange', loadView);
loadView();

function go(key) {
  if (key === view) loadView();
  else location.hash = key;
}
function toast(text) {
  $('.toast')?.remove();
  clearTimeout(timer);
  const msg = document.createElement('div');
  msg.className = 'toast';
  msg.role = 'status';
  msg.textContent = text;
  $('#stage').append(msg);
  timer = setTimeout(() => msg.remove(), 2100);
}
function closeSheet() {
  $('.sheet-back')?.remove();
}
function sheet(title, html) {
  closeSheet();
  $('#stage').insertAdjacentHTML(
    'beforeend',
    `<div class="sheet-back"><section role="dialog" class="sheet"><header class="row">${title}${control('X', '关闭', 'dismiss', 16)}</header>${html}</section></div>`,
  );
}
const rows = (items) =>
  items
    .map(
      ([key, text]) =>
        `<button class="sheet-row" data-act="${key}">${text}${icon('ChevronRight', 14)}</button>`,
    )
    .join('');
function drawerSearch() {
  const list =
    view === 'projects'
      ? [
          ['mobile-0', 'proof-app'],
          ['mobile-1', 'lumen-web'],
          ['mobile-2', 'api-kit'],
        ]
      : [
          ['thread-ade', threadTitles[0]],
          ['thread-review', threadTitles[1]],
          ['thread-safari', '[附发现] Safari 换行'],
          ...pageNames.map((name, n) => ['focus-' + n, name]),
        ];
  sheet('搜索', `<input type="search" placeholder="输入名称" aria-label="搜索">${rows(list)}`);
  const search = $('.sheet input');
  search.focus();
  search.oninput = () =>
    $$('.sheet .sheet-row').forEach(
      (b) => (b.hidden = !b.textContent.toLowerCase().includes(search.value.toLowerCase())),
    );
}
function paintPicks() {
  $$('[data-count]').forEach((el) => (el.textContent = selection.size));
  $$('.heart').forEach((el) =>
    el.setAttribute('aria-pressed', selection.has(Number(el.parentElement.dataset.photo))),
  );
}
function proofAction(action, button) {
  switch (action) {
    case 'pick': {
      const n = Number(button.parentElement.dataset.photo);
      if (selection.has(n)) selection.delete(n);
      else selection.add(n);
      paintPicks();
      return;
    }
    case 'cover': {
      const cover = $('.cover .photo');
      cover.outerHTML = shot((Number(cover.dataset.photo) + 1) % 6);
      return;
    }
    case 'photos':
      return sheet(
        '已导入 6 张照片',
        `<div class="inbox-strip">${[0, 1, 2, 3, 4, 5].map((n) => shot(n)).join('')}</div>`,
      );
    case 'info':
      return sheet('海风来信', '<p>摄影师 林禾 · 共 6 张照片</p><p>分享后 7 天内可访问。</p>');
    case 'expiry': {
      const el = $('.counter[data-act=expiry] span:last-of-type');
      el.textContent = el.textContent === '7 天' ? '30 天' : '7 天';
      return;
    }
    case 'create': {
      const value = $('.step input').value.trim() || '海风来信';
      $$('.share-cover h3,.album-head h3,.inbox-entry .row b').forEach((el) => (el.textContent = value));
      focusFrame(1);
      return;
    }
    case 'copy':
      navigator.clipboard?.writeText('https://proof.example/s/sea').catch(() => {});
      focusFrame(2);
      return toast('已打开分享链接中的选片页');
    case 'sample-login':
    case 'submit': {
      if (!selection.size) return toast('先选一张照片');
      if (action === 'submit' && button.closest('.before'))
        return sheet(
          '登录后提交选片',
          '<p>登录后，这份片单将发送给摄影师。</p><button data-act="sample-login" class="ink">使用演示账号继续</button>',
        );
      received = sortedPicks();
      if ($('.inbox-strip')) {
        $('.received-count').textContent = received.length;
        $('.inbox-strip').innerHTML = received
          .slice(0, 3)
          .map((n) => shot(n))
          .join('');
        $('.file-ids').textContent = sortedPicks().map(filename).join('、');
        focusFrame(3);
      }
      return toast('已提交，摄影师收到 1 份片单');
    }
    case 'list':
      return sheet(
        '访客 01 · 海风来信',
        `<div class="inbox-strip" style="grid-template-columns:repeat(${received.length},1fr)">${received.map((n) => shot(n)).join('')}</div><p>片号　${$('.file-ids').textContent}</p>`,
      );
    case 'files':
      navigator.clipboard?.writeText($('.file-ids').textContent).catch(() => {});
      return toast('片号已复制');
  }
}
function applyMap() {
  const map = $('.map');
  if (!map) return;
  const { x, y, k } = mapPosition;
  map.style.transform = `translate(${x}px,${y}px) scale(${k})`;
  $('.plane').style.backgroundPosition = `${x}px ${y}px`;
  $('.plane').style.backgroundSize = `${k * 18}px ${k * 18}px`;
  $('.zoom').innerHTML = `${Math.round(k * 85)}% ${more()}`;
}
function zoomAt(k, px = 608, py = 420) {
  const old = mapPosition;
  k = Math.max(0.48, Math.min(2.6, k));
  mapPosition = { k, x: px - ((px - old.x) * k) / old.k, y: py - ((py - old.y) * k) / old.k };
  applyMap();
}
function fitMap() {
  mapPosition = { x: 0, y: 0, k: 1 };
  applyMap();
}
function focusFrame(n) {
  if (!$('.map')) {
    focusNext = n;
    go('canvas');
    return;
  }
  const [x, y, w, h] = (view.startsWith('backend') ? serviceFrames : frames)[n];
  const k = Math.min(1.84, 1000 / w, 610 / h);
  mapPosition = { x: $('.plane').offsetWidth / 2 - (x + w / 2) * k, y: 405 - (y + h / 2) * k, k };
  applyMap();
}
function timeTravel(n) {
  if (view === 'backend-timeline') {
    $('.at-date').textContent = serviceDates[n];
    $('.service-node').forEach((el, i) => (el.style.opacity = i <= n ? 1 : 0.12));
    return;
  }
  if (view !== 'timeline') {
    location.hash = 'timeline';
    addEventListener('hashchange', () => timeTravel(n), { once: true });
    return;
  }
  $('.track input').value = n;
  $('.at-date').textContent = dates[n];
  $('.change-note small').textContent = dates[n];
  $('.change-note p').textContent = milestones[n];
  $$('.artboard').forEach((el, i) => {
    el.style.opacity = i > n ? 0.1 : 1;
    el.inert = i > n;
  });
  $('.wires').style.opacity = n < 3 ? 0.23 : 1;
  $$('.wire-label').forEach((el, i) => (el.hidden = i >= n));
  $('.album').classList.toggle('before', n < 5);
  const [x, y, w, h] = frames[n > 3 ? 2 : n];
  Object.assign($('.change-note').style, {
    left: `${Math.min(891, n === 1 ? 301 : x)}px`,
    top: `${y + h + 20}px`,
  });
}
function tool(n) {
  if (n === 3) {
    fitMap();
    n = 0;
  }
  $('.plane').dataset.tool = n;
  $$('.drawing-tools button').forEach((el, i) => el.classList.toggle('selected', i === n));
  if (n === 2) $('.svc-note')?.remove();
  if (n === 2) $('.editor')?.setAttribute('hidden', '');
  if (n === 0) $('.editor')?.removeAttribute('hidden');
}
function position(ev, ref) {
  const r = ref.getBoundingClientRect();
  return [
    ((ev.clientX - r.left) * ref.offsetWidth) / r.width,
    ((ev.clientY - r.top) * ref.offsetHeight) / r.height,
  ];
}
function boxStyle(box, x, y, w, h) {
  Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
}
function rewind(on) {
  if (pressed === on) return;
  pressed = on;
  const el = $('.rewind-image,.sample-window');
  if (!el) return;
  el.classList.toggle('rewinding', on);
  if (on)
    el.insertAdjacentHTML(
      'beforeend',
      `<div class="login-shade"><div class="login-sheet">${icon('LockKeyhole', 20)}<b>登录后提交选片</b><p>请先登录或注册，再提交给摄影师。</p><span class="ink">登录 / 注册</span></div></div>`,
    );
  else $('.login-shade', el)?.remove();
  const hint = $('.rewind span,.hold-hint');
  if (hint)
    hint.innerHTML = on
      ? '松开回到改后'
      : view === 'phone'
        ? `${icon('Rewind', 14)}长按画面看改前`
        : '按住 Space 看改前';
}
root.addEventListener(
  'wheel',
  (e) => {
    const plane = e.target.closest('.plane');
    if (!plane) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || !e.deltaX)
      zoomAt(mapPosition.k * Math.exp(-e.deltaY * 0.0025), ...position(e, plane));
    else {
      mapPosition.x -= e.deltaX;
      mapPosition.y -= e.deltaY;
      applyMap();
    }
  },
  { passive: false },
);
root.addEventListener('pointerdown', (e) => {
  const rewindArea = e.target.closest('[data-rewind]');
  if (rewindArea) {
    suppressTap = false;
    if (rewindArea.matches('.rewind-image'))
      hold = setTimeout(() => {
        rewind(true);
        suppressTap = true;
      }, 250);
    else rewind(true);
    return;
  }
  const plane = e.target.closest('.plane'),
    paper = e.target.closest('.preview-paper.drawing');
  if (
    !paper &&
    (!plane || e.target.closest('button,input,a,.quick,.drawing-tools,.timeline,.diagnosis'))
  )
    return;
  const container = paper || plane;
  const [x, y] = position(e, container);
  if (paper || plane.dataset.tool === '2') {
    e.preventDefault();
    container.setPointerCapture(e.pointerId);
    container.insertAdjacentHTML('beforeend', `<div class="draw-box">${handles()}</div>`);
    motion = { container, x, y, draw: true, paper, box: $('.draw-box') };
  } else if (e.target === plane || plane.dataset.tool === '1') {
    container.setPointerCapture(e.pointerId);
    motion = { container, x, y, origin: { ...mapPosition } };
  }
});
root.addEventListener('pointermove', (e) => {
  if (!motion) return;
  const { x, y, container, origin, box } = motion;
  const [px, py] = position(e, container);
  if (box) {
    motion.rect = [Math.min(x, px), Math.min(y, py), Math.abs(px - x), Math.abs(py - y)];
    boxStyle(box, ...motion.rect);
  } else {
    mapPosition.x = origin.x + px - x;
    mapPosition.y = origin.y + py - y;
    applyMap();
  }
});
function endMotion() {
  clearTimeout(hold);
  rewind(false);
  if (motion?.draw) {
    const { paper, rect, box } = motion;
    if (rect && rect[2] > 6 && rect[3] > 6) {
      if (paper) {
        paper.classList.remove('drawing');
        $('.annotate')?.remove();
        $('.selection-text')?.remove();
        $('.compose').insertAdjacentHTML(
          'afterbegin',
          `<div class="selection-text">${icon('BoxSelect', 14)}已圈选预览区域${control('X', '取消圈选', 'remove-box', 13)}</div>`,
        );
        $('.compose textarea').focus();
      } else {
        if (!$('.editor')) $('.map').insertAdjacentHTML('beforeend', onCanvasEditor());
        tool(0);
        const { x, y, k } = mapPosition;
        boxStyle($('.target-box'), (rect[0] - x) / k, (rect[1] - y) / k, rect[2] / k, rect[3] / k);
        const top = rect[1] + rect[3] + 18;
        Object.assign($('.quick').style, {
          left: (Math.max(10, Math.min(1205 - 312 * k, rect[0])) - x) / k + 'px',
          top: ((top + 54 * k > 825 ? rect[1] - 66 * k : top) - y) / k + 'px',
        });
        const field = $('.quick input');
        field.value = '';
        field.placeholder = '描述要改的地方…';
        field.focus();
        box.remove();
      }
    } else box.remove();
  }
  motion = null;
}
addEventListener('pointerup', endMotion);
addEventListener('pointercancel', endMotion);
addEventListener('blur', endMotion);
root.addEventListener('input', (e) => {
  if (e.target.matches('.search-settings input')) filterDomains(e.target.value);
  if (e.target.matches('.role-line input'))
    presets[preset][1][e.target.closest('.role-line').dataset.index][0] = e.target.value.replace(
      /[<>"&]/g,
      '',
    );
  if (e.target.matches('.track input')) timeTravel(Number(e.target.value));
});

function queueLabel() {
  const out = $('.outbox p span');
  if (out) out.textContent = `${queueCount} 条指令已提交 · 电脑唤醒后自动送达执行`;
}
function setPanel(key) {
  $$('.preview-head .tabs a').forEach((el) => el.classList.toggle('current', el.dataset.act === key));
  $('.preview-content').innerHTML =
    key === 'live'
      ? preview(view !== 'ade')
      : key === 'terminal'
        ? terminal(view === 'ade' ? 'feat/pick-grid' : delivery.branch)
        : view === 'ade'
          ? sourcePanel()
          : codeSplit();
}
function editRequest(text) {
  const field = $('.compose textarea');
  if (field) {
    field.value = text;
    field.focus();
    return;
  }
  pendingEdit = text;
  go('review');
}
function dispatchProject(n) {
  $('.dispatch-project').innerHTML =
    `${icon('Folder', 14)}${['proof-app', 'lumen-web', 'api-kit'][n]} ${more(12)}`;
  $('.dispatch input').focus();
}
function choice(button, choices, title, column) {
  sheet(title, rows(choices.map((name, n) => ['choice-' + n, name])));
  $$('.sheet-row').forEach(
    (el, n) =>
      (el.onclick = () => {
        button.innerHTML =
          choices[n] + (button.closest('.role-line') || button.matches('.choose-model') ? more() : '');
        if (button.closest('.role-line'))
          presets[preset][1][button.closest('.role-line').dataset.index][column] = choices[n];
      }),
  );
}
function selectDomain(index) {
  const [, label, detail, value] = domainList[index];
  if (['settings', 'engine'].includes(value)) return go(value);
  $$('.domains button').forEach((el, n) => el.classList.toggle('selected', n === index));
  $('.settings-page').innerHTML =
    `<h2>${label}</h2><section class="system-section"><div class="storage-row row">${detail}<span class="grow"></span>${value}</div></section>`;
}
function refreshRoles() {
  $('.role-settings').innerHTML = presetRows();
}
function addItem(title, callback) {
  sheet(
    title,
    '<form data-form="add-item"><input maxlength="16" aria-label="名称" required placeholder="输入名称"><button class="ink">添加</button></form>',
  );
  const input = $('.sheet input');
  input.focus();
  input.form.onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const text = input.value.trim().replace(/[<>"&]/g, '');
    if (!text) return;
    closeSheet();
    callback(text);
  };
}
const hints = {
  branch: '独立工作区 · proof-app',
  'open-project': '当前可查看 proof-app 与 api-kit',
  lumen: 'lumen-web · 等待批准发布预览',
  'add-pty': '已打开演示终端',
  'files-menu': 'SelectionSubmit.ts · 已修改',
  'second-file': 'GuestPicks.tsx · 访客选片表单',
  index: '示例索引已重建',
  archive: '36 条已归档线程',
  logs: '诊断日志导出预览',
  import: '仅预览本机历史导入流程',
};
function exportDocument(format) {
  const article = $('.chapter') || $('.map');
  const title = view.startsWith('backend') ? 'api-kit · 事件投递' : '小样 · 选片交付';
  const text = article.innerText;
  if (format === 'markdown')
    return navigator.clipboard.writeText(`# ${title}\n\n${text}`).then(
      () => toast('已复制 Markdown'),
      () => toast('剪贴板未授权'),
    );
  const body = document.createElement('pre');
  body.textContent = text;
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title><style>body{margin:5vw auto;max-width:780px;color:#15191e}pre{font:16px/1.9 sans-serif;white-space:pre-wrap}</style><h1>${title}</h1>${body.outerHTML}</html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  a.download = title + '.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function menu(name, open) {
  const panel = $('.' + name);
  if (!panel) return;
  panel.hidden = !open;
  const anchor = panel.parentElement.querySelector('[aria-expanded]');
  anchor.setAttribute('aria-expanded', String(open));
}
root.addEventListener('click', (e) => {
  if (suppressTap) {
    suppressTap = false;
    if (e.target.closest('.rewind-image')) return;
  }
  if (!e.target.closest('.exports')) menu('share-menu', false);
  if (!e.target.closest('.delivery')) menu('delivery-menu', false);
  if (e.target.matches('.sheet-back')) return closeSheet();
  const button = e.target.closest('[data-act]');
  if (!button) return;
  const action = button.dataset.act;
  if (button.closest('.sheet')) closeSheet();
  if (action.startsWith('pen-')) return tool(Number(action.slice(-1)));
  if (action.startsWith('focus-')) return focusFrame(Number(action.slice(-1)));
  if (action.startsWith('chapter-')) {
    $('.workspace').outerHTML = (view === 'backend-book' ? serviceBook : dossier)(
      Number(action.slice(8)),
    );
    menu('share-menu', false);
    return;
  }
  if (action.startsWith('thread-') && action !== 'thread-menu') {
    const key = action.slice(7);
    if (screens[key]) return go(key);
    const detail = {
      safari: '长地址在 Safari 窄屏里把复制按钮挤出了一行。',
      expiry: '相册链接在分享 7 天后失效。',
      inbox: '收件箱按提交时间排列，每份片单展示缩略图和片号。',
    };
    return sheet(
      button.textContent.includes('Safari')
        ? '[附发现] 分享链接在 Safari 换行错位'
        : button.textContent.trim(),
      `<p>${detail[key]}</p><button class="ink" data-act="follow-up">继续讨论</button>`,
    );
  }
  if (action.startsWith('dispatch-') && action !== 'dispatch-project')
    return dispatchProject(Number(action.slice(-1)));
  if (hints[action]) return toast(hints[action]);
  switch (action) {
    case 'dismiss':
      return;
    case 'home':
      return fitMap();
    case 'zoom':
      return sheet(
        '画布缩放',
        rows([
          ['zoom-out', '缩小'],
          ['home', '适应画布 · 85%'],
          ['zoom-in', '放大'],
        ]),
      );
    case 'zoom-in':
      return zoomAt(mapPosition.k * 1.3);
    case 'zoom-out':
      return zoomAt(mapPosition.k / 1.3);
    case 'fix':
      return editRequest('把登录拦截直接改成免注册提交');
    case 'search':
      return drawerSearch();
    case 'collapse':
      $('.rail').hidden = true;
      return $('#stage').insertAdjacentHTML(
        'afterbegin',
        `<div class="unfold">${control('PanelLeft', '展开侧栏', 'expand')}</div>`,
      );
    case 'expand':
      $('.rail').hidden = false;
      return $('.unfold').remove();
    case 'project':
      $('.rail-group').hidden = !$('.rail-group').hidden;
      return;
    case 'new-thread': {
      if (!$('.messages')) return go('ade');
      $('.messages').replaceChildren();
      $('.approval')?.remove();
      $('.thread-head h1').textContent = '新线程';
      $('.sideitem.active')?.classList.remove('active');
      $('.compose textarea').focus();
      return;
    }
    case 'follow-up':
      return editRequest('继续处理这条发现。');
    case 'thread-menu':
      return sheet(
        '线程操作',
        rows([
          ['new-thread', '新建线程'],
          ['search', '搜索线程'],
        ]),
      );
    case 'log':
      return sheet('已查看 3 个文件', '<p>SelectionGrid.tsx</p><p>SelectionBar.tsx</p><p>Album.tsx</p>');
    case 'checks':
      return sheet(
        '行为验证 · 4/4',
        ['打开有效链接', '选择与取消照片', '免注册提交', '重复提交只收一份']
          .map((text) => `<div class="sheet-row">${text}${icon('Check', 15)}</div>`)
          .join(''),
      );
    case 'diff':
    case 'live':
    case 'terminal':
      return setPanel(action);
    case 'reload':
      return setPanel('live');
    case 'screen':
      return focusFrame(2);
    case 'close-preview': {
      const panel = $('.preview');
      panel.hidden = !panel.hidden;
      if (panel.hidden)
        $('.thread-head').insertAdjacentHTML(
          'beforeend',
          control('PanelRight', '显示预览', 'close-preview'),
        );
      else $('.thread-head [data-act="close-preview"]').remove();
      return;
    }
    case 'annotate':
      setPanel('live');
      $('.annotate')?.remove();
      $('.preview-paper').classList.add('drawing');
      return;
    case 'remove-box':
      $('.draw-box')?.remove();
      $('.selection-text')?.remove();
      return;
    case 'comment':
      return editRequest('提交按钮收紧一点');
    case 'revise': {
      const input = $('.mobile-compose input');
      input.placeholder = '说说要改哪里…';
      input.focus();
      return;
    }
    case 'voice': {
      const field = $('.compose textarea,.mobile-compose input');
      field.value = view === 'projects' ? '把分享链接的有效期改为可配置' : '提交按钮收紧一点';
      field.focus();
      return;
    }
    case 'refresh-book': {
      $('.requirements>div:last-child dd').textContent =
        '选好照片后直接提交，无需登录。摄影师收到带片号的片单。';
      $('.refresh-note').remove();
      $('.book-album').outerHTML = album('book-album');
      return toast('本节已按 12-12 的实机基线刷新');
    }
    case 'infer':
      return sheet(
        '重复提交与回执',
        '<p>客户第二次点击时，希望看到原来的回执，还是新建另一份片单？</p>' +
          rows([
            ['one-receipt', '显示原回执，只保留一份'],
            ['two-receipts', '每次都创建新片单'],
          ]),
      );
    case 'one-receipt':
    case 'two-receipts':
      $('.inferred').remove();
      $('.subsection p').textContent =
        action === 'one-receipt'
          ? '重复提交时显示原回执。摄影师只收到一份片单。'
          : '每次提交都生成独立回执，摄影师会看到不同版本的片单。';
      return;
    case 'model':
      return choice(button, ['GPT-6.3 Astra', 'ds-free', 'Claude Opus'], '选择模型', 1);
    case 'effort':
      return choice(button, ['medium', 'high', 'xhigh'], '推理档位', 2);
    case 'mention':
      return editRequest('@');
    case 'context':
      return sheet(
        '上下文已使用 42%',
        `<p>保留本轮的修改与验证摘要。</p>${rows([['new-thread', '总结并开启新线程']])}`,
      );
    case 'export':
      return menu('share-menu', $('.share-menu').hidden);
    case 'mcp':
      e.preventDefault();
      go('settings');
      addEventListener('hashchange', () => selectDomain(8), { once: true });
      return;
    case 'markdown':
    case 'html':
      menu('share-menu', false);
      return exportDocument(action);
    case 'new-chapter':
      return addItem('新增章节', (text) => {
        chapters.push(text);
        chapterNotes.push([text, '在这里补充章节内容。', '']);
        $('.workspace').outerHTML = dossier(chapters.length - 1);
        menu('share-menu', false);
      });
    case 'deliver':
      return menu('delivery-menu', $('.delivery-menu').hidden);
    case 'deliver-redo':
    case 'deliver-pr':
    case 'deliver-merge':
    case 'deliver-save': {
      const key = action.slice(8);
      menu('delivery-menu', false);
      if (key === 'redo') return editRequest('请重新修改，');
      return toast(`演示操作 · ${deliveryActions[key][1]}`);
    }
    case 'accept-rule':
    case 'ignore-rule': {
      ruleDecision = action;
      if (action === 'accept-rule') rules.unshift(['提交测试要核对收件数', '源自 #16 打回']);
      $('.rule-idea').remove();
      return toast(action === 'accept-rule' ? '已写入示例项目规则' : '已忽略本次建议');
    }
    case 'deny':
    case 'allow':
      $('.approval').innerHTML =
        `<div class="row">${icon('LockKeyhole', 16)}　${action === 'allow' ? '已允许本次操作' : '已拒绝执行'}</div>`;
      return;
    case 'send-comment':
      return editRequest(`SelectionSubmit.ts:39　${lineNote}`);
    case 'scope':
      $$('.scope button').forEach((el) => el.classList.toggle('selected', el === button));
      return;
    case 'reset':
      $('.reset').hidden = true;
      return;
    case 'toggle':
      button.setAttribute('aria-checked', button.getAttribute('aria-checked') !== 'true');
      return;
    case 'remove-rule':
      rules.splice(Number(button.closest('.rule-row').dataset.index), 1);
      $('.settings-page').innerHTML = workflowSettings();
      return;
    case 'remove-role':
      presets[preset][1].splice(Number(button.closest('.role-line').dataset.index), 1);
      return refreshRoles();
    case 'add-role':
      presets[preset][1].push(['新角色', 'GPT-6.3 Astra', 'high']);
      refreshRoles();
      $('.role-line:last-child input').select();
      return;
    case 'new-preset':
      return addItem('新建预设', (name) => {
        presets.push([name, []]);
        preset = presets.length - 1;
        refreshRoles();
      });
    case 'revoke':
      $('.device').remove();
      return toast('已撤销演示设备配对');
    case 'cache':
      $('small', button.closest('.storage-row')).textContent = '0 MB';
      return;
    case 'fingerprint':
      return sheet('核对设备指纹', '<p>6FA2 83C4 B017</p>');
    case 'canvas':
    case 'backend':
    case 'review':
      return go(action);
    case 'mobile-0':
      return go('phone');
    case 'mobile-1':
    case 'mobile-2':
      return dispatchProject(Number(action.slice(-1)));
    case 'dispatch-project':
      return sheet(
        '派活项目',
        rows(['proof-app', 'lumen-web', 'api-kit'].map((id, n) => ['dispatch-' + n, id])),
      );
    default:
      if (action.startsWith('domain-')) return selectDomain(Number(action.slice(7)));
      if (action.startsWith('preset-')) {
        preset = Number(action.slice(7));
        return refreshRoles();
      }
      return proofAction(action, button);
  }
});
root.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const input = $('textarea,input', form),
    text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }
  if (form.dataset.form === 'instruction') {
    if (view.startsWith('backend')) {
      form.remove();
      return toast('已发送到 api-kit 的演示线程');
    }
    return editRequest(text);
  }
  input.value = '';
  if (form.dataset.form === 'dispatch') {
    queueCount++;
    queueLabel();
    return;
  }
  const list = $('.messages,.mobile-stream');
  const message = document.createElement('div');
  message.className = 'bubble';
  message.textContent = text;
  list.append(message);
  list.scrollTop = list.scrollHeight;
  if (text.includes('收紧') && $('.sample-btn')) {
    const submit = $('.sample-btn');
    submit.style.cssText = 'width:auto;padding:0 12px;height:34px';
    $('.annotate')?.remove();
  }
  $('.draw-box')?.remove();
  $('.selection-text')?.remove();
});
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'f' && $('.search-settings input')) {
    e.preventDefault();
    $('.search-settings input').focus();
    return;
  }
  if (e.key === 'Escape') {
    if ($('.sheet-back')) return closeSheet();
    if ($('.plane')?.dataset.tool === '2') return tool(0);
    if ($('.preview-paper.drawing')) return setPanel('live');
    if (view) location.hash = '';
    return;
  }
  if (e.target.matches('input,textarea')) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('textarea')) {
      e.preventDefault();
      e.target.form.requestSubmit();
    }
    return;
  }
  if (e.code === 'Space' && $('.rewind,.hold-hint')) {
    e.preventDefault();
    rewind(true);
  }
  if (e.metaKey && e.key === 'k' && view) {
    e.preventDefault();
    drawerSearch();
  }
  if (e.metaKey && e.key === ',') {
    e.preventDefault();
    go('settings');
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const keys = Object.keys(screens);
    const i = keys.indexOf(view === 'timeline' ? 'xray' : view);
    go(keys[(i + keys.length + (e.key === 'ArrowRight' ? 1 : -1)) % keys.length]);
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') rewind(false);
});
