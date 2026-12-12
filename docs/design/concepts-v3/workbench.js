const threadTitles = ['选片页布局与交互', '访客免注册提交'];
function response(text, time, extra = '') {
  return `<article class="reply"><header>${brand(20)}Pica <time>${time}</time></header><p>${text}</p>${extra}</article>`;
}
const bubble = (text) => `<div class="bubble">${text}</div>`;
const actionLog = (text, key = 'log') =>
  `<button class="op-log" data-act="${key}">${icon('ChevronRight', 14)}${text}</button>`;
const changes = () =>
  `<div class="edits">${[
    ['SelectionGrid.tsx', 28, 12],
    ['SelectionBar.tsx', 16, 5],
  ]
    .map(
      ([file, plus, minus]) =>
        `<button data-act="diff">${icon('FileCode', 15)}<code>${file}</code><span class="grow"></span><code>+${plus} &nbsp;<span>−${minus}</span></code>${icon('ChevronRight', 13)}</button>`,
    )
    .join('')}</div>`;
function preview(review) {
  const live = `<div class="preview-meta"><span class="row">${icon('Smartphone', 15)}390 × 664 ${more(12)}</span><code>/s/sea</code>${control('RotateCw', '重载预览', 'reload', 15)}${control('ExternalLink', '查看选片页', 'screen', 15)}</div>`;
  const evidence = `<div class="evidence"><button data-act="checks">${icon('Split', 15)}同态 <span>·</span> 重复提交仅收 1 份 ${icon('Check', 14, 2)}</button></div>`;
  const annotation = `<button class="annotate" data-act="comment" title="将批注带入对话">${handles()}<span>${icon('MessageSquare', 13)}提交按钮收紧一点 ${icon('CornerDownLeft', 12)}</span></button>`;
  return `<div class="preview-pane">${review ? evidence : live}
    <div class="preview-paper"><div class="sample-window">${album('desktop-album')}${review ? annotation : ''}</div>
    ${review ? `<button data-rewind class="rewind ink">${icon('Rewind', 15)}<span>按住 Space 看改前</span><i>·</i><small>Hold to Rewind</small></button>` : ''}</div></div>`;
}
function sourcePanel() {
  return `<div class="code-panel"><h3>工作区变更</h3>${changes()}<pre>  .selection-grid {
−   grid-template-columns: 1fr;
+   grid-template-columns: repeat(2, 1fr);
+   gap: 8px;
  }</pre></div>`;
}
// 演示仓库提供可用的交付动作，桌面与手机共用同一份选择。
const delivery = {
  branch: 'feat/guest-picks',
  target: 'main',
  suggested: 'pr',
  allowed: ['pr', 'merge', 'save', 'redo'],
};
const deliveryActions = {
  pr: ['GitPullRequest', '创建 PR'],
  merge: ['GitMerge', `合并到 ${delivery.target}`],
  save: ['GitBranch', '仅保留分支'],
  redo: ['CornerUpLeft', '打回重改'],
};
function deliveryButton(phone = false) {
  const [name, label] = deliveryActions[delivery.suggested];
  const options = delivery.allowed.filter(
    (key) => key !== delivery.suggested && (!phone || key !== 'redo'),
  );
  return `<div class="delivery"><div class="propose"><button class="ink delivery-main" data-act="deliver-${delivery.suggested}">${icon(name, 16)}${label}</button><button class="ink delivery-options" aria-label="其他交付动作" data-act="deliver" aria-expanded="${!phone}">${more(14)}</button></div>
    <div class="popup delivery-menu" ${phone ? 'hidden' : ''}>${options.map((key) => `<button data-act="deliver-${key}">${icon(deliveryActions[key][0], 15)}${deliveryActions[key][1]}</button>`).join('')}</div></div>`;
}
function trajectory() {
  return `<details class="trajectory" open><summary>${icon('Flow', 15)} Pica Flow <span class="grow"></span><time>2 分 18 秒</time>${more(14)}</summary>
    <div>${[
      ['规划', 'GPT-6.3 Astra', '12s'],
      ['开发', 'GPT-6.3 Astra', '1m 26s'],
      ['独立复审', 'ds-free', '32s'],
      ['行为验证', '4/4 通过', '8s'],
    ]
      .map(
        ([name, model, time]) =>
          `<div class="step-line">${icon('Check', 13, 2)}<span>${name}</span><span>${model}</span><time>${time}</time></div>`,
      )
      .join('')}</div></details>`;
}
function reviewConversation() {
  return `${bubble('让客户直接用分享链接提交。连点两次，也只能收到一份。')}
    ${trajectory()}
    ${response(
      '<strong>客户现在可以免注册提交了。</strong>同一份片单再次提交时，会显示上次的回执。',
      '14:32',
      `
    <div class="approve">${deliveryButton()}<button data-act="diff">查看 Diff ${icon('ArrowUpRight', 14)}</button></div>
    <div class="extras"><button data-act="thread-safari">[附发现] 分享链接在 Safari 换行错位 ${icon('ArrowUpRight', 13)}</button>
    ${ruleDecision ? '' : `<div class="rule-idea row">${icon('BookOpenCheck', 14)}<span>Seen 2/2 规则建议</span><span class="idea-text">提交测试要核对收件数</span><span class="grow"></span><button data-act="accept-rule">确认写入</button><button data-act="ignore-rule">忽略</button></div>`}</div>`,
    )} `;
}
// 执行命令、影响说明和操作区由固定的审批视图提供，独立于对话正文。
function approvalCard() {
  return `<section class="approval"><header class="row">${icon('LockKeyhole', 16, 2)}<strong>需确认执行</strong><span class="grow"></span><small>Pica · 执行权限</small></header>
  <code>git push --force-with-lease origin ${delivery.branch}</code>
  <p>将重写远端分支的提交历史。若其他人已推送新提交，本次推送会中止。主分支不受影响。</p>
  <div class="row decision"><button data-act="deny">拒绝</button><button class="ink" data-act="allow">仅本次允许</button></div></section>`;
}
function guardConversation() {
  return `${bubble('把重复提交的修复整理成一个提交，测试通过后更新远端分支。')}
    ${response('我会保留访客第一次提交的回执。网络重试时，摄影师不会再收到一份片单。', '14:36', actionLog('已查看提交记录和 2 个文件', 'diff'))}
    ${bubble('也检查一下两次请求同时到达的情况。')}
    ${response('并发测试通过了。两次请求同时到达，收件箱里也只有一份片单。', '14:39', '<p>我已将两次本地提交合成一次。更新远端分支前，需要你批准这条命令。</p>')}`;
}
function conversation(view) {
  if (view === 'review') return reviewConversation();
  if (view === 'guard') return guardConversation();
  return `${bubble('把客户选片页做得像一本小画册。<br>照片排成两列，尽量多留点空间给照片。')}
    ${response('我会收窄照片间的空隙，把选片用的爱心放在照片右下角。', '14:12', actionLog('已查看 3 个文件'))}
    ${bubble('已选张数和提交按钮固定在底部，滑动时也能看见。')}
    ${response('照片已经排成两列。点爱心就能选片，往下滑时也能看到底栏。', '14:16', `${changes()}<div class="row status-note">${icon('CircleCheck', 15)}类型检查通过</div><p>我在检查窄屏下的间距。你可以先在右侧试选几张。</p>`)} `;
}
function composer(view) {
  const branch = view === 'ade' ? 'feat/pick-grid' : delivery.branch;
  return `<form class="compose" data-form="conversation"><textarea aria-label="消息" placeholder="${view === 'guard' ? '输入消息，或引用代码行…' : '输入消息，或圈选右侧预览…'}" rows="2"></textarea>
    <div class="row"><button type="button" class="choose-model" data-act="model">GPT-6.3 Astra ${more(12)}</button><i></i><button type="button" data-act="effort">xhigh</button><i></i><button type="button" data-act="branch">${icon('GitBranch', 14)}${branch}</button><i></i><button type="button" data-act="mention" title="引用文件">${icon('At', 16)}</button>
    <span class="grow"></span><button type="button" class="context" title="上下文用量，点击总结并开启新线程" data-act="context"><svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke-width="1.8"><circle cx="9" cy="9" r="7" stroke="#e3e6ea"/><circle cx="9" cy="9" r="7" pathLength="100" stroke="currentColor" stroke-dasharray="42 58" transform="rotate(-90 9 9)"/></svg>42%</button>
    <button class="tool" type="button" data-act="voice" aria-label="语音输入">${icon('Mic', 18)}</button><button class="ink send-msg" aria-label="发送">${icon('ArrowUp', 18, 2.1)}</button></div></form>`;
}
const lineNote = '幂等键加上相册 ID，避免跨相册碰撞';
function terminal(branch = delivery.branch) {
  return `<section class="pty"><header class="row">${icon('SquareTerminal', 16)}终端 (PTY)<span class="grow"></span><small>zsh</small>${control('Plus', '新建终端', 'add-pty', 16)}${control('Maximize2', '展开终端', 'terminal', 14)}</header>
    <div class="shell"><div><b>proof-app</b> <span>git:(${branch})</span></div><div class="shell-cmd">❯ pnpm test</div>
    <div class="suite">${icon('Check', 14)} tests/SelectionSubmit.test.ts <span>8 passed</span></div><div class="suite">${icon('Check', 14)} tests/GuestPicks.test.tsx <span>6 passed</span></div>
    <div class="result">Tests　 <b>14 passed</b> · 1.2s</div><div>❯ <i></i></div></div></section>`;
}
function codeSplit() {
  const lines = [
    [36, 36, '<em>export async function</em> <b>submit</b>(input: PickRequest) {'],
    [37, 37, '  <em>const</em> { token, picks } = input'],
    [38, '', '  <em>await</em> requireLogin()'],
    [39, '', '  <em>return</em> savePicks(token, picks)'],
    ['', 38, '  <em>const</em> album = <em>await</em> verifyLink(token)'],
    ['', 39, '  <em>const</em> key = hash(token, picks)'],
    ['', 40, '  <em>return</em> receipts.once(key, <em>async</em> () =&gt; {'],
    ['', 41, '    <em>const</em> saved = <em>await</em> savePicks(album.id, picks)'],
    ['', 42, '    <em>return</em> receiptFor(saved)'],
    ['', 43, '  })'],
    [40, 44, '}'],
  ];
  const comment = `<div class="line-comment"><p class="row">${icon('MessageSquare', 15)}${lineNote}</p><button data-act="send-comment">发送到对话 ${icon('CornerDownLeft', 13, 2)}</button></div>`;
  return `<section class="diff-editor"><header class="row">${more(14)}${icon('FileCode', 16)}<b>SelectionSubmit.ts</b><span class="grow"></span><code>+6 <span>−2</span></code>${control('Ellipsis', '文件操作', 'files-menu', 16)}</header>
    <div class="hunk">@@ -36,5 +36,9 @@</div>
    ${lines.map(([a, b, code]) => `<div class="line ${!a ? 'add' : !b ? 'del' : ''}"><span>${a}</span><span>${b}</span><i>${!a ? '+' : !b ? '−' : ''}</i><code>${code}</code></div>${b === 39 ? comment : ''}`).join('')}
    <button class="row other-file" data-act="second-file">${icon('ChevronRight', 14)}${icon('FileCode', 16)}<b>GuestPicks.tsx</b><span class="grow"></span><code>+24 <span>−9</span></code></button></section>${terminal()}`;
}
function workbench(view) {
  const guard = view === 'guard';
  return `<main class="conversation ${view}">
    <header class="thread-head"><h1>${threadTitles[Number(view !== 'ade')]}</h1><span class="grow"></span>${control('Ellipsis', '线程操作', 'thread-menu', 18)}</header>
    <div class="messages">${conversation(view)}</div>${guard ? approvalCard() : ''}${composer(view)}
  </main>
  <aside class="preview">
    <header class="preview-head"><div class="tabs">${[
      ['MonitorPlay', '实时预览', 'live'],
      ['FileDiff', '代码 Diff (2)', 'diff'],
      ['SquareTerminal', '终端', 'terminal'],
    ]
      .map(
        ([i, name, key]) =>
          `<a data-act="${key}" class="${key === (guard ? 'diff' : 'live') ? 'current' : ''}">${icon(i, 16)}${name}</a>`,
      )
      .join(
        '',
      )}</div><span class="grow"></span>${guard ? control('Split', '分屏显示', 'diff', 17) : control('BoxSelect', '圈选修改', 'annotate', 17)}${control('PanelRight', '收起预览', 'close-preview', 16)}</header>
    <div class="preview-content">${guard ? codeSplit() : preview(view === 'review')}</div>
  </aside>`;
}
