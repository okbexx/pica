// 所有透镜使用相同的页面位置。四个矩形的单位是 85% 视图下的 CSS 像素。
const frames = [
  [40, 292, 218, 326],
  [319, 125, 218, 294],
  [600, 188, 288, 421],
  [956, 356, 218, 294],
];
const dates = ['11-18', '11-23', '11-30', '12-05', '12-10', '12-12'];
const milestones = [
  '先让摄影师把一组照片整理成相册。',
  '链接七天后失效，避免原片长期公开。',
  '用爱心替代勾选框，保留整张照片的构图。',
  '把片号带回收件箱，方便摄影师直接找原片。',
  '提交后回到原相册，保留已选照片。',
  '访客不必注册，同一份片单只收一次。',
];
function sceneFrame(n, isLive) {
  const [x, y, w, h] = frames[n];
  return `<section class="artboard ab${n}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
    <div class="frame-label"><button data-act="focus-${n}"><span>0${n + 1}</span>${pageNames[n]}</button>${n === 2 && isLive ? '<span class="building"><i></i>后台施工中 · feat/guest-picks</span>' : ''}</div>
    ${canvasPage(n)}
  </section>`;
}
function connections(xray) {
  return `<svg class="wires" viewBox="0 0 1216 840" fill="none" stroke="#8c929c" stroke-width="1.25">
    <defs><marker id="end" markerWidth="9" markerHeight="9" refX="6" refY="4" orient="auto"><path d="M1 0.5 6 4 1 7.5" fill="none" stroke="#7e848e" stroke-width="1.25"/></marker></defs>
    <path d="M258 484C314 484 263 279 316 279" marker-end="url(#end)"/>
    <path d="M537 268C574 268 562 331 597 331" marker-end="url(#end)"/>
    <circle cx="258" cy="484" r="3.5" fill="white"/><circle cx="537" cy="268" r="3.5" fill="white"/>
    ${
      xray
        ? `<path d="M888 379C918 379 921 402 921 427M923 467C923 490 931 503 953 503" stroke="#D93829" stroke-width="1.8"/>
      <path d="m948 499 5 4-5 4" stroke="#D93829" stroke-width="1.6"/><circle cx="888" cy="379" r="3.5" stroke="#D93829" fill="white"/>`
        : `<path d="M888 379C946 379 892 503 953 503" marker-end="url(#end)"/><circle cx="888" cy="379" r="3.5" fill="white"/>`
    }
  </svg>
  <span class="wire-label make">创建</span><span class="wire-label enter">打开</span>${xray ? '' : '<span class="wire-label send">提交</span>'}`;
}
function onCanvasEditor() {
  return `<div class="editor">
    <div class="target-box">${handles()}<svg class="pointer-tip" width="21" height="23" viewBox="0 0 21 23"><path d="M2 2 19 13 11 14 7 21Z" stroke="#fff" stroke-width="1.4" fill="#111315"/></svg></div>
    <form class="quick" data-form="instruction">${icon('BoxSelect', 17)}<input value="把登录拦截直接改成免注册提交" aria-label="圈选修改指令"><button class="ink" aria-label="发送">${icon('CornerDownLeft', 16, 2)}</button></form>
  </div>`;
}
function xrayNotes() {
  return `<div class="island"><div class="row">${sampleMark()}${icon('Ellipsis', 14)}</div><b>批量导出原片</b><div class="ghost-strip">${[0, 1, 2, 3].map((n) => shot(n)).join('')}</div></div>
    <svg class="leaders" viewBox="0 0 1216 840" fill="none" stroke-linejoin="round">
      <g stroke="#d93829"><path d="M922 425V288l35-35h23"/><circle cx="979" cy="253" r="3" fill="#d93829"/>
        <circle cx="922" cy="447" r="21" fill="#d93829" fill-opacity=".06" stroke-opacity=".23"/>
        <circle cx="922" cy="447" r="13" fill="#d93829"/>
        <path stroke="white" stroke-width="2" d="M918 443l8 8m0-8-8 8"/>
      </g>
      <g stroke="#B45309"><path d="M779 609v23l-28 28h-140v13"/><circle cx="779" cy="609" r="3" fill="#b45309"/><circle cx="611" cy="673" r="2.5" fill="#b45309"/></g>
      <g stroke="#686f7a"><path d="M313 606h-23l-59 59h-42v11" stroke-dasharray="3 3"/><circle cx="313" cy="606" r="4" fill="#fff"/><circle cx="189" cy="676" r="2.5" fill="#6b7179"/></g>
    </svg>
    <aside class="diagnosis stale-note"><h3><span>04</span>外部改动待复验 · Stale</h3><p>检测到绕过 Pica 的外部代码提交 · 需重截基线</p></aside>
    <svg class="leaders" viewBox="0 0 1216 840" fill="none" stroke="#b45309"><path d="M231 160V219l19 19v47" stroke-dasharray="3 3"/><circle cx="250" cy="292" r="6" fill="#fff9ed"/><circle cx="250" cy="292" r="2" fill="#b45309"/></svg>
    <aside class="diagnosis gap-note">
      <h3><span>01</span>主路径断点</h3><p>访客选好照片后，<br>被登录页挡在提交前。</p>
      <button data-act="fix" class="ink">拉起修复 ${icon('ArrowUpRight', 14, 2)}</button>
    </aside>
    <div class="heat">${handles()}</div>
    <aside class="diagnosis heat-note"><h3><span>02</span>高频返工热点</h3><p>提交栏近 7 天改了 4 次</p></aside>
    <aside class="diagnosis island-note"><h3><span>03</span>孤岛页面</h3><p>没有页面指向批量导出</p></aside>`;
}
function timelineBar(at = 5) {
  return `<div class="timeline row"><a href="#timeline">${icon('History', 15)}演进 <span>Timeline</span></a><small>11-18</small><div class="track"><input type="range" aria-label="演进时间轴" min="0" max="5" step="1" value="${at}">${dates.map((d, n) => `<i style="left:${n * 20}%"></i>`).join('')}</div><small class="at-date">${dates[at]}</small></div>`;
}
function canvas(view) {
  const xr = view === 'xray',
    live = view === 'canvas';
  return `<main class="workspace">${productHead(view)}<div class="plane ${view === 'timeline' ? 'evolution' : view}">
    <div class="map">${connections(xr)}${frames.map((_, n) => sceneFrame(n, live)).join('')}
      ${live ? onCanvasEditor() : xr ? xrayNotes() : `<div class="change-note"><small>12-12</small><p>${milestones[5]}</p></div>`}
    </div>
    <div class="canvas-name"><strong>小样</strong><i></i><button data-act="home">选片交付 ${more(14)}</button></div>
    ${canvasTools(frames, 2)}${view === 'timeline' ? timelineBar() : ''}
    </div></main>`;
}
// 接口与命令行画布以请求、队列和实际回执串联，四个节点共用定位和缩略图坐标。
const serviceFrames = [
  [49, 198, 279, 222],
  [405, 133, 345, 252],
  [830, 227, 332, 258],
  [405, 556, 757, 141],
];
const serviceTitles = ['CLI / HTTP 入口', '签名校验与幂等层', '异步队列与退避投递', '行为验证节点'];
const serviceDates = ['12-02', '12-05', '12-08', '12-12'];
function serviceNode(n, body, isLive) {
  const [x, y, w, h] = serviceFrames[n];
  const live = n === 1 && isLive;
  return `<section class="artboard service-node svc${n} ${live ? 'constructing' : ''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
    <div class="frame-label"><button data-act="focus-${n}"><span>0${n + 1}</span>${serviceTitles[n]}</button>${live ? '<span class="building"><i></i>feat/idempotency-v2</span>' : ''}</div>
    ${body}</section>`;
}
function services(view) {
  const live = view === 'backend',
    xray = view === 'backend-xray';
  const row = (name, value) => `<div class="svc-row"><span>${name}</span><code>${value}</code></div>`;
  const nodes = [
    `<div class="endpoint"><div class="row">${icon('Globe', 16)}HTTP</div><code><b>POST</b> /v1/events</code></div>
     <div class="endpoint"><div class="row">${icon('SquareTerminal', 16)}CLI</div><code>apikit replay <span>evt_208</span></code></div>`,
    `<div class="service-head row">${icon('ShieldCheck', 18)}<b>verifyEvent</b><span class="grow"></span><small>middleware.ts</small></div>
     ${row('验签', 'HMAC-SHA256')}${row('幂等键', 'app_id + event_id')}${row('去重窗口', '24 h')}
     <div class="svc-footer row">${icon('CornerDownLeft', 14)}重复事件直接返回原回执</div>`,
    `<div class="service-head row">${icon('Layers', 18)}<b>Webhook</b><span class="grow"></span><small>delivery.ts</small></div>
     ${row('事件队列', 'events.pending')}${row('重试上限', '3 次')}
     <div class="backoff"><span>指数退避</span><div class="retry-track">${['0s', '2s', '6s', '14s'].map((s, i) => `<code style="left:calc(14px + (100% - 28px) * ${[0, 0.21, 0.49, 1][i]})">${s}</code>`).join('')}</div></div>`,
    `<div class="verification"><div class="measure"><div class="row"><i></i><b>12/12 PASS</b><span>·</span>P95 18ms<span>·</span>零重复投递</div><code>pnpm test delivery</code></div>
     <div class="latency"><div class="row"><span>端到端耗时</span><small>ms</small></div><div class="ticks">${[9, 12, 7, 14, 10, 11, 9, 12, 15, 18, 13, 9].map((v) => `<i style="height:${v * 2}px"></i>`).join('')}</div></div></div>`,
  ];
  const wires = `<svg class="wires" viewBox="0 0 1216 840" fill="none" stroke="#848c99" stroke-width="1.25"><defs><marker id="service-end" markerWidth="9" markerHeight="9" refX="6" refY="4" orient="auto"><path d="M1 0.5 6 4 1 7.5" fill="none" stroke="#787f8c" stroke-width="1.25"/></marker></defs>
   <g marker-end="url(#service-end)"><path d="M328 309h29q10 0 10-10v-30q0-10 10-10h25"/><path d="M750 259h30q10 0 10 10v68q0 10 10 10h27"/><path d="M995 485V553"/></g>
   <g fill="white"><circle cx="328" cy="309" r="3.5"/><circle cx="750" cy="259" r="3.5"/><circle cx="995" cy="485" r="3.5"/></g>
   ${live ? `<path d="M443 385v24l-22 22v11" stroke="#1f242c"/><circle cx="443" cy="385" r="3" fill="#1f242c" stroke="none"/>` : ''}</svg>
    <span class="wire-label" style="left:367px;top:284px">请求</span><span class="wire-label" style="left:790px;top:304px">入队</span><span class="wire-label" style="left:995px;top:520px">回执</span>`;
  const notes = live
    ? `<form class="quick svc-note" data-form="instruction">${icon('MessageSquare', 16)}<input value="把重试上限改成可配置项" aria-label="修改指令"><button class="ink" aria-label="发送">${icon('CornerDownLeft', 16, 2)}</button></form>`
    : xray
      ? `<aside class="diagnosis api-note"><h3><span>01</span>高频返工热点</h3><p>验签逻辑近 7 天修改了 3 次</p></aside>`
      : '';
  return `<main class="workspace">${productHead(view)}<div class="plane services ${xray ? 'inspect' : ''}"><div class="map">${wires}${nodes.map((body, n) => serviceNode(n, body, live)).join('')}${notes}</div>
    <div class="canvas-name"><strong>api-kit</strong><i></i><button data-act="home">事件投递 ${more(14)}</button></div>
    ${canvasTools(serviceFrames, 1)}${view.endsWith('timeline') ? `<div class="timeline row">${icon('History', 15)}演进<small>${serviceDates[0]}</small><div class="track"><input type="range" min="0" max="3" value="3" aria-label="演进时间轴"></div><small class="at-date">${serviceDates[3]}</small></div>` : ''}</div></main>`;
}

function canvasTools(rects, focus) {
  return `    <div class="drawing-tools row">
      ${[
        ['Pointer', '选择'],
        ['Hand', '移动画布'],
        ['BoxSelect', '圈选修改'],
        ['CloseFrame', '适应画布'],
      ]
        .map(([i, label], n) => control(i, label, `pen-${n}`, 17))
        .join('')}
    </div>
    <button class="minimap" data-act="home" title="回到全景">${rects.map(([x, y, w, h], n) => `<i class="m${n} ${n === focus ? 'focus' : ''}" style="left:${7 + x / 11}px;top:${4 + y / 11}px;width:${w / 11}px;height:${h / 11}px"></i>`).join('')}</button>
`;
}
