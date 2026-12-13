import { icon } from "./icons.mjs";

function tabs(label, list) {
  return `<div class="tabs" role="group" aria-label="${label}">${list
    .map(
      ([id, symbol, title], i) =>
        `<button data-tab="${id}" aria-pressed="${!i}">${icon(symbol, 16)}${title}</button>`,
    )
    .join("")}</div>`;
}

function chapter(index, label, title, text) {
  return `<div class="caption"><div class="eyebrow"><span>${index}</span>${label}</div><h2>${title}</h2><p>${text}</p></div>`;
}

function note(t, label, prompt) {
  return `<form class="note"><input aria-label="${label}" placeholder="${prompt}" required maxlength="120" pattern=".*\\S.*"><button aria-label="${t("发送批注", "Send comment")}">${icon("up", 16)}</button></form>`;
}

function preview(t) {
  const chart =
    "M0 120 23 114 31 117 58 104 76 110 95 94 106 100 123 83 142 99 157 94 170 101 189 96 200 105 232 93 260 97 298 78 310 82 326 56 335 63 364 46 380 57 396 50 416 63 433 48 441 51 458 42 473 49 494 20 516 37 532 31 555 61 567 55 585 73 612 59 634 65 650 57";
  const metrics = [
    [
      "P95",
      "284 ms",
      "LatencyChart",
      t("标出超过阈值的时间段。", "Highlight time above the threshold."),
    ],
    [
      "P50",
      "92 ms",
      "PercentileCard",
      t("按当前筛选条件重新聚合。", "Recalculate for the active filters."),
    ],
    [
      t("错误率", "Errors"),
      "0.18%",
      "ErrorRate",
      t("点开查看失败请求。", "Link to failed requests."),
    ],
  ];
  return `<div class="preview" data-panel="pick">
    <div class="app-title">${icon("pulse", 22)}Orbit<span>/</span>${t("请求监控", "Request monitor")}<small>api · production</small></div>
    <div class="metrics">${metrics.map(([name, value, file, suggestion], i) => `<button type="button" data-file="${file}.tsx" data-hint="${suggestion}" aria-pressed="${!i}"><small>${name}</small>${value}${icon("pick", 16)}</button>`).join("")}</div>
    <div class="chart"><div class="threshold">200 ms</div><svg viewBox="0 0 650 150" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".29"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
    <path d="${chart} V150 H0Z" fill="url(#fill)"/><path d="${chart}" stroke="currentColor" stroke-width="2.3" vector-effect="non-scaling-stroke" fill="none"/></svg><div>${["09:00", "10:00", "11:00", "12:00", "13:00"].map((x) => `<span>${x}</span>`).join("")}</div></div>
    <div class="annotation"><code>${icon("pick", 15)}<span data-target>LatencyChart.tsx</span></code>${note(t, t("元素批注", "Element note"), metrics[0][3])}</div>
  </div>`;
}

function diff(t) {
  const lines = [
    [" ", "export function LatencyChart({ series }: Props) {"],
    ["−", "  const limit = 200"],
    ["+", "  const limit = useThreshold()"],
    [" ", "  return ("],
    [" ", "    &lt;LineChart data={series}&gt;"],
    ["+", "      &lt;ReferenceLine y={limit} /&gt;"],
    [" ", '      &lt;Line dataKey="p95" /&gt;'],
    [" ", "    &lt;/LineChart&gt;"],
    [" ", "  )"],
    [" ", "}"],
  ];
  return `<div data-panel="diff" hidden><div class="app-title">${icon("diff")}LatencyChart.tsx</div>
    <div class="diff-code">${lines.map(([sign, text], i) => `<button class="${sign === "+" ? "add" : sign === "−" ? "del" : ""}" data-line="${sign === "−" ? "−" : ""}${i + (i < 2 ? 18 : 17)}" aria-pressed="${i === 5}"><span>${i + (i < 2 ? 18 : 17)}</span>${sign} ${text}</button>`).join("")}</div>
    <div class="annotation"><code>${icon("thread", 15)}<span data-target>L22</span></code>${note(t, t("行级评论", "Line comment"), t("为这行代码写评论…", "Comment on this line…"))}</div></div>`;
}

function approval(t) {
  return `<div data-panel="command" class="approval" hidden><div>${icon("command", 26)}
    <h3>${t("允许运行检查吗？", "Allow this check?")}</h3><p>${t("验证不同告警阈值下的图表渲染。", "Check how the chart renders at different alert thresholds.")}</p>
    <code>pnpm vitest run src/LatencyChart.test.tsx</code>
    <div class="approval-actions"><button data-decision="${t("已拒绝运行", "Execution declined")}">${t("拒绝", "Decline")}</button>
    <button class="pill small" data-decision="${t("已允许本次运行", "Allowed once")}">${t("仅允许一次", "Allow once")}</button></div>
    <div hidden class="result"><span role="status"></span><button data-reset aria-label="${t("重新体验", "Try again")}">${icon("reset")}</button></div></div></div>`;
}

export function workbench({ t, logo }) {
  const modes = [
    ["pick", "pick", t("原位圈点", "Annotate")],
    ["diff", "diff", t("行级 Diff", "Line diff")],
    ["command", "command", t("命令审批", "Approval")],
  ];
  return `<section class="bench-section wrap" id="workbench">
    <div class="instrument" data-mode="pick">
      <div class="app-bar"><div class="lights"><i></i><i></i><i></i></div><span class="branch">${icon("branch", 15)}orbit / feat/latency</span><span class="demo">${t("交互演示", "Interactive demo")}</span>
        ${tabs(t("工作台演示", "Workbench demo"), modes)}
      </div>
      <div class="bench-body">
        <div class="projects"><strong>${icon("folder", 16)}Orbit</strong>
          <span class="active">${icon("thread", 14)}${t("请求延迟告警", "Latency alerts")}</span>
          <span>${icon("thread", 14)}${t("发布流水线", "Deploy pipeline")}</span>
          <strong>${icon("folder", 16)}Studio</strong><span>${icon("thread", 14)}${t("波形编辑器", "Waveform editor")}</span>
          <strong>${icon("folder", 16)}Console</strong><span>${icon("thread", 14)}${t("成员邀请", "Invitations")}</span>
        </div>
        <div class="conversation">
          <div class="bubble">${t("在 P95 图上标出当前项目的告警阈值。", "Mark the alert threshold on the P95 chart. Use the project settings.")}</div>
          <b>${logo}Pica</b><p>${t("已接入项目阈值。选中预览里的指标卡，或在 Diff 里点一行，给我留条批注。", "The chart reads your project threshold. Pick a metric in the preview or a line in the diff to leave me a note.")}</p>
          <code>LatencyChart.tsx <em>+2</em> <i>−1</i></code>
          <output aria-live="polite" hidden></output>
          <small>${icon("command", 15)}React &nbsp; / &nbsp; TypeScript</small>
        </div>
        <div class="workspace">${preview(t)}${diff(t)}${approval(t)}</div>
      </div>
    </div>
    <div class="bench-legend">${chapter("01", "LIVE WORKBENCH", t("从界面，到那一行代码。", "From the UI to the exact line."), t("多个项目并行推进。在运行的页面上圈出问题，或把行级评论带回对话。命令要不要执行，由你决定。", "Work across projects. Pick an element in the live preview or send a line comment back to the thread. You decide which commands run."))}
      <a href="#rewind">${t("试试按住回看", "Try holding Space")}${icon("arrow", 15)}</a></div>
  </section>`;
}

function waveform() {
  return `<svg class="wave" viewBox="0 0 720 125" preserveAspectRatio="none" aria-hidden="true">${Array.from(
    { length: 180 },
    (_, i) => {
      const h =
        3 +
        54 *
          Math.abs(Math.sin(i / 16) * Math.cos(i / 6)) *
          (0.3 + 0.7 * Math.abs(Math.sin(1 + i * 33)));
      return `<path d="M${i * 4 + 2} ${(62 - h).toFixed(1)}v${(h * 2).toFixed(1)}"/>`;
    },
  ).join("")}</svg>`;
}

function stateLabels(t) {
  return `<span class="state-label"><span>${t("改后", "After")}</span><span>${t("改前", "Before")}</span></span>`;
}

export function rewind({ t }) {
  const hold = t("按住回看", "Hold to rewind");
  const lead = t(
    "同一段录音，改前得拖动进度条找位置。改后，波形和文字对齐了。按住空格或长按画面，松开就回到现在。",
    "Same recording, same playhead. Compare a basic scrubber with a waveform synced to the transcript. Hold Space or press the preview, then release.",
  );
  const words = [
    t("开场与介绍", "Introduction"),
    t("让声音和文字对齐", "Syncing audio to text"),
    t("录音室里的细节", "Inside the studio"),
  ];
  return `<section class="rewind" id="rewind"><div class="wrap" data-compare>
    <div>${chapter("02", "HOLD TO REWIND", t("按住，看改前。<br>松开，看现在。", "Hold for before.<br>Release for after."), lead)}
      <button class="hold" data-hold aria-pressed="false">${icon("rewind", 17)}${hold}<kbd>Space</kbd></button></div>
    <button data-hold class="editor" aria-label="${hold}" aria-pressed="false">
      <span class="editor-title">${icon("pulse", 21)}Studio &nbsp; / &nbsp; Episode 04${stateLabels(t)}</span>
      <span class="recording"><b>00:42</b> / 02:00</span>
      <span class="timeline">${waveform()}<span class="playhead"></span></span>
      <span class="captions"><span class="transcript">${words.map((text, i) => `<span><code>${["00:00", "00:42", "01:24"][i]}</code>${text}</span>`).join("")}</span><span class="plain-text">${words.join(" · ")}</span></span>
    </button>
  </div></section>`;
}

export function canvas({ t }) {
  const lenses = [
    ["live", "live", t("实景", "Live")],
    ["xray", "scan", t("透视", "X-Ray")],
    ["time", "clock", t("演进", "Timeline")],
  ];
  const names = [t("成员列表", "Members"), t("邀请成员", "Invite"), t("接受邀请", "Accept")];
  const statuses = [t("入口", "Entry"), t("待复验", "Recheck"), t("已连接", "Connected")];
  const days = t("邀请链接有效期为 7 天。", "Invitation links expire in 7 days.");
  const revision = t("邀请链接有效期为 24 小时。", "Invitation links expire in 24 hours.");
  return `<section class="canvas wrap" id="canvas">${chapter("03", "LIVE CANVAS & LIVING BOOK", t("代码在变，产品书跟得上。", "Keep the product book in sync."), t("从源码梳理页面和路径，切换视图检查断点、回放演进。核对源码变化时，Pica 会提出修订，等你确认才更新定稿。", "Map real paths from source, inspect broken connections and replay changes. When behavior shifts, Pica proposes a revision. Your approved text stays put until you accept."))}
    <div class="canvas-shell" data-mode="live">
      <div class="map">
        ${tabs(t("画布透镜", "Canvas lens"), lenses)}
        <div class="flow">${names
          .map(
            (name, i) => `<div class="node">
          <div class="mini mini-${i}"><div>${[icon("menu"), icon("thread"), icon("check")][i]}<i></i><i></i><i></i></div></div>
          <b>${name}</b><span>${statuses[i]}</span></div>`,
          )
          .join("")}</div>
        <label hidden data-panel="time"><span>${t("初版", "First")}</span><input type="range" min="1" max="3" value="3" aria-label="${t("历史节点", "History")}"><span>${t("当前", "Now")}</span></label>
      </div>
      <div class="book">
        <div>${icon("book", 17)}${t("活产品书", "Living book")}</div>
        <h3>${t("邀请与权限", "Invitations & access")}</h3>
        <code>InviteDialog.tsx</code>
        <p class="old">${days}</p><p class="new">${revision}</p>
        <div class="confirm"><button class="pill small" data-confirm>${t("确认修订", "Accept revision")}${icon("check", 15)}</button>
        <button data-edit>${t("修订", "Edit")}</button></div>
        <div class="confirmed" hidden><span role="status">${icon("check", 16)}${t("已确认", "Confirmed")}</span><button data-reset aria-label="${t("重置演示", "Reset demo")}">${icon("reset", 16)}</button></div>
      </div>
    </div>
  </section>`;
}

export function pocket({ t }) {
  const hold = t("长按回看", "Hold to rewind");
  return `<section class="pocket" id="pocket"><div class="wrap">
    <div class="device" data-compare>
      <div class="mobile-bar"><b>9:41</b><i class="camera"></i><span>5G <i class="battery"></i></span></div>
      <div class="mobile-content"><div class="mobile-title">${icon("lock", 15)}Console<span>${t("审阅", "Review")}</span></div>
      <h3>${t("邀请成员", "Invite members")}</h3>
      <button class="capture" aria-label="${hold}" data-hold aria-pressed="false">
        ${stateLabels(t)}<span class="invite"><b>Studio</b><span>${t("成员邀请", "Team invitation")}</span><em>${icon("clock", 13)}<span>${t("24 小时内有效", "Valid for 24 hours")}</span><span>${t("7 天内有效", "Valid for 7 days")}</span></em><strong>${t("加入团队", "Join team")}</strong></span>
      </button><small>${icon("rewind", 12)}${hold}</small>
      <div class="review"><button data-comment>${icon("thread", 15)}${t("批注", "Comment")}</button><button class="pill small" data-approve>${icon("check", 15)}${t("通过", "Approve")}</button></div>
      <div class="feedback" hidden>${note(t, t("意见", "Comment"), t("写下意见…", "Add a note…"))}<button data-cancel>${t("取消", "Cancel")}</button></div>
      <output class="sent-note" hidden></output><div class="receipt" hidden><span role="status"></span><button data-reset aria-label="${t("重试演示", "Replay demo")}">${icon("reset", 16)}</button></div></div>
    </div>
    <div>${chapter("04", "POCKET REVIEW", t("离开工位，<br>照样审阅。", "Take the review<br>with you."), t("扫码配对 Android 伴侣，按项目授予查看、审阅、派活或交付权限。长按截图看改前，写下意见，在线的电脑会处理并发回回执。", "Pair your Android phone by QR code and grant permissions per project. Hold to compare, then approve or comment. Your Mac processes the decision when online and sends a receipt."))}
      <div class="transit">${icon("phone", 20)}<i></i><span>${icon("lock", 17)}</span><i></i>${icon("mac", 22)}</div>
      <ol>${[t("已提交", "Submitted"), t("已送达", "Delivered"), t("已执行", "Executed")].map((text) => `<li>${text}</li>`).join("")}</ol>
    </div>
  </div></section>`;
}
