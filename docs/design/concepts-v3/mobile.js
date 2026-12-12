function statusBar() {
  return `<div class="statusbar row"><b>9:41</b><span class="grow"></span><svg width="19" height="14" viewBox="0 0 19 14" fill="currentColor">${[0, 1, 2, 3].map((n) => `<rect x="${n * 5}" y="${9 - n * 3}" width="3.5" height="${4 + 3 * n}" rx="1"/>`).join('')}</svg><span>5G</span><svg width="27" height="14" viewBox="0 0 27 14"><rect x=".5" y="1" width="23" height="12" rx="3.5" stroke="currentColor" stroke-opacity=".4" fill="none"/><rect x="2" y="2.5" width="20" height="9" rx="2" fill="currentColor"/><path d="M25 5v4q3-2 0-4" fill="currentColor" opacity=".45"/></svg></div>`;
}
function mobileCompose(projects) {
  return `<form class="mobile-compose ${projects ? 'dispatch' : ''}" data-form="${projects ? 'dispatch' : 'mobile-message'}">
    ${projects ? `<button class="dispatch-project" type="button" data-act="dispatch-project">${icon('Folder', 14)}proof-app ${more(12)}</button>` : ''}
    <div class="row"><input placeholder="${projects ? '给项目派个任务...' : '继续对话…'}" aria-label="输入消息"><button aria-label="语音输入" data-act="voice" type="button">${icon('Mic', 20, 1.8)}</button><button aria-label="发送" class="ink">${icon('ArrowUp', 20, 2)}</button></div></form>`;
}
function handReview() {
  return `<header class="mobile-head row"><a href="#projects" aria-label="返回项目">${icon('ChevronLeft', 23, 2)}</a><div>小样 <span>/</span> 访客免注册提交</div><button class="secure" data-act="fingerprint">${icon('LockKeyhole', 12, 1.9)}在线</button></header>
    <main class="mobile-stream">
      ${response('客户可以免注册提交了，4 项验证全部通过。<br>连点两次提交，摄影师只收到一份片单。', '14:32')}
      <div class="rewind-image" data-rewind>${album('phone-album')}</div>
      <button class="hold-hint" data-rewind>${icon('Rewind', 14)}长按画面看改前</button>
      <div class="mobile-actions"><button class="stroke" data-act="revise">打回</button>${deliveryButton(true)}</div>
    </main>${mobileCompose(false)}`;
}
function mobileProjects() {
  const projects = [
    ['proof-app', '访客免注册提交', '待验收'],
    ['lumen-web', '优化首屏加载速度', '休眠前运行中 3/5'],
    ['api-kit', '统一接口错误码', '已完成'],
  ];
  return `<header class="mobile-top row">${wordmark()}<span class="sleep-state">${icon('Moon', 14, 1.8)}电脑休眠</span></header>
    <main class="project-list"><h1>项目 ${control('Search', '搜索项目', 'search', 21)}</h1>
    ${projects
      .map(
        ([id, task, flag], i) => `<button data-act="mobile-${i}" class="mobile-card">
       <span class="row project-name">${icon('Folder', 18)}${id}<span class="grow"></span>${icon('ChevronRight', 16)}</span>
       <span class="row task-line">${task}<span class="grow"></span><small>${flag}</small></span>
       ${i === 1 ? '<span class="progress-line"><i></i></span>' : ''}</button>`,
      )
      .join('')}
    <section class="outbox"><p class="row">${icon('Clock3', 16)}<span></span></p>
      <ol aria-label="指令进度"><li aria-current="step">已提交</li><li>已送达</li><li>已执行</li></ol>
    </section></main>${mobileCompose(true)}`;
}
function mobile(view) {
  return (
    statusBar() +
    (view === 'phone' ? handReview() : mobileProjects()) +
    '<div class="home-indicator"></div>'
  );
}
