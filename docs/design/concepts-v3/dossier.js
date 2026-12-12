const chapters = ['立项与定位', '业务闭环', '版本与演进', '功能规格与规则', '决策与复盘', '交付记录'];
const chapterNotes = [
  [
    '给独立摄影师的交片工具',
    '客户拿到链接，就能标记想精修的照片。摄影师在收件箱拿到对应片号，不再逐张核对聊天截图。',
    '第一版只解决选片和交接，修图、结算继续沿用原来的工作方式。',
  ],
  [
    '从拍摄到收到片单',
    '摄影师创建相册，复制分享链接给客户。客户选出三张照片并提交后，摄影师在收件箱看到一份带片号的清单。',
    '客户和摄影师看到的照片顺序一致，片号始终对应原片。',
  ],
  [
    '从相册到免注册交付',
    '11 月 18 日上线相册，11 月 23 日支持限时分享。12 月 5 日，片单第一次从客户侧送达摄影师收件箱。',
    '12 月 12 日的版本取消客户注册门槛，保留已有的分享有效期。',
  ],
  [
    '访客免注册选片',
    '客户打开摄影师发来的链接，就能选片并提交。整个过程无需注册，也不用留下手机号。',
    '同一个分享链接下，客户连续点两次提交，摄影师只会收到一份片单。',
  ],
  [
    '为什么取消登录',
    '登录发生在选片的最后一步。客户已经完成选择，此时要求注册会中断交付。',
    '用限时分享链接约束访问范围。回访时保留上次选择，摄影师仍能按片号匹配原片。',
  ],
  [
    '本次交付摘要',
    '「海风来信」已支持访客直接提交。四项行为验证全部通过，摄影师不会因为客户重复点击而收到多份片单。',
    '摄影师可在收件箱核对片号，再按清单整理原片。',
  ],
];
const digits = (n) => String(n).padStart(2, '0');
function chapter(n) {
  const [title, lead, detail] = chapterNotes[n];
  const specs = `<dl class="requirements">
    <div><dt>访问</dt><dd>分享链接有效期为 7 天，到期后停止展示原片。</dd></div>
    <div><dt>选片</dt><dd>点爱心选中照片，再点一次取消。底栏同步显示已选张数。</dd></div>
    <div><dt>交付</dt><dd>至少选 1 张才能提交。摄影师在收件箱查看片号和缩略图。</dd></div>
  </dl><div class="refresh-note">${icon('RefreshCw', 15)}<div>关联功能已更新 <span>·</span> <button data-act="refresh-book">一键刷新本节描述与实图</button></div></div>`;
  const second = `<section class="subsection"><div class="row"><h2><span>04.2</span>重复提交与回执</h2><div class="inferred">${icon('CircleDot', 13)}待确认 · 源自代码反推 <span>·</span> <button data-act="one-receipt">确认</button><button data-act="infer">修订</button></div></div><p>${detail}</p></section>`;
  const reference = `<figure class="reference"><a href="#canvas">${icon('Canvas', 15)}实时引用自活体画布<span class="grow"></span>${icon('ArrowUpRight', 15)}</a>${album('book-album')}<figcaption><span>图 ${digits(n + 1)}–A &nbsp; 客户选片</span>实机基线 · 12-12</figcaption></figure>`;
  return `<article class="chapter"><header><div class="folio">${digits(n + 1)}</div><h1>${chapters[n]}</h1></header>
    <div class="spread">
      <section><h2><span>${digits(n + 1)}.1</span>${title}</h2><p>${lead}</p>
      ${n === 3 ? specs : `<p>${detail}</p>${n === 1 ? '<a href="#canvas" class="body-link">查看完整业务闭环 ↗</a>' : n === 2 ? '<a href="#timeline" class="body-link">回看版本演进 ↗</a>' : ''}`}</section>
      ${reference}
    </div>
    ${n === 3 ? second : ''}
  </article>`;
}
function dossier(n = 3) {
  return `<main class="workspace">${productHead('book')}<div class="publication">
    <nav class="toc"><h2>小样<span>/</span>产品书</h2><div class="toc-label">目录</div>
      ${chapters.map((name, i) => `<button class="${i === n ? 'active' : ''}" data-act="chapter-${i}"><span>${digits(i + 1)}</span>${name}</button>`).join('')}
      <button data-act="new-chapter" class="new-chapter">${icon('Plus', 14)} 新增章节</button><div class="grow"></div><details><summary><b>AI 执行上下文 ${icon('ChevronRight', 14)}</b><span>AGENTS.md · 3 份</span></summary><ul><li>AGENTS.md</li><li>PLAN.md</li><li>架构说明</li></ul></details>
    </nav>${chapter(n)}</div></main>`;
}
function serviceBook(n = 0) {
  const sections = [
    ['事件接入', '通过 POST /v1/events 创建事件，或通过 apikit replay 重新投递。'],
    ['验签与去重', '使用应用标识和事件编号去重，24 小时内的重复请求会得到同一份回执。'],
    ['投递与重试', '第一次投递失败后，在第 2 秒、第 6 秒和第 14 秒重试。'],
  ];
  return `<main class="workspace services-book">${productHead('backend-book')}<div class="publication"><nav class="toc"><h2>api-kit<span>/</span>产品书</h2><div class="toc-label">目录</div>${sections.map(([name], i) => `<button data-act="chapter-${i}" class="${i === n ? 'active' : ''}"><span>${digits(i + 1)}</span>${name}</button>`).join('')}</nav><article class="chapter"><header><div class="folio">${digits(n + 1)}</div><h1>${sections[n][0]}</h1></header><section><p>${sections[n][1]}</p><a class="body-link" href="#backend">查看事件投递链路 ${icon('ArrowUpRight', 14)}</a></section></article></div></main>`;
}
