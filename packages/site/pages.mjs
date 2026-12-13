import { version, relay, repo } from "./assets.mjs";
import { guide } from "./guides.mjs";
import { icon } from "./icons.mjs";
import { workbench, rewind, canvas, pocket } from "./stages.mjs";

const size = (file) => `${(file.bytes / 1e6).toFixed(1)} MB`;
const releaseLink = ({ lang }) =>
  `<a class="version" href="${guide(lang, "changelog")}"><i></i>Pica v${version}${icon("arrow", 13)}</a>`;

function movie({ files: { poster, web, film }, t }) {
  if (!poster || !web) return "";
  const label = t("播放产品短片", "Play product film");
  return `<button id="play" class="play" aria-haspopup="dialog"><span>${icon("play", 16)}</span>${label}</button>
    <dialog id="cinema" aria-label="${label}">
      <div class="film"><video controls playsinline preload="none" aria-label="${label}" poster="${poster.path}" src="${web.path}"></video>
        <div class="film-bar">${film ? `<a download href="${film.path}">${icon("down", 16)}${t("下载高清片", "Download HD")} · ${size(film)}</a>` : ""}
        <button data-close aria-label="${t("关闭", "Close")}">${icon("close", 22)}</button></div>
      </div>
    </dialog>`;
}

function trust({ t, lang }) {
  const items = [
    [
      "mac",
      t("本机引擎", "Local engine"),
      t(
        "代码、终端和审批留在 Mac 上。模型只接收任务需要的输入和上下文。",
        "Your Mac runs the engine, terminal and approvals. Your model receives the task and its context.",
      ),
    ],
    [
      "lock",
      t("端到端加密", "End-to-end encryption"),
      t(
        "零知识转发服务读不到截图、意见或决策。用 Docker Compose 即可自托管。",
        "The relay can’t read your screenshots, notes or decisions. Run your own with Docker Compose.",
      ),
    ],
    [
      "phone",
      t("原生 Android 伴侣", "Native Android companion"),
      t(
        "应用内检查更新，验证安装包摘要和签名，再由系统安装器确认。",
        "Check for updates in the app. Pica verifies the package hash and signature before Android installs it.",
      ),
    ],
  ];
  return `<section class="trust wrap"><div><div class="eyebrow">MIT &nbsp; / &nbsp; OPEN SOURCE</div>
    <h2>${t("你的项目，<br>你的基础设施。", "Your project.<br>Your infrastructure.")}</h2>
    <div class="more"><a href="${guide(lang, "architecture")}">${t("架构与数据", "Architecture")}${icon("arrow", 15)}</a>
    <a href="${guide(lang, "self-hosting")}">${t("自托管指南", "Self-hosting")}${icon("arrow", 15)}</a></div></div>
    <dl>${items.map(([symbol, title, text]) => `<div><dt>${icon(symbol, 20)}${title}</dt><dd>${text}</dd></div>`).join("")}</dl>
  </section>`;
}

export function home(options, intro) {
  const { files, t, lang, base } = options;
  const source = !files.mac && !files.android;
  return `<section class="hero"><div class="wrap">
    <div class="lead">
      <div class="kicker">${releaseLink(options)}<span>${t("开源 AI 研发工作台", "Open-source AI development workspace")}</span></div>
      <h1>${t("AI 写代码，<br>你掌控全局", "AI writes code.<br>You call the shots")}<i>.</i></h1>
      <p>${intro}</p>
      <div class="cta">
        <a class="pill" href="${source ? guide(lang) + "#source" : base + "download/"}">${source ? t("从源码开始", "Build from source") : t("下载 Pica", "Download Pica")}${icon(source ? "arrow" : "down")}</a>
        ${repo ? `<a class="github" href="${repo}">${icon("github", 20)}GitHub${icon("outside", 14)}</a>` : ""}
      </div>
    </div>
    <div class="showpiece"><div class="axis" aria-hidden="true"><b></b><b></b><b></b><b></b></div>
      <img fetchpriority="high" width="1680" height="1680" src="/mark.webp" alt="">
      ${movie(options)}
    </div></div></section>
    ${workbench(options)}${rewind(options)}${canvas(options)}${pocket(options)}${trust(options)}`;
}

export function download(options) {
  const { files, t, lang } = options;
  const items = [
    [
      files.mac,
      "mac",
      "macOS",
      "Apple silicon  ·  macOS 13+",
      t(
        "打开磁盘映像，将 Pica 拖入「应用程序」。",
        "Open the disk image and drag Pica into Applications.",
      ),
      t(
        "此版本仅有临时签名（ad-hoc），未经 Apple 公证，macOS 可能阻止打开。请保留系统安全设置。",
        "This build uses an ad-hoc signature and is not notarized by Apple. macOS may block it. Keep system protections enabled.",
      ),
    ],
    [
      files.android,
      "phone",
      "Android",
      "Android 9+  ·  WebView",
      t(
        "打开 APK，按系统提示安装。在电脑的「引擎、远程与存储」中生成配对码，扫码后核对两端指纹。",
        "Open the APK and follow the installer. In Engine, remote & storage on your Mac, generate a pairing code. Scan it and compare both fingerprints.",
      ),
    ],
  ].filter(([file]) => file);
  const hash = (label, text) =>
    `<details><summary>${label}</summary><div class="hash"><code>${text}</code><button data-copy>${t("复制", "Copy")}</button></div></details>`;
  return `<div class="shelf wrap"><div class="shelf-title"><div>${releaseLink(options)}<h1>${t("下载 Pica", "Download Pica")}<i>.</i></h1></div><img src="/mark.webp" alt="" width="180" height="180"></div>
    ${items
      .map(
        ([file, symbol, name, platform, note, sign]) => `<section class="edition">
      <div class="platform">${icon(symbol, 30)}<div><h2>${name}</h2><small>${platform}</small></div></div>
      <div><p>${note}</p>${sign ? `<p class="sign">${sign}</p>` : ""}${hash("SHA-256", file.sha256)}${symbol === "phone" && relay ? hash(t("配对服务地址", "Pairing service URL"), relay) : ""}</div>
      <a class="pill ${symbol === "phone" ? "secondary" : ""}" download href="${file.path}" aria-label="${t("下载", "Download")} ${file.name}">${file.name.split(".").pop().toUpperCase()} · ${size(file)}${icon("down", 16)}</a></section>`,
      )
      .join("")}
    <div class="more"><a href="${guide(lang)}#source">${t("从源码构建", "Build from source")}${icon("arrow", 15)}</a>
      <a href="${guide(lang, "self-hosting")}">${t("自托管指南", "Self-hosting")}${icon("arrow", 15)}</a></div></div>`;
}
