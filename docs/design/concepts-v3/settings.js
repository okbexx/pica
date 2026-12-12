const domains = [
  [
    '基础体验',
    [
      ['Sliders', '常规与交互', '界面语言、通知与交互', '简体中文'],
      ['Palette', '外观与排版', '主题、字体与动效', '冷白'],
      ['Keyboard', '快捷键', '命令面板与快捷键', '⌘ K'],
    ],
  ],
  [
    'AI 与流程',
    [
      ['Box', '模型与 Provider', '默认模型与推理档位', 'GPT-6.3 Astra · xhigh'],
      ['Flow', '流程预设与规则', '流程预设、角色模型、项目规则与错题账本', 'settings'],
      ['Clock3', '定时任务', '定时检查与运行记录', '每周一 09:00'],
    ],
  ],
  [
    '研发与交付',
    [
      ['GitPullRequest', '项目与交付动作', '默认交付动作', '创建 PR'],
      ['GitBranch', '源码托管与 Git', '默认分支与合并方式', 'main · Squash'],
      ['Plug', '预览与扩展集成', '预览视口、扩展与 MCP', '390 × 664'],
    ],
  ],
  [
    '互联与系统',
    [['Server', '引擎、远程与存储', '运行、迁移、手机配对、历史、截图缓存、归档、日志与索引', 'engine']],
  ],
];
const domainList = domains.flatMap(([, items]) => items);
const presets = [
  ['极简直连', [['开发', 'GPT-6.3 Astra', 'xhigh']]],
  [
    'Pica Flow（喜鹊流）',
    [
      ['规划', 'GPT-6.3 Astra', 'high'],
      ['开发', 'GPT-6.3 Astra', 'xhigh'],
      ['独立复审', 'ds-free', 'high'],
      ['行为验证', 'GPT-6.3 Astra', 'medium'],
    ],
  ],
  ['自定义', []],
];
let preset = 1;
let ruleDecision = '';
const rules = [
  ['重复提交只生成一份回执', '源自 #14 打回'],
  ['过期链接不再展示原片', '源自 #09 复审'],
  ['移动端选片栏避开底部安全区', '手动添加'],
];
const toggle = (name) =>
  `<button class="switch" role="switch" aria-label="${name}" aria-checked="true" data-act="toggle"><i></i></button>`;
function settings(view) {
  const engine = view === 'engine';
  return `<main class="settings">
   <header class="settings-head row"><a href="#" title="设计总览">${brand(24)}</a><h1>系统设置</h1>
    <label class="search-settings row">${icon('Search', 16)}<input type="search" placeholder="搜索设置项..." aria-label="搜索设置项"><kbd>⌘F</kbd></label>
    <div class="grow"></div>
    <div class="segments row scope"><button data-act="scope" class="${engine ? 'selected' : ''}">全局默认</button><button data-act="scope" class="${engine ? '' : 'selected'}">proof-app 覆写</button></div>
    <div class="reset row"><span>2 项已覆写</span> · <button data-act="reset">重置</button></div>
    <a class="close-settings" href="#ade" title="关闭设置">${icon('X', 21)}</a></header>
   <div class="settings-body"><nav class="domains">${domains.map(([group, items]) => `<section><h3>${group}</h3>${items.map((item) => `<button class="${item[3] === view ? 'selected' : ''}" data-act="domain-${domainList.indexOf(item)}">${icon(item[0], 17)}${item[1]}</button>`).join('')}</section>`).join('')}</nav>
   <article class="settings-page">${engine ? engineSettings() : workflowSettings()}</article></div></main>`;
}
function presetRows() {
  return `<div class="preset-picker row"><b>流程预设</b><div class="segments row">${presets.map(([label], i) => `<button class="${preset === i ? 'selected' : ''}" data-act="preset-${i}">${label}</button>`).join('')}</div><span class="grow"></span><button class="text-action" data-act="new-preset">${icon('Plus', 15)}新建预设</button></div>
    <div class="roles"><div class="role-line column-names"><span>角色</span><span>模型</span><span>推理档位</span><span>操作</span></div>
    ${presets[preset][1]
      .map(
        (
          [name, model, level],
          n,
        ) => `<div class="role-line" data-index="${n}"><label>${icon('Grip', 15)}<input aria-label="角色名称" value="${name}" maxlength="14"></label>
      <button data-act="model">${model}${more()}</button><button class="effort" data-act="effort">${level}${more()}</button>${control('Trash2', '移除角色', 'remove-role', 16)}</div>`,
      )
      .join('')}</div>
    <button class="text-action add-role" data-act="add-role">${icon('Plus', 16)}添加角色</button>`;
}
function workflowSettings() {
  return `<h2>流程预设与规则</h2><section class="role-settings">${presetRows()}</section>
    <section class="rule-settings"><header class="row"><h3>项目规则与错题账本</h3><span class="grow"></span><small>${5 + rules.length} 条生效 · ${ruleDecision ? 1 : 2} 条待确认</small></header>
    <div class="row suggest">同类打回达到 2 次时弹出规则建议<span class="grow"></span>${toggle('建议写入规则')}</div>
    ${rules
      .slice(0, 3)
      .map(
        ([name, origin], n) =>
          `<div class="rule-row" data-index="${n}"><span>${name}</span><div><small>${origin}</small></div><span class="row">${icon('Folder', 14)} proof-app</span>${toggle(name)}<button data-act="remove-rule">撤销</button></div>`,
      )
      .join('')}</section>`;
}
function engineSettings() {
  return `<h2>引擎、远程与存储</h2>
   <section class="system-section runtime"><header class="row"><h3>运行与迁移</h3><span class="grow"></span><span class="engine-state row">${icon('CircleCheck', 15)}本地引擎运行中 · Node 24 单进程</span></header>
    <div class="runtime-facts">
    <div><small>本地地址</small><code>127.0.0.1:4120</code></div><div><small>独立数据目录</small><code>~/.pica</code></div><div><small>驱动与编排核基线</small><span>S1+ 引擎核 · 健康</span></div></div>
    <button class="text-action import" data-act="import">${icon('History', 16)}从本机 T3 Code / Codex / Claude 导入历史（只读）${icon('ChevronRight', 14)}</button>
   </section>
   <section class="system-section pair"><div><h3>远程与手机</h3><div class="device row">${icon('Smartphone', 18)}<b>iPhone 16 Pro</b><small>· 刚刚活跃</small><span class="grow"></span><button data-act="revoke">撤销</button></div>
   <details><summary>${icon('ChevronRight', 13, 2)}高级 · 自托管远程服务地址</summary><input aria-label="远程地址" placeholder="输入服务地址"></details></div>
    <div class="pair-code row"><div><div class="row qr-head"><b>扫码配对</b><span class="grow"></span>${icon('Timer', 14)}48s</div><p>一次性二维码，60 秒内有效</p><p>请核对电脑与手机上的指纹</p><code>${icon('Fingerprint', 17)}6FA2 83C4 B017</code></div><img width="136" height="136" src="assets/pair.svg" alt="演示配对码"></div>
   </section>
   <section class="system-section storage"><h3>存储与归档</h3>
    ${[
      ['Database', 'pica.sqlite + orchestration.sqlite', '24.6 MB', '重建中文全文索引', 'index'],
      ['Images', '截图缓存', '142 MB', '清理缓存', 'cache'],
      ['Inbox', '已归档线程', '36 条', '查看归档', 'archive'],
      ['FileText', '诊断日志', '', '导出日志', 'logs'],
    ]
      .map(
        ([i, label, size, action, key]) =>
          `<div class="row storage-row">${icon(i, 16)}${label}<small>${size}</small><span class="grow"></span><button data-act="${key}">${action}${icon('ChevronRight', 14)}</button></div>`,
      )
      .join('')}</section>`;
}
function filterDomains(value) {
  const letters = [...value.trim().toLowerCase()].filter((letter) => letter.trim());
  for (const group of $$('.domains section')) {
    for (const el of $$('button', group)) {
      const item = domainList[Number(el.dataset.act.split('-')[1])];
      let text = (group.querySelector('h3').textContent + item.slice(1).join('')).toLowerCase();
      el.hidden = !letters.every((letter) => {
        const index = text.indexOf(letter);
        text = text.slice(index + 1);
        return index >= 0;
      });
    }
    group.hidden = !$('button:not([hidden])', group);
  }
}
